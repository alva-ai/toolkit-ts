/** The hosts of a sandbox run's loopback route (keyless mode). */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost']);

/** Whether a base URL's host is 127.0.0.1 or localhost. */
export function isLoopbackBaseUrl(baseUrl: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * A base URL as the CLI prints it. A sandbox run's loopback route
 * (`http://127.0.0.1:<port>/<route-key>`) prints as its origin: the path is
 * a capability, which calls the platform as the run while the route is
 * open. Any other base URL, and a loopback one with nothing after the
 * origin, prints as given.
 */
export function printableBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return baseUrl;
  }
  if (!LOOPBACK_HOSTS.has(url.hostname) || url.href === `${url.origin}/`) {
    return baseUrl;
  }
  return url.origin;
}
