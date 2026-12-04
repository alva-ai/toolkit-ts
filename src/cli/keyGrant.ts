/**
 * API keys limited to chosen permissions (alva-backend
 * docs/changelogs/2026-11-30-scoped-api-keys.md): what `alva auth login`
 * requests, what it stores, and the hints it prints. The server owns the
 * permission vocabulary and validates every name; the CLI passes names
 * through.
 */

import type { AlvaError } from '../error.js';
import { printableBaseUrl } from '../loopback.js';

/** The OAuth scope token of the read-only preset. */
export const READ_ONLY_PRESET = 'preset:read_only';
export const DEFAULT_KEY_LIFETIME_DAYS = 90;
export const MAX_KEY_LIFETIME_DAYS = 365;
const EXPIRY_WARNING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// Permissions an API key never holds (the server's GrantNever class). A
// command that needs one needs a full-access key, so the hint never
// suggests asking for it.
const NEVER_HELD = new Set([
  'trading_limits:write',
  'agent:invoke',
  'automation:write',
]);

/** The limited key `alva auth login` asks for. */
export interface KeyRequest {
  /** Permission names or `preset:<name>` tokens, sent after `cli` in scope. */
  tokens: string[];
  expiresInDays: number;
}

/**
 * The key request of the login flags: `--read-only`, or `--permissions
 * a,b`, with an optional `--expires-in <days>`; undefined asks for a
 * full-access key.
 */
export function parseKeyRequest(flags: {
  readOnly?: boolean;
  permissions?: string;
  expiresIn?: string;
}): KeyRequest | undefined {
  const names = (flags.permissions ?? '')
    .split(/[\s,]+/)
    .filter((name) => name !== '');
  if (flags.permissions !== undefined && names.length === 0) {
    // An empty list (an unset shell variable) must never fall back to a
    // full-access key.
    throw new Error('--permissions needs at least one permission.');
  }
  if (flags.readOnly && names.length > 0) {
    throw new Error('Use either --read-only or --permissions, not both.');
  }
  if (!flags.readOnly && names.length === 0) {
    if (flags.expiresIn !== undefined) {
      throw new Error(
        '--expires-in applies to a key limited with --read-only or --permissions.'
      );
    }
    return undefined;
  }
  for (const name of names) {
    if (!/^[a-z0-9_]+:[a-z0-9_]+$/.test(name)) {
      throw new Error(
        `"${name}" is not a permission name (resource:level, such as market:read).`
      );
    }
  }
  return {
    tokens: flags.readOnly ? [READ_ONLY_PRESET] : [...new Set(names)],
    expiresInDays: parseLifetime(flags.expiresIn),
  };
}

function parseLifetime(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_KEY_LIFETIME_DAYS;
  const match = /^(\d+)d?$/.exec(raw.trim());
  const days = match ? Number(match[1]) : NaN;
  if (!Number.isInteger(days) || days < 1 || days > MAX_KEY_LIFETIME_DAYS) {
    throw new Error(
      `--expires-in must be a number of days from 1 to ${MAX_KEY_LIFETIME_DAYS}, such as 90d.`
    );
  }
  return days;
}

/** The OAuth scope of the authorize URL: `cli`, then the request's tokens. */
export function authorizeScope(request: KeyRequest | undefined): string {
  return ['cli', ...(request?.tokens ?? [])].join(' ');
}

/**
 * The permissions of a granted scope (`cli` then names); undefined for a
 * full-access key.
 */
export function grantedPermissions(
  scope: string | undefined
): string[] | undefined {
  const names = (scope ?? '')
    .split(' ')
    .filter((token) => token !== '' && token !== 'cli');
  return names.length > 0 ? names : undefined;
}

/**
 * What to print when a key limited to `granted` lacks `required`; nothing
 * for a full-access key.
 */
