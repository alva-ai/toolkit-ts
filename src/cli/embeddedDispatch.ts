import { AlvaClient } from '../client.js';
import { AlvaError, CliUsageError } from '../error.js';
import { generateRequestId, type Schema } from '../platformApi.js';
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

/**
 * `automation create` made its producer but could not confirm the producer's
 * registration as an automation. `recoveryId` is the producer (cronjob) ID.
 * `registration` is `rejected` when the server refused it and `unknown` when
 * the outcome was lost (network failure, timeout or 5xx even after replaying
 * the same Idempotency-Key). The producer is paused (`producerPaused`) so
 * that it does not run outside its Thesis's pause handling; when pausing
 * failed it is still running.
 */
export class AutomationRegistrationError extends AlvaError {
  readonly recoveryId: string;
  readonly registration: 'rejected' | 'unknown';
  readonly producerPaused: boolean;

  constructor(
    producerId: string,
    name: string,
    registration: 'rejected' | 'unknown',
    producerPaused: boolean,
    failure: unknown,
    pauseFailure?: unknown
  ) {
    const reason = errorMessage(failure);
    const state = producerPaused
      ? 'it was paused so it does not run unregistered'
      : `pausing it failed (${errorMessage(pauseFailure)}), so it is still running`;
    const next =
      registration === 'unknown'
        ? `The registration may have succeeded: look for '${name}' in alva automation list --status all before retrying; if it is there, alva automation resume --id <automation-id> starts it.`
        : 'Fix the cause and retry alva automation create.';
    super(
      'AUTOMATION_REGISTRATION_FAILED',
      `Automation registration ${registration === 'unknown' ? 'outcome is unknown' : 'failed'} after producer ${producerId} was created; ${state} (recovery ID ${producerId}). ${next} Cause: ${reason}`,
      failure instanceof AlvaError ? failure.status : 0,
      {
        recoveryId: producerId,
        producerId,
        registration,
        producerPaused,
        cause:
          failure instanceof AlvaError
            ? { code: failure.code, status: failure.status, message: reason }
            : { message: reason },
      }
    );
    this.name = 'AutomationRegistrationError';
    this.recoveryId = producerId;
    this.registration = registration;
    this.producerPaused = producerPaused;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether a failed registration may have been applied anyway: its response
 * was lost (network error, timeout), the server failed (5xx, 408), or the
 * same Idempotency-Key is still being processed.
 */
function registrationOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof AlvaError)) return !(error instanceof CliUsageError);
  return (
    error.status === 0 ||
    error.status === 408 ||
    error.status >= 500 ||
    (error.status === 409 && error.reason === 'IDEMPOTENCY_KEY_IN_USE')
  );
}

/**
 * Registers the producer as an automation. A lost or failed-server response
 * is reconciled by replaying the same Idempotency-Key once, which returns the
 * stored answer when the first attempt registered. When the registration is
 * not confirmed, the producer is paused and AutomationRegistrationError
 * carries its ID.
 */
async function registerAutomationProducer(
  client: AlvaClient,
  body: Schema<'PublishAutomationBody'>
): Promise<Schema<'AutomationVersion'>> {
  const idempotencyKey = generateRequestId();
  let failure: unknown;
  try {
    return await client.automation.publish(body, { idempotencyKey });
  } catch (error) {
    failure = error;
  }
  if (registrationOutcomeUnknown(failure)) {
    try {
      return await client.automation.publish(body, { idempotencyKey });
    } catch (error) {
      failure = error;
    }
  }
  const registration = registrationOutcomeUnknown(failure)
    ? 'unknown'
    : 'rejected';
  try {
    await client.deploy.pause(body.cronjobId);
  } catch (pauseFailure) {
    throw new AutomationRegistrationError(
      body.cronjobId,
      body.name,
      registration,
      false,
      failure,
      pauseFailure
    );
  }
  throw new AutomationRegistrationError(
    body.cronjobId,
    body.name,
    registration,
    true,
    failure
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
