import { describe, expect, it } from 'vitest';
import { encodeIntId, groupSessionId } from '../../src/cli/groupSession.js';

describe('encodeIntId', () => {
  // alva-gateway pkg/v2/nodeid/testdata/examples.txt (the codec's source of truth).
  it.each([
    ['playbook', '123', 'playbook_001xg'],
    ['task', '2081756616024207360', 'task_0020e1h5qsq9zhw8w'],
    ['x_authorization', '7', 'x_authorization_0003g'],
  ])('encodes %s %s as the gateway does', (prefix, key, id) => {
    expect(encodeIntId(prefix, key)).toBe(id);
  });
});

describe('groupSessionId', () => {
  it('keeps a Session ID', () => {
    expect(groupSessionId('session_0020e1h5qsq9zhw8w')).toBe(
      'session_0020e1h5qsq9zhw8w'
    );
  });

  it('encodes the numeric origin session the sandbox holds', () => {
    expect(groupSessionId('123')).toBe('session_001xg');
    expect(groupSessionId('2081756616024207360')).toBe(
      'session_0020e1h5qsq9zhw8w'
    );
  });

  it.each([
    '',
    '0',
    '-1',
    '012',
    '1.5',
    '18446744073709551616',
    'task_001xg',
    'session_0',
  ])('refuses %j', (value) => {
    expect(groupSessionId(value)).toBeUndefined();
  });
});
