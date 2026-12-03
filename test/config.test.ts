import { describe, it, expect, vi } from 'vitest';
import * as fsPromises from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  assertConfigWritable,
  loadConfig,
  writeConfig,
} from '../src/cli/config.js';

describe('loadConfig', () => {
  it('--api-key flag wins over env and file', () => {
    const result = loadConfig({
      argv: ['--api-key', 'from-flag'],
      env: { ALVA_API_KEY: 'from-env' },
      readFile: () =>
        JSON.stringify({
          profiles: { default: { apiKey: 'from-file' } },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('from-flag');
  });

  it("reports the stored key's limits only for the key read from the file", () => {
    const file = JSON.stringify({
      profiles: {
        default: {
          apiKey: 'from-file',
          permissions: ['market:read'],
          expiresAt: '2027-03-01T00:00:00.000Z',
        },
      },
    });
    const fromFile = loadConfig({
      argv: [],
      env: {},
      readFile: () => file,
      homedir: () => '/home/test',
    });
    expect(fromFile.keyPermissions).toEqual(['market:read']);
    expect(fromFile.keyExpiresAt).toBe('2027-03-01T00:00:00.000Z');

    const fromEnv = loadConfig({
      argv: [],
      env: { ALVA_API_KEY: 'from-env' },
      readFile: () => file,
      homedir: () => '/home/test',
    });
    expect(fromEnv.keyPermissions).toBeUndefined();
    expect(fromEnv.keyExpiresAt).toBeUndefined();
  });

  it('ALVA_API_KEY env wins over file', () => {
    const result = loadConfig({
      argv: [],
      env: { ALVA_API_KEY: 'from-env' },
      readFile: () =>
        JSON.stringify({
          profiles: { default: { apiKey: 'from-file' } },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('from-env');
  });

  it('respects XDG_CONFIG_HOME', () => {
    let readPath = '';
    const result = loadConfig({
      argv: [],
      env: { XDG_CONFIG_HOME: '/custom/config' },
      readFile: (path: string) => {
        readPath = path;
        return JSON.stringify({
          profiles: { default: { apiKey: 'from-xdg' } },
        });
      },
      homedir: () => '/home/test',
    });
    expect(readPath).toBe('/custom/config/alva/config.json');
    expect(result.apiKey).toBe('from-xdg');
  });

  it('falls back to ~/.config/alva when XDG_CONFIG_HOME not set', () => {
    let readPath = '';
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: (path: string) => {
        readPath = path;
        return JSON.stringify({
          profiles: { default: { apiKey: 'from-default' } },
        });
      },
      homedir: () => '/home/test',
    });
    expect(readPath).toBe('/home/test/.config/alva/config.json');
    expect(result.apiKey).toBe('from-default');
  });

  it('returns undefined apiKey when no config found', () => {
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBeUndefined();
  });

  it('throws on malformed JSON', () => {
    expect(() =>
      loadConfig({
        argv: [],
        env: {},
        readFile: () => '{bad json',
        homedir: () => '/home/test',
      })
    ).toThrow(/Failed to parse/);
  });

  it('--base-url flag overrides default', () => {
    const result = loadConfig({
      argv: ['--base-url', 'http://localhost:8080'],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.baseUrl).toBe('http://localhost:8080');
  });

  it('ALVA_ENDPOINT env overrides default', () => {
    const result = loadConfig({
      argv: [],
      env: { ALVA_ENDPOINT: 'http://localhost:9090' },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.baseUrl).toBe('http://localhost:9090');
  });

  it('reads legacy flat config format as default profile', () => {
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: () => JSON.stringify({ apiKey: 'legacy-key' }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('legacy-key');
    expect(result.profile).toBe('default');
  });

  it('reads legacy flat config with baseUrl', () => {
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: () =>
        JSON.stringify({
          apiKey: 'legacy-key',
          baseUrl: 'http://legacy',
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('legacy-key');
    expect(result.baseUrl).toBe('http://legacy');
  });

  it('--profile flag selects named profile', () => {
    const result = loadConfig({
      argv: ['--profile', 'staging'],
      env: {},
      readFile: () =>
        JSON.stringify({
          profiles: {
            default: { apiKey: 'default-key' },
            staging: {
              apiKey: 'staging-key',
              baseUrl: 'http://staging',
            },
          },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('staging-key');
    expect(result.baseUrl).toBe('http://staging');
    expect(result.profile).toBe('staging');
  });

  it('ALVA_PROFILE env selects named profile', () => {
    const result = loadConfig({
      argv: [],
      env: { ALVA_PROFILE: 'staging' },
      readFile: () =>
        JSON.stringify({
          profiles: {
            default: { apiKey: 'default-key' },
            staging: { apiKey: 'staging-key' },
          },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('staging-key');
    expect(result.profile).toBe('staging');
  });

  it('--profile flag overrides ALVA_PROFILE env', () => {
    const result = loadConfig({
      argv: ['--profile', 'dev'],
      env: { ALVA_PROFILE: 'staging' },
      readFile: () =>
        JSON.stringify({
          profiles: {
            staging: { apiKey: 'staging-key' },
            dev: { apiKey: 'dev-key' },
          },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBe('dev-key');
    expect(result.profile).toBe('dev');
  });

  it('returns undefined for non-existent profile', () => {
    const result = loadConfig({
      argv: ['--profile', 'nonexistent'],
      env: {},
      readFile: () =>
        JSON.stringify({
          profiles: { default: { apiKey: 'default-key' } },
        }),
      homedir: () => '/home/test',
    });
    expect(result.apiKey).toBeUndefined();
    expect(result.profile).toBe('nonexistent');
  });

  it('arraysBaseUrl defaults to https://data-tools.prd.arrays.org', () => {
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.arraysBaseUrl).toBe('https://data-tools.prd.arrays.org');
  });

  it('ARRAYS_ENDPOINT env overrides default arraysBaseUrl', () => {
    const result = loadConfig({
      argv: [],
      env: { ARRAYS_ENDPOINT: 'https://e.example' },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.arraysBaseUrl).toBe('https://e.example');
  });

  it('--arrays-endpoint flag overrides default arraysBaseUrl', () => {
    const result = loadConfig({
      argv: ['--arrays-endpoint', 'https://f.example'],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.arraysBaseUrl).toBe('https://f.example');
  });

  it('--arrays-endpoint flag wins over ARRAYS_ENDPOINT env', () => {
    const result = loadConfig({
      argv: ['--arrays-endpoint', 'https://f.example'],
      env: { ARRAYS_ENDPOINT: 'https://e.example' },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.arraysBaseUrl).toBe('https://f.example');
  });

  it('--arrays-endpoint=value form is parsed', () => {
    const result = loadConfig({
      argv: ['--arrays-endpoint=https://g.example'],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.arraysBaseUrl).toBe('https://g.example');
  });

  it('defaults profile to "default"', () => {
    const result = loadConfig({
      argv: [],
      env: {},
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.profile).toBe('default');
  });

  it('loadConfig reads ALVA_GA_* env vars into config', () => {
    const result = loadConfig({
      argv: [],
      env: {
        ALVA_API_KEY: 'ak',
        ALVA_GA_CLIENT_ID: 'cid',
        ALVA_GA_SESSION_ID: 'sid',
        ALVA_UTM_PARAMS: '{"utm_source":"x"}',
      },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.gaClientId).toBe('cid');
    expect(result.gaSessionId).toBe('sid');
    expect(result.utmParams).toBe('{"utm_source":"x"}');
  });

  it('loadConfig omits ALVA_GA_* config fields when env unset', () => {
    const result = loadConfig({
      argv: [],
      env: { ALVA_API_KEY: 'ak' },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.gaClientId).toBeUndefined();
    expect(result.gaSessionId).toBeUndefined();
    expect(result.utmParams).toBeUndefined();
  });

  it('loadConfig reads the sandbox session id and kind', () => {
    const result = loadConfig({
      argv: [],
      env: {
        ALVA_API_KEY: 'ak',
        ALVA_SESSION_ID: '123',
        ALVA_SESSION_KIND: 'channel_group',
      },
      readFile: () => {
        throw new Error('ENOENT');
      },
      homedir: () => '/home/test',
    });
    expect(result.originSessionId).toBe('123');
    expect(result.originSessionKind).toBe('channel_group');
  });

  describe('web origin of links', () => {
    const route = 'http://127.0.0.1:4318/route';
    const load = (env: Record<string, string>) =>
      loadConfig({
        argv: [],
        env,
        readFile: () => {
          throw new Error('ENOENT');
        },
        homedir: () => '/home/test',
      }).webOrigin;

    it('is ALVA_WEB_ORIGIN when it is an allowed https origin', () => {
      expect(
        load({ ALVA_ENDPOINT: route, ALVA_WEB_ORIGIN: 'https://stg.alva.ai' })
      ).toBe('https://stg.alva.ai');
    });

    it('is ALVA_ENV’s on a loopback route, as sandbox-agent-ts maps it', () => {
      expect(load({ ALVA_ENDPOINT: route, ALVA_ENV: 'stg' })).toBe(
        'https://stg.alva.xyz'
      );
      expect(load({ ALVA_ENDPOINT: route, ALVA_ENV: 'prd' })).toBe(
        'https://alva.ai'
      );
      expect(
        load({
          ALVA_ENDPOINT: route,
          ALVA_ENV: 'stg',
          ALVA_WEB_ORIGIN: 'https://evil.example',
        })
      ).toBe('https://stg.alva.xyz');
    });

    it.each(['dev', 'constructor', 'toString', '__proto__', 'hasOwnProperty'])(
      'is unset for ALVA_ENV %j',
      (alvaEnv) => {
        expect(
          load({ ALVA_ENDPOINT: route, ALVA_ENV: alvaEnv })
        ).toBeUndefined();
      }
    );

    it('leaves a non-loopback base URL to name its environment', () => {
      expect(
        load({ ALVA_ENDPOINT: 'https://api-llm.prd.alva.ai', ALVA_ENV: 'stg' })
      ).toBeUndefined();
      expect(load({ ALVA_ENV: 'stg' })).toBeUndefined();
      expect(load({})).toBeUndefined();
    });
  });
});

describe('writeConfig', () => {
  const makeDeps = () => ({
    env: {} as Record<string, string | undefined>,
    homedir: () => '/home/test',
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockRejectedValue(new Error('ENOENT')),
  });

  it('writes config file with apiKey under default profile', async () => {
    const deps = makeDeps();
    const result = await writeConfig({ apiKey: 'test-key' }, deps);
    expect(result.apiKey).toBe('test-key');
    expect(result.profile).toBe('default');
    const written = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    expect(written.profiles.default.apiKey).toBe('test-key');
  });

  it('writes config file with apiKey and baseUrl', async () => {
    const deps = makeDeps();
    const result = await writeConfig(
      { apiKey: 'k', baseUrl: 'http://localhost' },
      deps
    );
    expect(result.apiKey).toBe('k');
    expect(result.baseUrl).toBe('http://localhost');
    const written = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    expect(written.profiles.default).toEqual({
      apiKey: 'k',
      baseUrl: 'http://localhost',
    });
  });

  it("saves a limited key's permissions and expiry, and a later full key drops them", async () => {
    const deps = makeDeps();
    await writeConfig(
      {
        apiKey: 'limited',
        permissions: ['market:read'],
        expiresAt: '2027-03-01T00:00:00.000Z',
      },
      deps
    );
    const limited = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    expect(limited.profiles.default).toEqual({
      apiKey: 'limited',
      permissions: ['market:read'],
      expiresAt: '2027-03-01T00:00:00.000Z',
    });

    deps.readFile.mockResolvedValue(JSON.stringify(limited));
    await writeConfig({ apiKey: 'full' }, deps);
    const full = JSON.parse(deps.writeFile.mock.calls[1][1] as string);
    expect(full.profiles.default).toEqual({ apiKey: 'full' });
  });

  it('writes to named profile', async () => {
    const deps = makeDeps();
    const result = await writeConfig(
      { apiKey: 'stg-key', baseUrl: 'http://staging' },
      deps,
      'staging'
    );
    expect(result.apiKey).toBe('stg-key');
    expect(result.profile).toBe('staging');
    const written = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    expect(written.profiles.staging).toEqual({
      apiKey: 'stg-key',
      baseUrl: 'http://staging',
    });
  });

  it('creates parent directories', async () => {
    const deps = makeDeps();
    await writeConfig({ apiKey: 'k' }, deps);
    expect(deps.mkdir).toHaveBeenCalledWith('/home/test/.config/alva', {
      recursive: true,
    });
  });

  it('sets file permissions to 0o600', async () => {
    const deps = makeDeps();
    await writeConfig({ apiKey: 'k' }, deps);
    expect(deps.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ mode: 0o600 })
    );
  });

  it('merges with existing profiles', async () => {
    const deps = makeDeps();
    deps.readFile.mockResolvedValue(
      JSON.stringify({
        profiles: {
          default: { apiKey: 'old', baseUrl: 'http://existing' },
        },
      })
    );
    const result = await writeConfig({ apiKey: 'new-key' }, deps, 'staging');
    expect(result.apiKey).toBe('new-key');
    // Verify existing default profile is preserved
    const written = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    expect(written.profiles.default.apiKey).toBe('old');
    expect(written.profiles.staging.apiKey).toBe('new-key');
  });

  it('migrates legacy flat format to profiles on write', async () => {
    const deps = makeDeps();
    deps.readFile.mockResolvedValue(
      JSON.stringify({ apiKey: 'legacy-key', baseUrl: 'http://legacy' })
    );
    await writeConfig({ apiKey: 'new-key' }, deps, 'staging');
    const written = JSON.parse(deps.writeFile.mock.calls[0][1] as string);
    // Legacy config migrated to default profile
    expect(written.profiles.default).toEqual({
      apiKey: 'legacy-key',
      baseUrl: 'http://legacy',
    });
    // New profile added
    expect(written.profiles.staging.apiKey).toBe('new-key');
    // No legacy root fields
    expect(written.apiKey).toBeUndefined();
  });

  it('propagates mkdir failure', async () => {
    const deps = makeDeps();
    deps.mkdir.mockRejectedValue(new Error('EACCES'));
    await expect(writeConfig({ apiKey: 'k' }, deps)).rejects.toThrow('EACCES');
  });

  it('propagates writeFile failure', async () => {
    const deps = makeDeps();
    deps.writeFile.mockRejectedValue(new Error('ENOSPC'));
    await expect(writeConfig({ apiKey: 'k' }, deps)).rejects.toThrow('ENOSPC');
  });

  it('respects XDG_CONFIG_HOME', async () => {
    const deps = makeDeps();
    deps.env = { XDG_CONFIG_HOME: '/custom/xdg' };
    await writeConfig({ apiKey: 'k' }, deps);
    expect(deps.mkdir).toHaveBeenCalledWith('/custom/xdg/alva', {
      recursive: true,
    });
    expect(deps.writeFile).toHaveBeenCalledWith(
      '/custom/xdg/alva/config.json',
      expect.any(String),
      expect.any(Object)
    );
  });
});

describe('assertConfigWritable (real files)', () => {
  async function tempConfigHome() {
    const home = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'alva-cfg-'));
    const file = path.join(home, 'alva', 'config.json');
    const deps = {
      env: { XDG_CONFIG_HOME: home } as Record<string, string | undefined>,
      homedir: () => home,
      mkdir: (dir: string, options: { recursive: boolean }) =>
        fsPromises.mkdir(dir, options).then(() => undefined),
      writeFile: (
        target: string,
        data: string,
        options: { mode: number; flag?: string }
      ) => fsPromises.writeFile(target, data, options),
      readFile: (target: string) => fsPromises.readFile(target, 'utf-8'),
    };
    return { home, file, deps };
  }

  it('leaves an existing config byte for byte', async () => {
    const { home, file, deps } = await tempConfigHome();
    const existing = '{"apiKey":"alva_legacy","baseUrl":"https://x"}';
    await fsPromises.mkdir(path.dirname(file), { recursive: true });
    await fsPromises.writeFile(file, existing);

    await assertConfigWritable(deps);

    expect(await fsPromises.readFile(file, 'utf-8')).toBe(existing);
    await fsPromises.rm(home, { recursive: true, force: true });
  });

  it('creates an empty config, readable only by the user, when there is none', async () => {
    const { home, file, deps } = await tempConfigHome();

    await assertConfigWritable(deps);

    expect(JSON.parse(await fsPromises.readFile(file, 'utf-8'))).toEqual({
      profiles: {},
    });
    if (process.platform !== 'win32') {
      expect((await fsPromises.stat(file)).mode & 0o777).toBe(0o600);
    }
    await fsPromises.rm(home, { recursive: true, force: true });
  });

  it('a write that fails after opening the config leaves it intact', async () => {
    // Models a full disk or file-size limit: the file opens, the write fails.
    const { home, file, deps } = await tempConfigHome();
    const existing = JSON.stringify({
      profiles: { default: { apiKey: 'alva_keep' } },
    });
    await fsPromises.mkdir(path.dirname(file), { recursive: true });
    await fsPromises.writeFile(file, existing);
    const failingDeps = {
      ...deps,
      writeFile: async (
        target: string,
        _data: string,
        options: { mode: number; flag?: string }
      ) => {
        await (await fsPromises.open(target, options.flag ?? 'w')).close();
        throw new Error('EFBIG: file too large');
      },
    };

    await expect(assertConfigWritable(failingDeps)).rejects.toThrow(
      /Cannot write .*config\.json \(EFBIG: file too large\)/
    );
    expect(await fsPromises.readFile(file, 'utf-8')).toBe(existing);
    await fsPromises.rm(home, { recursive: true, force: true });
  });
});
