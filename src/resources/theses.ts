import type { AlvaClient } from '../client.js';
import { AlvaError } from '../error.js';
import { v2Path, type Schema, type V2Query } from '../platformApi.js';

/** pageSize and pageToken of a Thesis list. */
export type ThesisPageQuery = V2Query<'/theses/{thesisId}/updates', 'get'>;

/**
 * The recovery for a cronjob target: the backend refuses to attach or detach
 * a standalone cronjob, so it never goes over the wire.
 */
export const THESIS_CRONJOB_TARGET_ADVICE =
  'only automations attach to a Thesis; release the cronjob as an automation first ' +
  '(alva automation publish --name <name> --version <x.y.z> --cronjob-id <cronjob-id>) ' +
  'and attach or detach its automation ID instead';

function refuseCronjobTarget(cronjobId: unknown): never {
  throw new AlvaError(
    'INVALID_ARGUMENT',
    `cronjob ${String(cronjobId)} cannot be a Thesis automation target: ${THESIS_CRONJOB_TARGET_ADVICE}`,
    400
  );
}

/** Options of a Thesis write. */
export interface ThesisWriteOptions {
  /**
   * The write's Idempotency-Key, a UUID: reuse it to retry the same write
   * safely. Omitted, each call gets a new one.
   */
  idempotencyKey?: string;
}

/**
 * Whose Theses `list` reads: exactly one of person, personName, user,
 * ticker or assetId, with the page query of the list it ends on.
 */
export interface ListThesesParams extends V2Query<
  '/profiles/{profileId}/theses',
  'get'
> {
  /** A Person's exact handle (a PERSON Profile's `handle`). */
  person?: string;
  /** A Person name search; it must match one Person. */
  personName?: string;
  /** A user's exact username (a USER Profile's `handle`). */
  user?: string;
  /** A catalog symbol. */
  ticker?: string;
  /** An Asset ID. */
  assetId?: string;
}

const SELECTORS = [
  'person',
  'personName',
  'user',
  'ticker',
  'assetId',
] as const;

/**
 * Theses on /api/v2: reads, writes and explicit text rewriting. Methods
 * return the routes' JSON (`Schema<'Thesis'>`, `Schema<'ThesisList'>`, ...).
 * Writes send one Idempotency-Key per call (`idempotencyKey`, else a new
 * UUID) and never start Signal or Alert setup as a side effect.
 */
export class ThesesResource {
  constructor(private client: AlvaClient) {}

  /**
   * One page of an author's or an asset's Theses. An author is named by an
   * exact handle (person, user) or a Person name search that must match one
   * Person (AMBIGUOUS_IDENTITY lists the candidates); `archived` applies to
   * author lists only.
   */
  async list(params: ListThesesParams): Promise<Schema<'ThesisList'>> {
    const chosen = SELECTORS.filter((key) => params[key] !== undefined);
    if (chosen.length !== 1) {
      throw invalidArgument(
        'choose exactly one of person, personName, user, ticker or assetId'
      );
    }
    const { person, personName, user, ticker, assetId, ...query } = params;
    if (ticker !== undefined || assetId !== undefined) {
      if (query.archived !== undefined) {
        throw invalidArgument('archived applies only to author lists');
      }
      const id =
        assetId ??
        (
          await this.client._v2Request<Schema<'Asset'>>(
            'GET',
            v2Path`/assets/by-symbol/${ticker as string}`
          )
        ).id;
      return this.client._v2Request('GET', v2Path`/assets/${id}/theses`, {
        query: { pageSize: query.pageSize, pageToken: query.pageToken },
      });
    }
    const profile =
      personName !== undefined
        ? await this.uniquePerson(personName)
        : await this.exactProfile(
            person === undefined ? 'USER' : 'PERSON',
            (person ?? user) as string
          );
    return this.client._v2Request(
      'GET',
      v2Path`/profiles/${profile.id}/theses`,
      { query }
    );
  }

