import { describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { v2IntID } from '../../src/resources/thesisAutomationsV2.js';

const ID = '9451';
const V2_THESIS = 'thesis_0ab3c';
const BY_NUMBER = { id: V2_THESIS, number: 9451 };
const ATTACHMENT = {
  thesisId: V2_THESIS,
  kind: 'AUTOMATION',
  automationId: 'automation_003bby0g',
  cronjobId: 'cronjob_003ffp0g',
  name: 'NVDA price alert',
  status: 'PAUSED',
  pausedReason: 'TRADER_PAUSED',
  attachedAt: '2026-12-10T05:00:00Z',
};

function stubbed(...responses: unknown[]) {
  const client = new AlvaClient({ apiKey: 'key' }) as AlvaClient & {
    _request: ReturnType<typeof vi.fn>;
  };
  const request = vi.fn();
  for (const response of responses) request.mockResolvedValueOnce(response);
  client._request = request;
  return client;
}

describe('v2IntID', () => {
  it('encodes decimal ids as the gateway does', () => {
    // Printed by alva-gateway pkg/v2/nodeid.Encode.
    for (const [n, body] of [
      ['1', '0000g'],
      ['127', '001zg'],
      ['128', '002002'],
      ['14974', '003z78'],
      ['40918', '003bby0g'],
      ['48606', '003ffp0g'],
      ['9007199254740991', '003zzzzzzzzzzy3r'],
      ['9223372036854775807', '003zzzzzzzzzzzzvz'],
    ]) {
      expect(v2IntID('automation', n, 'x')).toBe(`automation_${body}`);
      expect(v2IntID('cronjob', n, 'x')).toBe(`cronjob_${body}`);
    }
  });

  it('passes a v2 id of its kind through and refuses anything else', () => {
    expect(v2IntID('cronjob', 'cronjob_003z78', 'x')).toBe('cronjob_003z78');
    for (const bad of [
      '0',
      '01',
      '1.5',
      '9223372036854775808',
      'automation_003z78',
      '',
    ])
      expect(() => v2IntID('cronjob', bad, 'cronjobId')).toThrow(
        expect.objectContaining({ code: 'INVALID_ARGUMENT' })
      );
  });
});

describe('Thesis automations', () => {
  it('lists by Thesis number and returns the v2 wire as is', async () => {
    const page = { items: [ATTACHMENT], nextPageToken: 'p2' };
    const client = stubbed(BY_NUMBER, page);
    await expect(
      client.theses.listAutomations(ID, { pageSize: 10, pageToken: 'p1' })
    ).resolves.toEqual(page);
    expect(client._request.mock.calls).toEqual([
      ['GET', `/api/v2/theses/by-number/${ID}`],
      [
        'GET',
        `/api/v2/theses/${V2_THESIS}/automations`,
        { query: { pageSize: 10, pageToken: 'p1' } },
      ],
    ]);
  });

  it('attaches by v2 Thesis id and decimal or v2 target id', async () => {
    const client = stubbed(ATTACHMENT, ATTACHMENT);
    await expect(
      client.theses.attachAutomation(V2_THESIS, { automationId: '40918' })
    ).resolves.toEqual(ATTACHMENT);
    await client.theses.attachAutomation(V2_THESIS, {
      cronjobId: 'cronjob_003ffp0g',
    });
    expect(client._request.mock.calls).toEqual([
      [
        'POST',
        `/api/v2/theses/${V2_THESIS}/automations`,
        { body: { automationId: 'automation_003bby0g', cronjobId: null } },
      ],
      [
        'POST',
        `/api/v2/theses/${V2_THESIS}/automations`,
        { body: { automationId: null, cronjobId: 'cronjob_003ffp0g' } },
      ],
    ]);
  });

  it('detaches through the automation or cronjob route', async () => {
    const client = stubbed(null, null);
    await client.theses.detachAutomation(V2_THESIS, { automationId: '40918' });
    await client.theses.detachAutomation(V2_THESIS, { cronjobId: '48606' });
    expect(client._request.mock.calls).toEqual([
      ['DELETE', `/api/v2/theses/${V2_THESIS}/automations/automation_003bby0g`],
      ['DELETE', `/api/v2/theses/${V2_THESIS}/cronjobs/cronjob_003ffp0g`],
    ]);
  });

  it('refuses a bad target or Thesis id before any request', async () => {
    const client = stubbed();
    for (const target of [
      {},
      { automationId: '1', cronjobId: '2' },
      { cronjobId: 'abc' },
    ])
      await expect(
        client.theses.attachAutomation(V2_THESIS, target as never)
      ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      client.theses.attachAutomation('thesis_x', { cronjobId: '1' })
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(client._request).not.toHaveBeenCalled();
  });
});
