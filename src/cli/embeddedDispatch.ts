import { AlvaClient } from '../client.js';
import { AlvaError, CliUsageError } from '../error.js';
import type { Schema } from '../platformApi.js';
import { embeddedCommandDefinition } from './agentCommandDefinitions.js';
import {
  AGENT_COMMAND_HELP,
  AGENT_HELP_TEXT,
  agentHelpFor,
} from './agentHelp.js';
import type { ParsedCommand } from './commandParser.js';
import { parseEmbeddedCommand } from './embeddedCommandSchema.js';
import {
  CLI_VERSION,
  executeParsedCommand,
  feedReleaseParams,
  handleBroker,
  requireFlag,
  requireIdFlag,
} from './dispatch.js';
import { EMBEDDED_COMMAND_DEFINITIONS } from './embeddedCommandDefinitions.js';
import { formatAutomationDetail } from './productFormat.js';
import type { DispatchRuntimeDeps } from './dispatch.js';

/** Stable leaf inventory for Alpi Alva safety smokes and tooling. */
export const ALPI_ALVA_COMMAND_PATHS: readonly string[] = Object.freeze(
  EMBEDDED_COMMAND_DEFINITIONS.map((definition) => definition.path.join(' '))
);
const ALPI_ALVA_COMMAND_PATH_SET = new Set(ALPI_ALVA_COMMAND_PATHS);
const HIDDEN_BROKER_COMMANDS = new Set([
  'accounts',
  'risk-rules',
  'venues',
  'help',
]);

function selectedEmbeddedFlagValues(
  parsed: ParsedCommand,
  names: readonly string[]
): Record<string, string> {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = parsed.flags[name];
      return value === undefined ? [] : [[name, value]];
    })
  );
}

function internalCommand(
  path: readonly string[],
  flags: Record<string, string> = {}
): ParsedCommand {
  return { path, flags, positionals: [] };
}

function automationID(parsed: ParsedCommand, command: string): string {
  return requireIdFlag(parsed.flags, 'id', command);
}

function producerIDFromAutomationDetail(
  detail: unknown,
  automationId: string
): string | undefined {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) {
    throw new Error(`Automation ${automationId} returned an invalid detail`);
  }
  const raw = (detail as Record<string, unknown>).cronjobId;
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || !raw) {
    throw new Error(`Automation ${automationId} returned an invalid producer`);
  }
  return raw;
}

function producerIDFromCreate(result: unknown): string {
  if (typeof result !== 'object' || result === null) {
    throw new Error('Automation producer creation returned an invalid result');
  }
  const raw = (result as Record<string, unknown>).id;
  if (typeof raw !== 'string' || !raw) {
    throw new Error('Automation producer creation returned an invalid id');
  }
  return raw;
}

/** What became of pausing a producer whose registration is not confirmed. */
export type ProducerPause = 'paused' | 'refused' | 'unconfirmed';

/**
 * `automation create` made its producer but could not confirm the producer's
 * registration as an automation. `recoveryId` is the producer (cronjob) ID;
 * an automation is this registration only when its `cronjobId` is that ID.
 * `registration` is `rejected` when the server refused it for a reason
 * unrelated to an existing registration, or another producer holds the name,
 * and `unknown` otherwise. The producer is paused so that it does not run
 * outside its Thesis's pause handling: `producerPause` is `paused` when the
 * pause was confirmed, `refused` when the server refused it, and
 * `unconfirmed` when its answer was lost.
 */
export class AutomationRegistrationError extends AlvaError {
  readonly recoveryId: string;
  readonly registration: 'rejected' | 'unknown';
  readonly producerPause: ProducerPause;