  /**
   * One page of the Theses related to the current Update. While they are
   * being prepared the read fails with reason RELATED_THESES_GENERATING
   * (503, not retried): ask again later.
   */
  async related(
    id: string,
    query: ThesisPageQuery = {}
  ): Promise<Schema<'RelatedThesisList'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/related`, {
      query,
    });
  }

  /** The assets a text mentions, and what publishing them would store. */
  async assetCandidates(
    input: Schema<'AssetSuggestionsInput'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'AssetSuggestions'>> {
    return this.client._v2Request('POST', '/thesis-asset-suggestions', {
      body: input,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** The Thesis return; `detail` revalues it and lists each Update's positions. */
  async thesisReturn(
    id: string,
    query: V2Query<'/theses/{thesisId}/return', 'get'> = {}
  ): Promise<Schema<'ThesisReturnInfo'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/return`, {
      query,
    });
  }

  /**
   * Every watchpoint of the current Update, in number order: what the Thesis
   * depends on, or what would show it right or wrong.
   */
  async watchpoints(id: string): Promise<Schema<'ThesisWatchpoints'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/watchpoints`);
  }

  /**
   * Who decides a rebalance of one of the caller's Theses after a watchpoint
   * condition triggers: the trade mode, which `/api/v2` calls the decision
   * mode. MANUAL asks the author every time, AUTO trades a confident
   * rebalance and asks for the rest, YOLO trades every rebalance without
   * asking. A trade publishes no Update. Author only.
   */
  async getTradeMode(id: string): Promise<Schema<'DecisionModeSetting'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/decision-mode`);
  }

  /**
   * Sets the trade mode for later proposals. Setting MANUAL again reverts
   * nothing: only a new Update with the wanted positions restores a published
   * rebalance. Author only.
   */
  async setTradeMode(
    id: string,
    patch: Schema<'DecisionModePatch'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'DecisionModeSetting'>> {
    return this.client._v2Request(
      'PATCH',
      v2Path`/theses/${id}/decision-mode`,
      { body: patch, idempotencyKey: options.idempotencyKey }
    );
  }

  /**
   * The paper Trader of one of the caller's Theses: its state (DISABLED,
   * ACTIVE or PAUSED), last recorded decision and dashboard link. Author only.
   */
  async getTrader(id: string): Promise<Schema<'ThesisTrader'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/trader`);
  }

  /**
   * Turns on a paper Trader for one of the caller's published, unarchived
   * Theses, or returns the one already on. Its `dashboard` is null, with
   * `dashboardError`, while the dashboard is not published yet: read it
   * again with getTrader. Who may enable one is a server-side rollout;
   * PERMISSION_DENIED means another author's Thesis or a rollout that is not
   * open to the caller. Author only.
   */
  async enableTrader(
    id: string,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'ThesisTrader'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/trader`, {
      idempotencyKey: options.idempotencyKey,
    });
  }

  /**
   * Pauses the Trader's wakes; its account and history stay. The way to stop
   * it for a while. Author only.
   */
  async pauseTrader(
    id: string,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'ThesisTrader'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/trader/pause`, {
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Resumes a paused Trader. Author only. */
  async resumeTrader(
    id: string,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'ThesisTrader'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/trader/resume`, {
      idempotencyKey: options.idempotencyKey,
    });
  }

  /**
   * Turns the Trader off: removes its schedules, inbox and binding and makes
   * its ledger and dashboard private (the workspace stays); state reads
   * DISABLED. Only a new enableTrader brings it back, and enabling is a
   * rollout that may not be open to the caller: use pauseTrader for a
   * temporary stop. Author only.
   */
  async disableTrader(id: string): Promise<Schema<'ThesisTrader'>> {
    return this.client._v2Request('DELETE', v2Path`/theses/${id}/trader`);
  }

  /**
   * One page of the automations attached to one of the caller's Theses,
   * oldest first (at most 50). Author only.
   */
  async listAutomations(
    id: string,
    query: ThesisPageQuery = {}
  ): Promise<Schema<'ThesisAutomationList'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/automations`, {
      query,
    });
  }

  /**
   * Attaches one of the caller's automations to one of their published,
   * unarchived Theses, pinning its live default major. Only automations
   * attach: `cronjobId` is deprecated and always INVALID_ARGUMENT, refused
   * locally before any request, so release a standalone cronjob as an
   * automation first. The attachment belongs to the Thesis's
   * latest published version, carries to its new versions and shows with its
   * automations to everyone who can read the Thesis. A platform-managed
   * automation is INVALID_ARGUMENT. CONFLICT: the Thesis is unpublished or
   * archived; or, for a new attachment only, the default major is not live,
   * the Thesis already has 50 live attachments, or another of the caller's
   * Theses holds the automation. Attaching an attached one returns the
   * existing attachment without these new-attachment checks.
   *
   * Archiving or deleting the Thesis pauses the running producer and marks
   * it THESIS_ARCHIVED; pausing or deleting its Trader pauses it and marks it
   * TRADER_PAUSED. Unarchiving resumes only a producer
   * marked THESIS_ARCHIVED, and only when the Trader, if there is one, is
   * running; when the Trader is off it relabels the mark TRADER_PAUSED
   * instead. Resuming or enabling the Trader resumes only producers marked
   * TRADER_PAUSED. One attached running while the Trader is off is paused and
   * marked TRADER_PAUSED. A producer paused by hand stays paused; resuming
   * one by hand clears its mark. `cronjobId` and `status` in the result are
   * the pinned major's producer's, null when it has none. Author only.
   */
  async attachAutomation(
    id: string,
    body: Schema<'AttachThesisAutomationBody'> & {
      /** @deprecated Always refused locally; attach an `automationId`. */
      cronjobId?: string | null;
    },
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'ThesisAutomation'>> {
    if (body.cronjobId != null) refuseCronjobTarget(body.cronjobId);
    // Only automationId is sent: the contract has no cronjobId, and the
    // gateway refuses an explicit null one.
    return this.client._v2Request('POST', v2Path`/theses/${id}/automations`, {
      body: { automationId: body.automationId },
      idempotencyKey: options.idempotencyKey,
    });
  }

  /**
   * Detaches an automation, also from an archived Thesis. It stays running
   * or paused, but the Thesis no longer resumes it. Detaching one that is
   * not attached succeeds. Author only.
   */
  detachAutomation(id: string, target: { automationId: string }): Promise<void>;
  /**
   * @deprecated A `cronjobId` target is always INVALID_ARGUMENT; it is
   * refused locally before any request. Release the cronjob as an automation
   * and detach its `automationId` instead.
   */
  detachAutomation(id: string, target: { cronjobId: string }): Promise<never>;
  async detachAutomation(
    id: string,
    target: { automationId: string } | { cronjobId: string }
  ): Promise<void> {
    if (!('automationId' in target)) refuseCronjobTarget(target.cronjobId);
    await this.client._v2Request(
      'DELETE',
      v2Path`/theses/${id}/automations/${target.automationId}`
    );
  }

  /** One page of the Thesis's rebalance proposals, newest first. Author only. */
  async listRebalanceProposals(
    id: string,
    query: ThesisPageQuery = {}
  ): Promise<Schema<'RebalanceProposalList'>> {
    return this.client._v2Request(
      'GET',
      v2Path`/theses/${id}/rebalance-proposals`,
      { query }
    );
  }

  /**
   * Accepts a waiting proposal: Backend publishes its rebalance Update. A
   * proposal that is no longer waiting is CONFLICT. Author only.
   */
  async acceptRebalanceProposal(
    id: string,
    proposalId: string,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'RebalanceProposal'>> {
    return this.client._v2Request(
      'POST',
      v2Path`/theses/${id}/rebalance-proposals/${proposalId}/accept`,
      { idempotencyKey: options.idempotencyKey }
    );
  }

  /** Declines a waiting proposal; nothing is published. Author only. */
  async declineRebalanceProposal(
    id: string,
    proposalId: string,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'RebalanceProposal'>> {
    return this.client._v2Request(
      'POST',
      v2Path`/theses/${id}/rebalance-proposals/${proposalId}/decline`,
      { idempotencyKey: options.idempotencyKey }
    );
  }

  /**
   * Publishes a new Thesis. A Thesis has no title: it is named by its
   * current Update's `summary`, which Alva always generates after publication
   * and no client sets, so leave `title` and `summary` out of the body
   * (/api/v2 ignores `title` and refuses `summary`).
   */
  async create(
    body: Schema<'NewThesis'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('POST', '/theses', {
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  async get(id: string): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}`);
  }

  /** The Thesis whose page is https://alva.ai/thesis/<number>. */
  async getByNumber(number: number): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('GET', v2Path`/theses/by-number/${number}`);
  }

  /** One Update (Thesis version) by its ID. */
  async getVersion(versionId: string): Promise<Schema<'ThesisVersion'>> {
    return this.client._v2Request('GET', v2Path`/thesis-versions/${versionId}`);
  }

  /** One Update by the Thesis number and the Update's number. */
  async getVersionByNumber(
    number: number,
    versionNumber: number
  ): Promise<Schema<'ThesisVersion'>> {
    return this.client._v2Request(
      'GET',
      v2Path`/theses/by-number/${number}/versions/${versionNumber}`
    );
  }

  /** One page of reader-visible Updates, editorial revisions folded together. */
  async listUpdates(
    id: string,
    query: ThesisPageQuery = {}
  ): Promise<Schema<'ThesisVersionList'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/updates`, {
      query,
    });
  }

  /** One page of the Thesis's Signals; its research state is `Thesis.research`. */
  async signals(
    id: string,
    query: ThesisPageQuery = {}
  ): Promise<Schema<'SignalList'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/signals`, {
      query,
    });
  }

  /**
   * One write of a Thesis from the Update `expectedVersionId` names: absent
   * members carry over, and assets, categoryIds and media replace the lists.
   * A narrower `visibility` is set before the Update is published and a
   * wider one after it, so a failure between the two never shows the
   * content to more readers than asked; `archived: false`
   * unarchives the Thesis with this content, `archived: true` archives it.
   * A stale `expectedVersionId` is CONFLICT and writes nothing. An Update
   * identical to the current one writes nothing and returns the Thesis
   * unchanged. As on create, leave `title` and `summary` out: Alva
   * regenerates the summary when the body changes, and until then it may be
   * empty.
   */
  async update(
    id: string,
    body: Schema<'ThesisUpdate'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/updates`, {
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Archives the current Update (`expectedVersionId`) and pauses research. */
  async archive(
    id: string,
    input: Schema<'ArchiveInput'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/archive`, {
      body: input,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Publishes the current content as a new Update and resumes research. */
  async unarchive(
    id: string,
    input: Schema<'ArchiveInput'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('POST', v2Path`/theses/${id}/unarchive`, {
      body: input,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Follows (stars) or unfollows a Thesis. */
  async setStarred(
    id: string,
    starred: boolean
  ): Promise<Schema<'ThesisFollow'>> {
    return starred
      ? this.client._v2Request('POST', '/me/followed-theses', {
          body: { thesisId: id },
        })
      : this.client._v2Request('DELETE', v2Path`/me/followed-theses/${id}`);
  }

  /** Resumes (true) or pauses (false) the Thesis's Signal research. */
  async setSignalEnabled(
    id: string,
    enabled: boolean
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request(
      'POST',
      enabled
        ? v2Path`/theses/${id}/research/resume`
        : v2Path`/theses/${id}/research/pause`
    );
  }

  /**
   * Changes who can read the Thesis. Leaving PAID ends paid renewals and
   * fails with reason PAID_RENEWALS_END_CONFIRMATION_REQUIRED until
   * `confirmEndPaidRenewals` is true.
   */
  async setVisibility(
    id: string,
    patch: Schema<'ThesisPatch'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Thesis'>> {
    return this.client._v2Request('PATCH', v2Path`/theses/${id}`, {
      body: patch,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /**
   * Which Signals one of the caller's Theses shows to every reader: its
   * setting, or every kind and ALL when it has none. Author only.
   */
  async signalPreferences(id: string): Promise<Schema<'SignalPreferences'>> {
    return this.client._v2Request(
      'GET',
      v2Path`/theses/${id}/signal-preferences`
    );
  }

  /** The setting the caller last saved, which prefills a new Thesis. */
  async lastSignalPreferences(): Promise<Schema<'SignalPreferences'>> {
    return this.client._v2Request('GET', '/me/thesis-signal-preferences');
  }

  /**
   * Changes which Signals a Thesis shows, for every reader, and records it as
   * the caller's last choice: a merge patch, so an absent member keeps its
   * value and `kinds` replaces the list. Author only; no Update is published.
   */
  async updateSignalPreferences(
    id: string,
    patch: Schema<'SignalPreferencesPatch'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'SignalPreferences'>> {
    return this.client._v2Request(
      'PATCH',
      v2Path`/theses/${id}/signal-preferences`,
      { body: patch, idempotencyKey: options.idempotencyKey }
    );
  }

  /**
   * Where one of the caller's Theses looks for Signals: `alva`, Alva's
   * channels, and `mine`, the kinds of the caller's own sources (X: the
   * accounts they follow or added in Alva), with the counts the setting
   * shows. Author of a user-created Thesis only.
   */
  async sources(id: string): Promise<Schema<'ThesisSources'>> {
    return this.client._v2Request('GET', v2Path`/theses/${id}/sources`);
  }

  /**
   * The sources setting the caller last saved. Clients may prefill a new
   * Thesis with it; `create` does not, so a Thesis created here reads every
   * Alva channel and none of the caller's own sources.
   */
  async lastSources(): Promise<Schema<'ThesisSources'>> {
    return this.client._v2Request('GET', '/me/thesis-sources');
  }

  /**
   * Changes where a Thesis looks and records it as the caller's last choice:
   * a merge patch, so an absent member keeps its value and a list replaces
   * the stored one. The result must read at least one source. Turning a
   * kind of `mine` on reads posts indexed from then on, never earlier ones.
   */
  async updateSources(
    id: string,
    patch: Schema<'ThesisSourcesPatch'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'ThesisSources'>> {
    return this.client._v2Request('PATCH', v2Path`/theses/${id}/sources`, {
      body: patch,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Rewrites a Thesis text; nothing is saved. */
  async rewrite(
    input: Schema<'RewriteInput'>,
    options: ThesisWriteOptions = {}
  ): Promise<Schema<'Rewrite'>> {
    return this.client._v2Request('POST', '/thesis-rewrites', {
      body: input,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** The profile whose handle is exactly `handle`, among the search matches. */
  private async exactProfile(
    kind: Schema<'ProfileKind'>,
    handle: string
  ): Promise<Schema<'Profile'>> {
    const page = await this.profileSearch(kind, handle);
    const wanted = handle.toLowerCase();
    const hit = page.items.find((p) => p.handle.toLowerCase() === wanted);
    if (!hit) throw notFound();
    return hit;
  }

  /** The one Person a name search matches; never a guess among several. */
  private async uniquePerson(name: string): Promise<Schema<'Profile'>> {
    const page = await this.profileSearch('PERSON', name);
    const more = page.nextPageToken !== null;
    if (page.items.length === 1 && !more) return page.items[0];
    if (page.items.length === 0 && !more) throw notFound();
    const candidates = page.items.map((p) => ({
      id: p.id,
      handle: p.handle,
      displayName: p.displayName,
    }));
    throw new AlvaError(
      'AMBIGUOUS_IDENTITY',
      // Agent hosts forward only Error.message, so it names the candidates.
      `Choose an exact identity before reading theses. Candidates: ${JSON.stringify(candidates)}${
        more ? ' More matches exist; refine the name.' : ''
      }`,
      400,
      { candidates, more }
    );
  }

  private async profileSearch(
    kind: Schema<'ProfileKind'>,
    query: string
  ): Promise<Schema<'ProfileList'>> {
    return this.client._v2Request('GET', '/profiles', {
      query: { query, kind, pageSize: 50 },
    });
  }
}

function invalidArgument(message: string): AlvaError {
  return new AlvaError('INVALID_ARGUMENT', message, 400);
}

function notFound(): AlvaError {
  return new AlvaError(
    'NOT_FOUND',
    'No visible matching identity or Thesis found',
    404
  );
}

/**
 * A Thesis's web page, `<origin>/thesis/<number>`: the page takes the Thesis
 * number, not its ID. `webOrigin` is `client.webOrigin`.
 */
export function thesisUrl(thesis: Schema<'Thesis'>, webOrigin: string): string {
  return `${webOrigin}/thesis/${thesis.number}`;
}
