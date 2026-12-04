import { describe, expect, it } from 'vitest';
import {
  authorizeScope,
  expiryWarning,
  grantedPermissions,
  limitedKeyHint,
  missingPermissionHint,
  parseKeyRequest,
  scopeDeniedHint,
} from '../../src/cli/keyGrant.js';

describe('parseKeyRequest', () => {
  it('asks for a full-access key without --read-only or --permissions', () => {
    expect(parseKeyRequest({})).toBeUndefined();
  });

  it('turns --read-only into the read_only preset, 90 days by default', () => {
    expect(parseKeyRequest({ readOnly: true })).toEqual({
      tokens: ['preset:read_only'],
      expiresInDays: 90,
    });
  });

  it('passes --permissions through, deduplicated, with --expires-in', () => {
    expect(
      parseKeyRequest({
        permissions: 'market:read, content:write,market:read',
        expiresIn: '30d',
      })
    ).toEqual({ tokens: ['market:read', 'content:write'], expiresInDays: 30 });
    expect(
      parseKeyRequest({ permissions: 'files:read', expiresIn: '365' })
    ).toEqual({ tokens: ['files:read'], expiresInDays: 365 });
    expect(parseKeyRequest({ permissions: 'oauth2:read' })?.tokens).toEqual([
      'oauth2:read',
    ]);
  });

  it('refuses conflicting or malformed flags', () => {
    expect(() =>
      parseKeyRequest({ readOnly: true, permissions: 'market:read' })
    ).toThrow(/either --read-only or --permissions/);
    expect(() => parseKeyRequest({ expiresIn: '30' })).toThrow(
      /applies to a key limited/
    );
    expect(() => parseKeyRequest({ permissions: 'market' })).toThrow(
      /not a permission name/
    );
    // An empty list never becomes a full-access key.
    for (const permissions of ['', ' ', ',,']) {
      expect(() => parseKeyRequest({ permissions })).toThrow(
        /needs at least one permission/
      );
    }
    for (const expiresIn of ['0', '366', 'soon', '1.5']) {
      expect(() => parseKeyRequest({ readOnly: true, expiresIn })).toThrow(
        /from 1 to 365/
      );
    }
  });
});

describe('scope', () => {
  it('asks for cli, then the request tokens', () => {
    expect(authorizeScope(undefined)).toBe('cli');
    expect(
      authorizeScope({ tokens: ['preset:read_only'], expiresInDays: 90 })
    ).toBe('cli preset:read_only');
  });

  it('reads the granted permissions after cli; none means full access', () => {
    expect(grantedPermissions('cli content:write market:read')).toEqual([
      'content:write',
      'market:read',
    ]);
    expect(grantedPermissions('cli')).toBeUndefined();
    expect(grantedPermissions(undefined)).toBeUndefined();
  });
});

describe('hints', () => {
  it('suggests the union of granted and required permissions', () => {
    expect(
      missingPermissionHint('portfolio:read', ['market:read', 'content:write'])
    ).toBe(
      'This key lacks portfolio:read. Sign in again to add it: alva auth login --permissions content:write,market:read,portfolio:read'
    );
  });

  it('names a profile other than default, which login would not pick', () => {
    expect(
      missingPermissionHint('portfolio:read', ['market:read'], {
        profile: 'staging',
      })
    ).toContain(
      'alva auth login --profile staging --permissions market:read,portfolio:read'
    );
    expect(
      missingPermissionHint('portfolio:read', ['market:read'], {
        profile: 'default',
      })
    ).toContain('alva auth login --permissions');
    expect(scopeDeniedHint(['market:read'], { profile: 'staging' })).toContain(
      '`alva auth login --profile staging` without --permissions'
    );
  });

  it('names a non-production sign-in page and endpoint, which login would not pick', () => {
    const staging = {
      profile: 'staging',
      authUrl: 'https://stg.alva.xyz',
      baseUrl: 'https://api-llm.stg.alva.ai',
    };
    expect(
      missingPermissionHint('files:read', ['market:read'], staging)
    ).toContain(
      'alva auth login --profile staging --auth-url https://stg.alva.xyz --base-url https://api-llm.stg.alva.ai --permissions files:read,market:read'
    );
    const production = {
      profile: 'default',
      authUrl: 'https://alva.ai',
      baseUrl: 'https://api-llm.prd.alva.ai',
    };
    expect(
      missingPermissionHint('files:read', ['market:read'], production)
    ).toContain('Sign in again to add it: alva auth login --permissions');
  });

  it("names a loopback route's origin only, not its path", () => {
    const route = { baseUrl: 'http://127.0.0.1:4318/0b5e7a3c-route' };
    expect(missingPermissionHint('files:read', ['market:read'], route)).toBe(
      'This key lacks files:read. Sign in again to add it: alva auth login --base-url http://127.0.0.1:4318 --permissions files:read,market:read'
    );
  });

  it('quotes a profile name the shell would split', () => {
    expect(
      missingPermissionHint('files:read', ['market:read'], {
        profile: 'research team',
      })
    ).toContain("alva auth login --profile 'research team' --permissions");
    expect(
      missingPermissionHint('files:read', ['market:read'], {
        profile: "o'neil",
      })
    ).toContain(`alva auth login --profile 'o'\\''neil' --permissions`);
  });

  it('points at a full-access key for a permission a key never holds', () => {
    const hint = missingPermissionHint('automation:write', ['market:read']);
    expect(hint).toContain('needs a full-access key');
    expect(hint).not.toContain('--permissions automation:write');
  });

  it('says nothing for a full-access key', () => {
    expect(missingPermissionHint('portfolio:read', undefined)).toBeUndefined();
    expect(scopeDeniedHint(undefined)).toBeUndefined();
    expect(scopeDeniedHint(['market:read'])).toContain('full-access key');
  });
});

describe('expiryWarning', () => {
  const now = new Date('2026-12-01T00:00:00Z');

  it('warns within a week and after expiry, not before', () => {
    expect(expiryWarning('2026-12-20T00:00:00Z', now)).toBeUndefined();
    expect(expiryWarning('2026-12-07T00:00:00Z', now)).toContain(
      'expires on 2026-12-07'
    );
    expect(expiryWarning('2026-11-30T00:00:00Z', now)).toContain(
      'expired on 2026-11-30'
    );
    expect(expiryWarning(undefined, now)).toBeUndefined();
    // Renewing keeps a limited key limited, in its own profile.
    expect(
      expiryWarning('2026-12-07T00:00:00Z', now, ['market:read'], {
        profile: 'staging',
      })
    ).toContain(
      '`alva auth login --profile staging --permissions market:read` to renew it'
    );
    expect(expiryWarning('not a date', now)).toBeUndefined();
  });
});

describe('limitedKeyHint', () => {
  const granted = ['market:read'];

  it('reads requiredPermission, and a scope denial as a code or a reason', () => {
    expect(
      limitedKeyHint(
        { code: 'PERMISSION_DENIED', requiredPermission: 'portfolio:read' },
        granted,
        undefined
      )
    ).toContain('--permissions market:read,portfolio:read');
    for (const error of [
      { code: 'API_KEY_SCOPE_DENIED' },
      { code: 'PERMISSION_DENIED', reason: 'API_KEY_SCOPE_DENIED' },
    ]) {
      expect(limitedKeyHint(error, granted, undefined)).toContain(
        'full-access key'
      );
    }
    expect(
      limitedKeyHint({ code: 'NOT_FOUND' }, granted, undefined)
    ).toBeUndefined();
  });
});