  constructor(
    producerId: string,
    registration: 'rejected' | 'unknown',
    producerPause: ProducerPause,
    failure: unknown,
    pauseFailure?: unknown
  ) {
    const reason = errorMessage(failure);
    const state =
      producerPause === 'paused'
        ? `producer ${producerId} was paused so it does not run unregistered`
        : producerPause === 'refused'
          ? `pausing producer ${producerId} was refused (${errorMessage(pauseFailure)}), so it keeps its schedule`
          : `pausing producer ${producerId} was not confirmed (${errorMessage(pauseFailure)}), so it may still be running`;
    const next =
      registration === 'unknown'
        ? `Its registration could not be confirmed: an automation is this one only if alva automation inspect shows cronjobId ${producerId}. If one does, alva automation resume --id <that automation-id> starts it; if none does, retry alva automation create.`
        : `Producer ${producerId} is not registered; fix the cause and retry alva automation create.`;
    super(
      'AUTOMATION_REGISTRATION_FAILED',
      `Automation registration ${registration === 'unknown' ? 'outcome is unknown' : 'failed'} after producer ${producerId} was created; ${state} (recovery ID ${producerId}). ${next} Cause: ${reason}`,
      failure instanceof AlvaError ? failure.status : 0,
      {
        recoveryId: producerId,
        producerId,
        registration,
        producerPause,
        cause:
          failure instanceof AlvaError
            ? { code: failure.code, status: failure.status, message: reason }
            : { message: reason },
      }
    );
    this.name = 'AutomationRegistrationError';
    this.recoveryId = producerId;
    this.registration = registration;
    this.producerPause = producerPause;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether the server refused a request for a reason of its own: a 4xx other
 * than 408, 409 and 429. A lost answer, a 5xx, a timeout, a conflict (such
 * as the name the first, committed attempt now holds) or a rate limit may
 * follow an attempt that was applied, since the SDK retries some failures.
 */
function definiteRejection(error: unknown): boolean {
  return (
    error instanceof AlvaError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 409 &&
    error.status !== 429
  );
}

const RECONCILE_MAX_PAGES = 50;

/**
 * Looks for the registration among the caller's automations, active and
 * paused: `registered` when the automation of that name has this producer,
 * `taken` when another producer holds the name, `absent` when there is none,
 * and `unread` when they could not be read.
 */
async function findRegistration(
  client: AlvaClient,
  body: Schema<'PublishAutomationBody'>
): Promise<
  | { state: 'registered'; automationId: string }
  | { state: 'taken' | 'absent' | 'unread' }
> {
  try {
    let pageToken: string | undefined;
    for (let page = 0; page < RECONCILE_MAX_PAGES; page += 1) {
      const list = await client.automation.list(
        pageToken === undefined ? {} : { pageToken }
      );
      const named = list.items.find((item) => item.name === body.name);
      if (named !== undefined) {
        const detail = await client.automation.inspect(named.id);
        return detail.cronjobId === body.cronjobId
          ? { state: 'registered', automationId: detail.id }
          : { state: 'taken' };
      }
      if (!list.nextPageToken) return { state: 'absent' };
      pageToken = list.nextPageToken;
    }
    return { state: 'unread' };
  } catch {
    return { state: 'unread' };
  }
}

async function pauseProducer(
  client: AlvaClient,
  producerId: string
): Promise<{ pause: ProducerPause; failure?: unknown }> {
  try {
    await client.deploy.pause(producerId);
    return { pause: 'paused' };
  } catch (failure) {
    return {
      pause: definiteRejection(failure) ? 'refused' : 'unconfirmed',
      failure,
    };
  }
}

/**
 * Registers the producer as an automation. When the call fails, the
 * caller's automations are read: one of that name whose producer is this
 * one is the registration, and is returned as if the call had answered.
 * Otherwise the producer is paused and AutomationRegistrationError carries
 * its ID.
 */
async function registerAutomationProducer(
  client: AlvaClient,
  body: Schema<'PublishAutomationBody'>
): Promise<Schema<'AutomationVersion'>> {
  let failure: unknown;
  try {
    return await client.automation.publish(body);
  } catch (error) {
    failure = error;
  }
  const found = await findRegistration(client, body);
  if (found.state === 'registered') {
    return {
      automationId: found.automationId,
      cronjobId: body.cronjobId,
      major: Number.parseInt(body.version.replace(/^v/i, ''), 10),
      name: body.name,
      version: body.version,
    };
  }
  const registration =
    found.state === 'taken' ||
    (found.state === 'absent' && definiteRejection(failure))
      ? 'rejected'
      : 'unknown';
  if (found.state === 'taken') {
    failure = new AlvaError(
      'CONFLICT',
      `another producer holds the automation name '${body.name}'; choose another --name (${errorMessage(failure)})`,
      failure instanceof AlvaError ? failure.status : 409
    );
  }
  const { pause, failure: pauseFailure } = await pauseProducer(
    client,
    body.cronjobId
  );
  throw new AutomationRegistrationError(
    body.cronjobId,
    registration,
    pause,
    failure,
    pauseFailure
  );
}

async function resolveAutomationProducer(
  client: AlvaClient,
  automationId: string
): Promise<string> {
  const detail = await client.automation.inspect(automationId);
  const producerId = producerIDFromAutomationDetail(detail, automationId);
  if (producerId === undefined) {
    throw new Error(`Automation ${automationId} has no active producer`);
  }
  return producerId;
}

async function findAutomationProducer(
  client: AlvaClient,
  automationId: string
): Promise<string | undefined> {
  const detail = await client.automation.inspect(automationId);
  return producerIDFromAutomationDetail(detail, automationId);
}

async function dispatchEmbeddedAutomation(
  client: AlvaClient,
  parsed: ParsedCommand,
  meta: { profile?: string; baseUrl?: string; cliVersion?: string } | undefined,
  deps: DispatchRuntimeDeps | undefined
): Promise<unknown> {
  const definition = embeddedCommandDefinition(parsed.path);
  switch (definition.action) {
    case 'automation-inspect': {
      const id = automationID(parsed, 'automation inspect');
      const result = await client.automation.inspect(id);
      return parsed.flags.json === 'true'
        ? result
        : formatAutomationDetail(result);
    }

    case 'automation-set-visibility': {
      const id = automationID(parsed, 'automation set-visibility');
      const visibility = requireFlag(
        parsed.flags,
        'visibility',
        'automation set-visibility'
      );
      if (visibility !== 'public' && visibility !== 'private') {
        throw new CliUsageError(
          `--visibility must be one of public, private for 'automation set-visibility', got '${visibility}'`,
          'automation'
        );
      }
      return client.feed.setVisibility(
        id,
        visibility === 'public' ? 'PUBLIC' : 'PRIVATE'
      );
    }

    case 'automation-create': {
      requireFlag(parsed.flags, 'name', 'automation create');
      requireFlag(parsed.flags, 'path', 'automation create');
      requireFlag(parsed.flags, 'cron', 'automation create');
      requireFlag(parsed.flags, 'version', 'automation create');
      // Build the registration before the producer exists; its cronjob ID
      // is filled in once the producer is created.
      const registration = feedReleaseParams(
        {
          ...selectedEmbeddedFlagValues(parsed, [
            'name',
            'version',
            'view-json',
            'description',
            'changelog',
            'agent-type',
            'skip-auto-trigger',
          ]),
          'cronjob-id': 'pending',
        },
        'automation create'
      );
      const producer = await executeParsedCommand(
        client,
        internalCommand(
          ['deploy', 'create'],
          selectedEmbeddedFlagValues(parsed, [
            'name',
            'path',
            'cron',
            'args',
            'max-heap-size-mb',
            'execution-timeout-seconds',
            'run-as-service-account',
            'push-notify',
            'end-at',
            'max-runs',
          ])
        ),
        meta,
        deps
      );
      const cronjobId = producerIDFromCreate(producer);
      const automation = await registerAutomationProducer(client, {
        ...registration,
        cronjobId,
      });
      return { automation, producer };
    }

    case 'automation-update': {
      const id = automationID(parsed, 'automation update');
      const producerFlags = selectedEmbeddedFlagValues(parsed, [
        'name',
        'cron',
        'args',
        'max-heap-size-mb',
        'execution-timeout-seconds',
        'run-as-service-account',
        'push-notify',
        'clear-run-as',
      ]);
      const productFlags = selectedEmbeddedFlagValues(parsed, [
        'version',
        'description',
        'changelog',
        'agent-type',
      ]);
      if (
        Object.keys(producerFlags).length === 0 &&
        Object.keys(productFlags).length === 0
      ) {
        throw new CliUsageError(
          "'automation update' requires at least one update field",
          'automation'
        );
      }
      let cronjobId: string | undefined;
      let producer: unknown;
      if (Object.keys(producerFlags).length > 0) {
        cronjobId = await resolveAutomationProducer(client, id);
        producer = await executeParsedCommand(
          client,
          internalCommand(['deploy', 'update'], {
            id: String(cronjobId),
            ...producerFlags,
          }),
          meta,
          deps
        );
      }
      let automation: unknown;
      if (Object.keys(productFlags).length > 0) {
        try {
          automation = await executeParsedCommand(
            client,
            internalCommand(['automation', 'update'], {
              id: String(id),
              ...productFlags,
            }),
            meta,
            deps
          );
        } catch (error) {
          const suffix =
            Object.keys(producerFlags).length === 0
              ? ''
              : ` after producer ${cronjobId} was updated`;
          throw new Error(
            `Automation ${id} metadata update failed${suffix}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
      return {
        automationId: String(id),
        cronjobId,
        automation,
        producer,
      };
    }

    case 'automation-pause': {
      const id = automationID(parsed, 'automation pause');
      const cronjobId = await resolveAutomationProducer(client, id);
      await executeParsedCommand(
        client,
        internalCommand(['deploy', 'pause'], { id: String(cronjobId) }),
        meta,
        deps
      );
      let automation: Schema<'Automation'>;
      try {
        automation = await client.automation.stop(id);
      } catch (error) {
        throw new Error(
          `Automation ${id} delivery pause failed after producer ${cronjobId} was paused: ${error instanceof Error ? error.message : String(error)}`
        );
      }
      return { automationId: String(id), cronjobId, automation };
    }

    case 'automation-resume': {
      const id = automationID(parsed, 'automation resume');
      const cronjobId = await resolveAutomationProducer(client, id);
      const automation = await client.automation.resume(id);
      try {
        await executeParsedCommand(
          client,
          internalCommand(['deploy', 'resume'], { id: String(cronjobId) }),
          meta,
          deps
        );
      } catch (error) {
        throw new Error(
          `Producer ${cronjobId} resume failed after automation ${id} delivery was resumed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
      return { automationId: String(id), cronjobId, automation };
    }

    case 'automation-delete': {
      const id = automationID(parsed, 'automation delete');
      const cronjobId = await findAutomationProducer(client, id);
      if (cronjobId === undefined) {
        await client.automation.delete(id);
        return { automationId: id };
      }
      await executeParsedCommand(
        client,
        internalCommand(['deploy', 'pause'], { id: String(cronjobId) }),
        meta,
        deps
      );
      try {
        await client.automation.delete(id);
      } catch (error) {
        throw new Error(
          `Automation ${id} delete failed after producer ${cronjobId} was paused; the producer remains paused: ${error instanceof Error ? error.message : String(error)}`
        );
      }
      return { automationId: String(id), cronjobId };
    }

    case 'automation-trigger': {
      const id = automationID(parsed, 'automation trigger');
      const cronjobId = await resolveAutomationProducer(client, id);
      return executeParsedCommand(
        client,
        internalCommand(['deploy', 'trigger'], { id: String(cronjobId) }),
        meta,
        deps
      );
    }

    case 'automation-runs-list':
    case 'automation-runs-status':
    case 'automation-runs-logs': {
      const command = parsed.path.join(' ');
      const id = automationID(parsed, command);
      const cronjobId = await resolveAutomationProducer(client, id);
      const target =
        definition.action === 'automation-runs-list'
          ? 'runs'
          : definition.action === 'automation-runs-status'
            ? 'run-status'
            : 'run-logs';
      const extra =
        definition.action === 'automation-runs-list'
          ? selectedEmbeddedFlagValues(parsed, ['first', 'cursor'])
          : definition.action === 'automation-runs-status'
            ? selectedEmbeddedFlagValues(parsed, ['workflow-run-id'])
            : selectedEmbeddedFlagValues(parsed, ['run-id']);
      return executeParsedCommand(
        client,
        internalCommand(['deploy', target], {
          id: String(cronjobId),
          ...extra,
        }),
        meta,
        deps
      );
    }

    default:
      throw new Error(
        `Agent automation route '${parsed.path.join(' ')}' has no handler`
      );
  }
}

async function dispatchEmbedded(
  client: AlvaClient,
  args: string[],
  meta?: { profile?: string; baseUrl?: string; cliVersion?: string },
  deps?: DispatchRuntimeDeps
): Promise<unknown> {
  const group = args[0];
  if (group === '-v' || group === '--version') {
    return `alva version ${CLI_VERSION}`;
  }
  if (!group || group === '--help' || group === '-h') {
    return { _help: true, text: AGENT_HELP_TEXT };
  }
  const requestedHelpIndex = args.findIndex(
    (argument) => argument === '--help' || argument === '-h'
  );
  const requestedHelp = requestedHelpIndex !== -1;
  const brokerNativeHelp =
    args[0] === 'trading' && args[1] === 'broker' && requestedHelpIndex > 2;
  const bareHelp = args.every((argument) => !argument.startsWith('-'))
    ? AGENT_COMMAND_HELP[args.join(' ')]
    : undefined;
  if (bareHelp !== undefined) {
    return { _help: true, text: bareHelp };
  }
  if (requestedHelp && !brokerNativeHelp) {
    const helpIndex = requestedHelpIndex;
    const helpPath = args.slice(0, helpIndex);
    const treeHelp =
      helpIndex === args.length - 1 &&
      helpPath.every((argument) => !argument.startsWith('-'))
        ? AGENT_COMMAND_HELP[helpPath.join(' ')]
        : undefined;
    if (
      treeHelp !== undefined &&
      !ALPI_ALVA_COMMAND_PATH_SET.has(helpPath.join(' '))
    ) {
      return { _help: true, text: treeHelp };
    }
  }

  const parsed = parseEmbeddedCommand(args);
  if ((requestedHelp && !brokerNativeHelp) || parsed.flags.help !== undefined) {
    return {
      _help: true,
      text: agentHelpFor(args) ?? AGENT_HELP_TEXT,
    };
  }
  const action = embeddedCommandDefinition(parsed.path).action;
  if (action?.startsWith('automation-')) {
    return dispatchEmbeddedAutomation(client, parsed, meta, deps);
  }
  if (parsed.path.join(' ') === 'trading broker') {
    const brokerArgv = parsed.passthrough ?? [];
    const command = brokerArgv[0];
    if (HIDDEN_BROKER_COMMANDS.has(command)) {
      const replacement =
        command === 'accounts' || command === 'risk-rules'
          ? `alva trading ${command}`
          : 'alva trading broker describe';
      throw new CliUsageError(
        `'trading broker ${command}' is not part of the Slim Broker tree; use '${replacement}'`,
        'trading'
      );
    }
    const commandSelector = brokerArgv.findIndex(
      (argument) => argument === '--command'
    );
    const describedCommand = brokerArgv[commandSelector + 1];
    if (
      command === 'describe' &&
      commandSelector !== -1 &&
      HIDDEN_BROKER_COMMANDS.has(describedCommand)
    ) {
      const message =
        describedCommand === 'accounts' || describedCommand === 'risk-rules'
          ? `Shared trading prerequisites are described by 'alva trading ${describedCommand}'`
          : `'trading broker describe --command ${describedCommand}' is not part of the Slim Broker tree`;
      throw new CliUsageError(message, 'trading');
    }
    const result = await handleBroker(client, brokerArgv, deps);
    return command === 'describe'
      ? adaptEmbeddedBrokerDescription(result)
      : result;
  }
  return dispatchEmbeddedTarget(client, parsed, meta, deps);
}

async function dispatchEmbeddedTarget(
  client: AlvaClient,
  parsed: ParsedCommand,
  meta: { profile?: string; baseUrl?: string; cliVersion?: string } | undefined,
  deps: DispatchRuntimeDeps | undefined
): Promise<unknown> {
  const definition = embeddedCommandDefinition(parsed.path);
  let target: ParsedCommand;
  if (
    definition.action === 'schedule-self' ||
    definition.action === 'steward-self'
  ) {
    const family = parsed.path[0];
    if (!client.originInboxPath)
      throw new CliUsageError(
        `${family} requires a host-attached Session Inbox`,
        family
      );
    target = {
      ...parsed,
      flags: { ...parsed.flags, 'inbox-path': client.originInboxPath },
    };
  } else if (definition.action === 'notification-set-preference') {
    const value = parsed.flags['session-completed'];
    if (value !== 'enabled' && value !== 'disabled') {
      throw new CliUsageError(
        "--session-completed must be 'enabled' or 'disabled' for 'account notifications set-preference'",
        'account'
      );
    }
    target = internalCommand([
      'notification-preferences',
      value === 'enabled'
        ? 'enable-session-completed'
        : 'disable-session-completed',
    ]);
  } else if (definition.action === 'signal-execute') {
    const { live, ...flags } = parsed.flags;
    target = {
      ...parsed,
      path: ['trading', 'execute'],
      flags: live === 'true' ? flags : { ...flags, 'dry-run': 'true' },
    };
  } else if (definition.targetPath !== undefined) {
    target = { ...parsed, path: definition.targetPath };
  } else {
    throw new Error(
      `Embedded command '${parsed.path.join(' ')}' has no execution path`
    );
  }
  try {
    if (target.path[0] === 'broker') {
      return await handleBroker(
        client,
        [...target.path.slice(1), ...(target.passthrough ?? [])],
        deps
      );
    }
    return await executeParsedCommand(client, target, meta, deps);
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error;
    const targetName = target.path.join(' ');
    const command = parsed.path.join(' ');
    const message = error.message.replaceAll(targetName, command);
    throw new CliUsageError(message, parsed.path[0]);
  }
}

function adaptEmbeddedBrokerDescription(value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    return value
      .replaceAll('alva broker accounts', 'alva trading accounts')
      .replaceAll('alva broker risk-rules', 'alva trading risk-rules')
      .replaceAll('alva broker', 'alva trading broker');
  }
  if (Array.isArray(value)) {
    const items =
      key === 'commands'
        ? value.filter((item) => {
            if (typeof item !== 'object' || item === null) return true;
            const name = (item as Record<string, unknown>).name;
            return (
              name !== 'accounts' &&
              name !== 'risk-rules' &&
              name !== 'venues' &&
              name !== 'help'
            );
          })
        : value;
    return items.map((item) => adaptEmbeddedBrokerDescription(item));
  }
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, item]) => [
      field,
      adaptEmbeddedBrokerDescription(item, field),
    ])
  );
}

export async function dispatch(
  client: AlvaClient,
  args: string[],
  meta?: { profile?: string; baseUrl?: string; cliVersion?: string },
  deps?: DispatchRuntimeDeps
): Promise<unknown> {
  return dispatchEmbedded(client, args, meta, { ...deps, runtime: 'jagent' });
}

export { CLI_VERSION, DEFAULT_RUN_TIMEOUT_MS } from './dispatch.js';
export { CliUsageError } from '../error.js';
export type {
  DispatchLocalFiles,
  DispatchRuntime,
  DispatchRuntimeDeps,
} from './dispatch.js';
