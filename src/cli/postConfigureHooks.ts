import type { AlvaClient } from '../client.js';
import { AlvaError } from '../error.js';

export interface PostConfigureHook {
  name: string;
  run(client: AlvaClient): Promise<void>;
}

export interface RunHooksDeps {
  hooks?: PostConfigureHook[];
  stderr?: (s: string) => void;
}

function defaultStderr(s: string): void {
  process.stderr.write(s);
}

export const ensureArraysJwtHook: PostConfigureHook = {
  name: 'ensureArraysJwt',
  async run(client: AlvaClient): Promise<void> {
    const res = await client.arraysJwt.ensure();
    const date = res.expiresAt?.slice(0, 10) ?? 'unknown';
    const tier = res.tier?.toLowerCase() ?? 'unknown';
    const verb = res.renewed
      ? 'Arrays JWT provisioned'
      : 'Arrays JWT already current';
    process.stderr.write(`${verb} (expires ${date}, tier: ${tier})\n`);
  },
};

export const POST_CONFIGURE_HOOKS: PostConfigureHook[] = [ensureArraysJwtHook];

export async function runPostConfigureHooks(
  client: AlvaClient,
  deps?: RunHooksDeps
): Promise<void> {
  const hooks = deps?.hooks ?? POST_CONFIGURE_HOOKS;
  const stderr = deps?.stderr ?? defaultStderr;
  for (const hook of hooks) {
    try {
      await hook.run(client);
    } catch (err) {
      if (err instanceof AlvaError && err.requiredPermission) {
        // A key limited to chosen permissions may lack what a hook needs
        // (the Arrays JWT needs credentials:write); that is not a failure.
        stderr(
          `note: skipped "${hook.name}": this key lacks ${err.requiredPermission}\n`
        );
        continue;
      }
      const msg = err instanceof Error ? err.message : String(err);
      stderr(`warning: post-configure hook "${hook.name}" failed: ${msg}\n`);
    }
  }
}
