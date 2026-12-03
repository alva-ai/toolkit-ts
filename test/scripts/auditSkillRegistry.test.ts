import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script without type declarations
import {
  endpointTableRows,
  isStillDeclared,
  summaryRoutesForFile,
} from '../../scripts/audit-skill-registry.mjs';

const passthrough = (endpoint: string, notes = '') => `# Passthrough
${notes}
## Base URL and auth

Call GET /api/v1/crypto/metrics for normalized data instead.

## Endpoint

\`${endpoint}\`

Contract: \`references/passthrough-contract.md\`.

| Param | Required |
|---|---|

## Discovery

Before the move this was GET /api/v1/crypto/analytics/legacy.
`;

describe('summaryRoutesForFile', () => {
  it('reads the route under the Endpoint heading only', () => {
    expect(
      summaryRoutesForFile(
        passthrough('GET /api/v1/crypto/analytics/query'),
        'passthrough-contract'
      )
    ).toEqual([{ method: 'GET', path: '/api/v1/crypto/analytics/query' }]);
  });

  it('does not take a route mentioned outside the Endpoint section', () => {
    const summary = passthrough(
      'GET /api/v1/crypto/analytics/v2/query',
      'Old clients called GET /api/v1/crypto/analytics/query.'
    );
    expect(summaryRoutesForFile(summary, 'passthrough-contract')).toEqual([
      { method: 'GET', path: '/api/v1/crypto/analytics/v2/query' },
    ]);
  });

  it('returns every route when the Endpoint section names several', () => {
    const summary = passthrough(
      'GET /api/v1/crypto/analytics/query` and `POST /api/v1/crypto/analytics/batch'
    );
    expect(summaryRoutesForFile(summary, 'passthrough-contract')).toHaveLength(
      2
    );
  });

  it('prefers the endpoints-table row naming the file, under the prefix', () => {
    const summary = `# News
- **Prefix**: \`/api/v1/stocks/\`

| Method | Path | File | Description |
|---|---|---|---|
| GET | \`market-news\` | \`market-news\` | a |
| GET | \`news/source-links\` | \`news-source-links\` | b |
`;
    expect(summaryRoutesForFile(summary, 'news-source-links')).toEqual([
      { method: 'GET', path: '/api/v1/stocks/news/source-links' },
    ]);
  });

  it('returns no route when nothing can be pinned', () => {
    expect(summaryRoutesForFile('# Skill\n\nNo routes.', 'x')).toEqual([]);
    const table = `
| Method | Path | File | Description |
|---|---|---|---|
| GET | \`thing\` | \`thing\` | d |
`;
    const onePrefix = `- **Prefix**: \`/api/v1/a/\`\n${table}`;
    expect(summaryRoutesForFile(onePrefix, 'thing')).toEqual([
      { method: 'GET', path: '/api/v1/a/thing' },
    ]);
    const twoPrefixes = `- **Prefix**: \`/api/v1/a/\`\n- **Prefix**: \`/api/v1/b/\`\n${table}`;
    expect(summaryRoutesForFile(twoPrefixes, 'thing')).toEqual([]);
  });
});

describe('summaryRoutesForFile ignores tables outside the endpoint list', () => {
  it('does not take a same-named row from another table', () => {
    const summary = `# Passthrough

## Endpoint

\`GET /api/v1/crypto/analytics/query\` — \`references/passthrough-contract.md\`

## Migration history

| Method | Was | File |
|---|---|---|
| GET | \`/api/v1/crypto/analytics/legacy\` | \`passthrough-contract\` |
`;
    expect(summaryRoutesForFile(summary, 'passthrough-contract')).toEqual([
      { method: 'GET', path: '/api/v1/crypto/analytics/query' },
    ]);
  });

  it('keeps the method a table row declares', () => {
    const summary = `- **Prefix**: \`/api/v1/\`

| Method | Path | File | Description |
|---|---|---|---|
| POST | \`crypto/new\` | \`new-file\` | d |
`;
    expect(summaryRoutesForFile(summary, 'new-file')).toEqual([
      { method: 'POST', path: '/api/v1/crypto/new' },
    ]);
  });
});

describe('endpoint tables', () => {
  const summary = `# Passthrough

## Endpoint

\`GET /api/v1/crypto/analytics/query\` — \`references/passthrough-contract.md\`

## Endpoints

\`GET /api/v1/crypto/analytics/other\` — \`references/passthrough-contract.md\`

## Migration history

| Method | Was | File |
|---|---|---|
| GET | \`/api/v1/crypto/analytics/query\` | \`discovery-and-endpoints\` |
`;

  it('lists no file from a table with another header', () => {
    expect(endpointTableRows(summary)).toEqual([]);
  });

  it('reports every Endpoint section, not only the first', () => {
    expect(summaryRoutesForFile(summary, 'passthrough-contract')).toHaveLength(
      2
    );
  });
});

describe('isStillDeclared', () => {
  const news = `- **Prefix**: \`/api/v1/stocks/\`

| Method | Path | File | Description |
|---|---|---|---|
| GET | \`tv-news\` | \`tv-news\` | d |
`;
  const row = (file: string, path: string) => ({
    skill: 's',
    file,
    method: 'GET',
    path,
  });

  it('keeps a file the endpoint table still lists', () => {
    expect(
      isStillDeclared(news, row('tv-news', '/api/v1/stocks/tv-news'))
    ).toBe(true);
  });

  it('keeps the passthrough row its Endpoint section declares', () => {
    const summary = `## Endpoint

\`GET /api/v1/crypto/analytics/query\`

Contract: \`references/passthrough-contract.md\`.
`;
    expect(
      isStillDeclared(
        summary,
        row('passthrough-contract', '/api/v1/crypto/analytics/query')
      )
    ).toBe(true);
  });

  it('lets a withdrawn file go', () => {
    expect(
      isStillDeclared(news, row('company-kpi', '/api/v1/stocks/company/kpi'))
    ).toBe(false);
  });

  it('never deletes when the summary could not be read', () => {
    expect(isStillDeclared('', row('x', '/api/v1/x'))).toBe(true);
  });
});

describe('Endpoint section routes belong to the documents they name', () => {
  const summary = `## Endpoint

\`GET /api/v1/crypto/analytics/query\`

Contract: \`references/passthrough-contract.md\`.
`;

  it('gives no route to a document the section does not name', () => {
    expect(
      summaryRoutesForFile(summary, 'normalized-endpoint-mapping')
    ).toEqual([]);
  });

  it('keeps a named document even when its local route is outdated', () => {
    expect(
      isStillDeclared(summary, {
        skill: 's',
        file: 'passthrough-contract',
        method: 'GET',
        path: '/api/v1/crypto/analytics/old',
      })
    ).toBe(true);
  });
});
