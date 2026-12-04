import { describe, expect, it } from 'vitest';
import { printableBaseUrl } from '../src/loopback.js';

describe('printableBaseUrl', () => {
  it.each([
    ['http://127.0.0.1:4318/0b5e7a3c-route', 'http://127.0.0.1:4318'],
    ['http://localhost:4318/0b5e7a3c-route/', 'http://localhost:4318'],
    ['http://127.0.0.1:4318/?route=0b5e7a3c', 'http://127.0.0.1:4318'],
    ['http://user:0b5e7a3c@127.0.0.1:4318', 'http://127.0.0.1:4318'],
  ])('prints the loopback route %s as its origin', (baseUrl, origin) => {
    expect(printableBaseUrl(baseUrl)).toBe(origin);
  });

  it.each([
    'http://127.0.0.1:4318',
    'http://localhost:8080/',
    'http://LOCALHOST:4318',
  ])('prints the loopback URL %s with no path as given', (baseUrl) => {
    expect(printableBaseUrl(baseUrl)).toBe(baseUrl);
  });

  it.each([
    'https://api-llm.prd.alva.ai',
    'https://api-llm.stg.alva.ai/gateway/path',
    'http://127.0.0.2:4318/route',
    'not a url',
  ])('prints the non-loopback URL %s as given', (baseUrl) => {
    expect(printableBaseUrl(baseUrl)).toBe(baseUrl);
  });
});