export function missingPermissionHint(
  required: string,
  granted: string[] | undefined,
  target?: LoginTarget
): string | undefined {
  if (!granted) return undefined;
  if (NEVER_HELD.has(required)) {
    return `This key is limited to chosen permissions, and ${required} needs a full-access key: run \`${loginCommand(target)}\` without --permissions.`;
  }
  const union = [...new Set([...granted, required])].sort();
  return `This key lacks ${required}. Sign in again to add it: ${loginCommand(target)} --permissions ${union.join(',')}`;
}

/** The endpoints `alva auth login` uses without --auth-url and --base-url. */
export const DEFAULT_AUTH_URL = 'https://alva.ai';
export const DEFAULT_BASE_URL = 'https://api-llm.prd.alva.ai';

/**
 * Where the stored key was issued: its profile and its endpoints. Login
 * writes to `--profile` or "default" (it does not read ALVA_PROFILE) and
 * signs in to production unless told otherwise, so a hint names any other
 * profile and endpoint.
 */
export interface LoginTarget {
  profile?: string;
  authUrl?: string;
  baseUrl?: string;
}

/** The login command that replaces the key of `target`. */
function loginCommand(target: LoginTarget | undefined): string {
  const parts = ['alva auth login'];
  if (target?.profile && target.profile !== 'default') {
    parts.push(`--profile ${shellQuote(target.profile)}`);
  }
  if (target?.authUrl && target.authUrl !== DEFAULT_AUTH_URL) {
    parts.push(`--auth-url ${shellQuote(target.authUrl)}`);
  }
  if (target?.baseUrl && target.baseUrl !== DEFAULT_BASE_URL) {
    parts.push(`--base-url ${shellQuote(printableBaseUrl(target.baseUrl))}`);
  }
  return parts.join(' ');
}

/** `value` as one POSIX shell word, quoted only when it needs it. */
function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:@%+=-]+$/.test(value)
    ? value
    : `'${value.replaceAll("'", `'\\''`)}'`;
}

/** What to print when a limited key reaches a route that refuses it. */
export function scopeDeniedHint(
  granted: string[] | undefined,
  target?: LoginTarget
): string | undefined {
  if (!granted) return undefined;
  return `This command does not accept keys limited to chosen permissions yet. Sign in with a full-access key: run \`${loginCommand(target)}\` without --permissions.`;
}

/** A warning when the stored key expires within a week; else undefined. */
export function expiryWarning(
  expiresAt: string | undefined,
  now: Date,
  permissions?: string[],
  target?: LoginTarget
): string | undefined {
  if (!expiresAt) return undefined;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at) || at - now.getTime() > EXPIRY_WARNING_DAYS * DAY_MS) {
    return undefined;
  }
  const date = new Date(at).toISOString().slice(0, 10);
  // Renewal asks for the same permissions, so it keeps the key limited.
  const renew = permissions
    ? `${loginCommand(target)} --permissions ${permissions.join(',')}`
    : loginCommand(target);
  return at <= now.getTime()
    ? `Your API key expired on ${date}. Run \`${renew}\` to get a new one.`
    : `Your API key expires on ${date}. Run \`${renew}\` to renew it.`;
}

/**
 * The hint printed with an error from a key limited to chosen permissions:
 * how to get the permission it lacks, or a full-access key. A scope denial
 * is a problem reason on /api/v2 and an error code on /api/v1.
 */
export function limitedKeyHint(
  error: Pick<AlvaError, 'code' | 'reason' | 'requiredPermission'>,
  keyPermissions: string[] | undefined,
  target: LoginTarget | undefined
): string | undefined {
  if (error.requiredPermission) {
    return missingPermissionHint(
      error.requiredPermission,
      keyPermissions,
      target
    );
  }
  if (
    error.code === 'API_KEY_SCOPE_DENIED' ||
    error.reason === 'API_KEY_SCOPE_DENIED'
  ) {
    return scopeDeniedHint(keyPermissions, target);
  }
  return undefined;
}
