/**
 * Derive the user-facing web origin (where playbooks and theses are browsable) from the
 * API base URL. Playbooks live at `<web-origin>/u/<owner>/playbooks/<name>`, theses at
 * `<web-origin>/thesis/<number>`.
 * Mirrors the env family: `api-llm.prd.alva.ai` → `https://alva.ai`,
 * `api-llm.stg.alva.ai` → `https://stg.alva.ai`. Falls back to
 * `https://alva.ai` for unrecognized hosts (custom base URLs, local-dev, a
 * sandbox run's loopback route): set the web origin itself for those
 * (`AlvaClientConfig.webOrigin`, the CLI's ALVA_WEB_ORIGIN).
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

/**
 * The web origin of links: the configured one's origin when it is an http(s)
 * URL (`https://stg.alva.ai/` is `https://stg.alva.ai`), else the one
 * derived from the API base URL.
 */
export function resolveWebOrigin(
  configured: string | undefined,
  apiBaseUrl: string
): string {
  const value = configured?.trim();
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        return url.origin;
      }
    } catch {
      // Not a URL: derive the origin instead.
    }
  }
  return webOriginFromApiBase(apiBaseUrl);
}
