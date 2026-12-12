import { afterEach, describe, expect, it } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import {
  AutomationRegistrationError,
  dispatch,
} from '../../src/cli/embeddedDispatch.js';
import { aCronjob, anAutomation } from '../automationV2.js';
import { fakeV2, problem } from '../fakeV2.js';
import { v2 } from '../v2Schema.js';

// `automation create` (embedded) end to end through the real SDK client and
// its retries: the producer is created, then registered; a registration that
// is not confirmed is reconciled against the caller's automations.

const PRODUCER = 'cronjob_0nw';
const OTHER_PRODUCER = 'cronjob_0xy';
const AUTOMATION = 'automation_0p5';

let fake: ReturnType<typeof fakeV2> | undefined;
afterEach(() => {
  fake?.restore();
  fake = undefined;
});

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

const CREATE_PULSE = [
  'automation',
  'create',
  '--name',
  'pulse',
  '--path',
  '~/scripts/pulse.js',
  '--cron',
  '0 * * * *',
  '--version',
  '1.0.0',
];

const PULSE_SUMMARY = v2('AutomationSummary', {
  id: AUTOMATION,
  name: 'pulse',
  flow: null,
  lastRunAt: null,
  schedule: { cron: '0 * * * *', timezone: 'UTC' },
  status: 'ACTIVE',
  totalRuns: 0,
  usedByCount: 0,
});

/** The registration commits, its answer is lost as a 504, and the SDK's
 * retry of the same key then runs again and meets the committed name. */
const COMMITTED_THEN_CONFLICT = [
  () => problem(504, 'UPSTREAM_TIMEOUT'),
  () => problem(409, 'ALREADY_EXISTS', { reason: 'FEED_NAME_ALREADY_EXISTS' }),
];

async function createFailure(): Promise<AutomationRegistrationError> {
  const error = await dispatch(client(), CREATE_PULSE).then(
    () => undefined,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(AutomationRegistrationError);
  return error as AutomationRegistrationError;
}

function routesOf(f: ReturnType<typeof fakeV2>): string[] {
  return f.calls.map((c) => `${c.method} ${c.path}`);
}

describe('embedded automation create registration', () => {
  it('accepts a registration whose answer was lost when its producer holds the name', async () => {
    fake = fakeV2({
      'POST /me/cronjobs': () => aCronjob({ id: PRODUCER }),
      'POST /me/automations': COMMITTED_THEN_CONFLICT,
      'GET /me/automations': () => ({
        items: [PULSE_SUMMARY],
        nextPageToken: null,
      }),
      [`GET /automations/${AUTOMATION}`]: () =>
        anAutomation({ id: AUTOMATION, name: 'pulse', cronjobId: PRODUCER }),
    });

    await expect(dispatch(client(), CREATE_PULSE)).resolves.toEqual({
      automation: {
        automationId: AUTOMATION,
        cronjobId: PRODUCER,
        major: 1,
        name: 'pulse',
        version: '1.0.0',
      },
      producer: aCronjob({ id: PRODUCER }),
    });
    expect(routesOf(fake)).toEqual([
      'POST /me/cronjobs',
      'POST /me/automations',
      'POST /me/automations',
      'GET /me/automations',
      `GET /automations/${AUTOMATION}`,
    ]);
    // The SDK retried with the same key; the list reads paused ones too.
    expect(fake.calls[2].headers['Idempotency-Key']).toBe(
      fake.calls[1].headers['Idempotency-Key']
    );
    expect(fake.calls[3].query.get('status')).toBeNull();
  });

  it('pauses the producer when another producer holds the name', async () => {
    fake = fakeV2({
      'POST /me/cronjobs': () => aCronjob({ id: PRODUCER }),
      'POST /me/automations': COMMITTED_THEN_CONFLICT,
      'GET /me/automations': () => ({
        items: [PULSE_SUMMARY],
        nextPageToken: null,
      }),
      [`GET /automations/${AUTOMATION}`]: () =>
        anAutomation({
          id: AUTOMATION,
          name: 'pulse',
          cronjobId: OTHER_PRODUCER,
        }),
      [`POST /cronjobs/${PRODUCER}/pause`]: () =>
        aCronjob({ id: PRODUCER, status: 'PAUSED' }),
    });

    const error = await createFailure();
    expect(error).toMatchObject({
      code: 'AUTOMATION_REGISTRATION_FAILED',
      recoveryId: PRODUCER,
      registration: 'rejected',
      producerPause: 'paused',
      details: {
        recoveryId: PRODUCER,
        producerId: PRODUCER,
        registration: 'rejected',
        producerPause: 'paused',
      },
    });
    expect(error.message).toMatch(
      new RegExp(
        `producer ${PRODUCER} was paused.*recovery ID ${PRODUCER}.*another producer holds the automation name 'pulse'`
      )
    );
    expect(error.message).not.toMatch(/automation resume/);
    expect(routesOf(fake).at(-1)).toBe(`POST /cronjobs/${PRODUCER}/pause`);
  });

  it('keeps the registration unknown and the pause unconfirmed when both answers are lost', async () => {
    const lost = () => {
      throw new TypeError('fetch failed');
    };
    fake = fakeV2({
      'POST /me/cronjobs': () => aCronjob({ id: PRODUCER }),
      'POST /me/automations': [() => problem(500, 'INTERNAL')],
      'GET /me/automations': () => ({ items: [], nextPageToken: null }),
      [`POST /cronjobs/${PRODUCER}/pause`]: [lost, lost, lost],
    });

    const error = await createFailure();
    expect(error).toMatchObject({
      recoveryId: PRODUCER,
      registration: 'unknown',
      producerPause: 'unconfirmed',
    });
    expect(error.message).toMatch(
      new RegExp(
        `pausing producer ${PRODUCER} was not confirmed.*may still be running.*recovery ID ${PRODUCER}.*cronjobId ${PRODUCER}`
      )
    );
    expect(error.message).not.toMatch(/still running/);
  });

  it('calls a refusal unrelated to any registration rejected', async () => {
    fake = fakeV2({
      'POST /me/cronjobs': () => aCronjob({ id: PRODUCER }),
      'POST /me/automations': () => problem(400, 'INVALID_ARGUMENT'),
      'GET /me/automations': () => ({ items: [], nextPageToken: null }),
      [`POST /cronjobs/${PRODUCER}/pause`]: () =>
        aCronjob({ id: PRODUCER, status: 'PAUSED' }),
    });

    const error = await createFailure();
    expect(error).toMatchObject({
      status: 400,
      recoveryId: PRODUCER,
      registration: 'rejected',
      producerPause: 'paused',
    });
  });
});
