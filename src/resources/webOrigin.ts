import { isLoopbackBaseUrl } from '../loopback.js';

/**
 * Derive the user-facing web origin (where playbooks and theses are browsable) from the
 * API base URL. Playbooks live at `<web-origin>/u/<owner>/playbooks/<name>`, theses at
 * `<web-origin>/thesis/<number>`.
 * Mirrors the env family: `api-llm.prd.alva.ai` → `https://alva.ai`,
 * `api-llm.stg.alva.ai` → `https://stg.alva.ai`. Falls back to
 * `https://alva.ai` for unrecognized hosts (custom base URLs, local-dev).
 */
export function webOriginFromApiBase(apiBaseUrl: string): string {
  try {
    const host = new URL(apiBaseUrl).hostname;
    const match = /^api-llm\.([a-z0-9-]+)\.alva\.ai$/i.exec(host);
    if (match) {
      const env = match[1].toLowerCase();
      return env === 'prd' ? 'https://alva.ai' : `https://${env}.alva.ai`;
    }
  } catch {
    // Malformed base URL — fall through to the default origin.
  }
  return 'https://alva.ai';
}

// sandbox-agent-ts resolves its own channel links the same way
// (src/mcp.ts resolveWebOrigin): these are the hosts the App and the web
// read Alva links on, and the web origin of each ALVA_ENV.
const CLIENT_WEB_HOSTS: ReadonlySet<string> = new Set([
  'alva.ai',
  'www.alva.ai',
  'alva.xyz',
  'stg.alva.ai',
  'stg.alva.xyz',
]);
const WEB_ORIGIN_BY_ENV: Readonly<Record<string, string>> = {
  prd: 'https://alva.ai',
  stg: 'https://stg.alva.xyz',
};

/** A configured web origin's origin when it is https on a client web host, with nothing else. */
function allowedWebOrigin(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      CLIENT_WEB_HOSTS.has(url.hostname)
    ) {
      return url.origin;
    }
  } catch {
    // Not a URL.
  }
  return undefined;
}

/**
 * The web origin of links: the configured one (ALVA_WEB_ORIGIN) when it is an
 * allowed https origin; else, on a sandbox run's loopback route, whose host
 * names no environment, the origin of ALVA_ENV (prd, stg); else the one the
 * API base URL implies.
 */
export function resolveWebOrigin(
  apiBaseUrl: string,
  options: { webOrigin?: string; alvaEnv?: string } = {}
): string {
  const configured = allowedWebOrigin(options.webOrigin);
  if (configured) return configured;
  if (isLoopbackBaseUrl(apiBaseUrl)) {
    const byEnv = WEB_ORIGIN_BY_ENV[options.alvaEnv?.trim() ?? ''];
    if (byEnv) return byEnv;
  }
  return webOriginFromApiBase(apiBaseUrl);
}
