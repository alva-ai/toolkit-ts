#!/usr/bin/env node
// Audit src/resources/skillEndpoints.ts against the live Arrays doc registry.
//
// For every (skill, file) row in the hardcoded SKILL_ENDPOINT_METADATA table:
//   - confirm the doc registry recognizes the file
//     (GET /api/v1/skills/<skill>?endpoint=<file>)
//
// For every skill referenced in the table:
//   - fetch its summary (GET /api/v1/skills/<skill>)
//   - parse the endpoints markdown table from .content
//   - flag any file declared on the backend but absent locally
//
// With --apply, rewrites src/resources/skillEndpoints.ts to remove stale rows,
// fix method/path drift, and append missing endpoint inventory rows.
//
// Doc API is public — no credentials required.
//
// Exit codes:
//   0  — registry is in sync
//   1  — drift detected; report printed to stdout (and file patched if --apply)
//   2  — internal error (network, parse)

import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, '..', 'src', 'resources', 'skillEndpoints.ts');
const BASE = process.env.ARRAYS_ENDPOINT ?? 'https://data-tools.prd.arrays.org';
const REPORT_PATH =
  process.env.AUDIT_REPORT_PATH ?? '/tmp/skill-registry-audit.md';
const APPLY = process.argv.includes('--apply');
// Skills documenting a non-Arrays API (rows like `polymarket:/book`): no
// Arrays route to check. Named here, not inferred from the row under audit.
const EXTERNAL_SKILLS = new Set(['arrays-data-api-polymarket']);
// Rows that alias several concrete routes (`.../basic-info/{sub}`); the
// document lists the concrete ones, so a strict compare would always misfire.
const ALIAS_ROWS = new Set([
  'arrays-data-api-stock-screener/basic-info-screener',
]);

function parseLocalEntries(text) {
  // Tolerates optional leading comments and consumes nested single-quoted
  // string literals atomically so a `}` inside a templated `path:` value does
  // not terminate the block early.
  const re =
    /\{\s*(?:\/\/[^\n]*\n\s*)*skill:\s*'([^']+)',\s*file:\s*'([^']+)',\s*method:\s*'([^']+)',\s*path:\s*'([^']+)',(?:'[^']*'|[^}])*\}/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    out.push({ skill: m[1], file: m[2], method: m[3], path: m[4] });
  }
  return out;
}

async function getJson(url) {
  const r = await fetch(url);
  const body = await r.text();
  let j;
  try {
    j = JSON.parse(body);
  } catch {
    return { status: r.status, json: null, raw: body };
  }
  return { status: r.status, json: j, raw: body };
}

async function endpointExists(skill, file) {
  const url = `${BASE}/api/v1/skills/${encodeURIComponent(skill)}?endpoint=${encodeURIComponent(file)}`;
  const { status, json } = await getJson(url);
  if (
    status === 200 &&
    json &&
    json.success !== false &&
    Array.isArray(json.data) &&
    json.data.length > 0
  )
    return 'OK';
  if (json && json.error && json.error.code === 'NOT_FOUND') return 'NOT_FOUND';
  return `ERR_${status}`;
}

async function summaryContent(skill) {
  const url = `${BASE}/api/v1/skills/${encodeURIComponent(skill)}`;
  const { json } = await getJson(url);
  const doc = Array.isArray(json?.data) ? json.data[0] : null;
  return doc?.content ?? '';
}

async function endpointDocContent(skill, file) {
  const url = `${BASE}/api/v1/skills/${encodeURIComponent(skill)}?endpoint=${encodeURIComponent(file)}`;
  const { status, json } = await getJson(url);
  const doc = Array.isArray(json?.data) ? json.data[0] : null;
  // null = the document could not be read (distinct from a readable document
  // that declares no route, which is '').
  if (status !== 200 || json?.success === false || !doc) return null;
  return typeof doc.content === 'string' ? doc.content : '';
}

async function listAllSkills() {
  const url = `${BASE}/api/v1/skills`;
  const { status, json } = await getJson(url);
  // null = the list could not be read; never treat that as "no skills".
  if (status !== 200 || !Array.isArray(json?.data)) return null;
  return json.data.map((s) => s.name).filter(Boolean);
}

// Files a summary publishes: its endpoint-table rows, plus the documents an
// `## Endpoint` section names (`references/<file>.md`) — the passthrough has
// no table, so a renamed contract would otherwise never be re-added.
function extractBackendFiles(content) {
  const files = new Set(endpointTableRows(content).map((r) => r.file));
  for (const m of content.matchAll(
    /^##\s+Endpoints?\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/gm
  )) {
    for (const ref of m[1].matchAll(/references\/([a-z0-9][a-z0-9-]*)\.md/g)) {
      files.add(ref[1]);
    }
  }
  return files;
}

// Extract the canonical `METHOD /api/v1/...` for a file from its endpoint
// doc. Endpoint docs are inconsistent: some open with the absolute path
// (`GET /api/v1/social-feeds/x/by-handle`), others with a relative path
// (`GET crypto/detail`). Tries both shapes, then falls back to whatever
// the caller resolved from the skill's summary table.
const KNOWN_PREFIXES =
  /^(crypto|stocks|polymarket|x|news|social-feeds|macro)\b/;

function extractMethodAndPath(endpointContent, fallbackPath) {
  // Absolute form.
  let m = endpointContent.match(/\b(GET|POST)\s+(\/api\/v1\/[^\s`?\n]+)/);
  if (m) return { method: m[1], path: m[2] };
  // Relative form anchored on a known top-level segment.
  m = endpointContent.match(/\b(GET|POST)\s+([a-z][a-z0-9_\-/{}.]*)/);
  if (m && KNOWN_PREFIXES.test(m[2]))
    return { method: m[1], path: `/api/v1/${m[2]}` };
  if (fallbackPath) return { method: 'GET', path: fallbackPath };
  return null;
}

// Rows of a summary's endpoint tables (header `| Method | Path | File |`):
// [{ method, path, file }] with the path as written. Tables with any other
// header, and prose, are ignored.
export function endpointTableRows(summary) {
  const rows = [];
  let inTable = false;
  for (const line of summary.split('\n')) {
    if (/^\|\s*Method\s*\|\s*Path\s*\|\s*File\s*\|/i.test(line)) {
      inTable = true;
      continue;
    }
    if (!line.startsWith('|')) {
      inTable = false;
      continue;
    }
    if (!inTable) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim().replace(/^`|`$/g, ''));
    if (cells.length >= 3 && /^(GET|POST)$/i.test(cells[0]) && cells[2]) {
      rows.push({
        method: cells[0].toUpperCase(),
        path: cells[1],
        file: cells[2],
      });
    }
  }
  return rows;
}

// Bodies of the `## Endpoint`/`## Endpoints` sections that name `file` as a
// reference document (`references/<file>.md`). A section's route belongs
// only to the documents it names, never to every document of the skill.
export function endpointSectionsFor(summary, file) {
  const ref = `references/${file}.md`;
  return [
    ...summary.matchAll(
      /^##\s+Endpoints?\s*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/gm
    ),
  ]
    .map((m) => m[1])
    .filter((body) => body.includes(ref));
}

// Routes a skill summary declares for one endpoint document, used when the
// document itself declares none. Endpoint-table rows naming the file win
// (resolved against the summary's single `**Prefix**`); otherwise the
// absolute routes under the `## Endpoint`/`## Endpoints` sections that name
// the file (`references/<file>.md`). Returns
// distinct { method, path } pairs; callers treat anything but exactly one as
// unverifiable.
export function summaryRoutesForFile(summary, file) {
  const routes = [];
  const add = (method, path) => {
    if (!routes.some((r) => r.method === method && r.path === path)) {
      routes.push({ method, path });
    }
  };
  const rows = endpointTableRows(summary).filter((r) => r.file === file);
  if (rows.length > 0) {
    const prefixes = [
      ...new Set(
        [...summary.matchAll(/\*\*Prefix\*\*:\s*`(\/api\/v1\/[^`]*)`/g)].map(
          (m) => m[1]
        )
      ),
    ];
    for (const r of rows) {
      if (r.path.startsWith('/api/v1/')) add(r.method, r.path);
      else if (prefixes.length === 1) {
        add(
          r.method,
          `${prefixes[0].replace(/\/+$/, '')}/${r.path.replace(/^\/+/, '')}`
        );
      } else return [];
    }
    return routes;
  }
  for (const section of endpointSectionsFor(summary, file)) {
    for (const m of section.matchAll(
      /\b(GET|POST)\s+(\/api\/v1\/[^\s`?\n]+)/g
    )) {
      add(m[1], m[2]);
    }
  }
  return routes;
}

// Whether a skill summary still publishes a local row's document: its
// endpoint table lists the file, or an Endpoint section names it. Whether the
// route still matches is left to the method/path check.
export function isStillDeclared(summary, entry) {
  if (!summary) return true; // summary unreadable: never delete on a guess
  return (
    endpointTableRows(summary).some((r) => r.file === entry.file) ||
    endpointSectionsFor(summary, entry.file).length > 0
  );
}

function buildBlock(entry) {
  return [
    '  {',
    `    skill: '${entry.skill}',`,
    `    file: '${entry.file}',`,
    `    method: '${entry.method}',`,
    `    path: '${entry.path}',`,
    '  },',
  ].join('\n');
}

function removeStaleBlocks(text, stale) {
  let out = text;
  for (const e of stale) {
    const re = new RegExp(
      `\\s*\\{\\s*(?:\\/\\/[^\\n]*\\n\\s*)*skill:\\s*'${e.skill}',\\s*file:\\s*'${e.file}',\\s*method:\\s*'[^']+',\\s*path:\\s*'[^']+',?\\s*\\},?`,
      'g'
    );
    out = out.replace(re, '');
  }
  return out;
}

function applyMethodPathFixes(text, mismatched) {
  let out = text;
  for (const m of mismatched) {
    // Match only the `method: '...',\s*path: '...'` slice of the row.
    const re = new RegExp(
      `(\\{\\s*(?:\\/\\/[^\\n]*\\n\\s*)*skill:\\s*'${m.skill}',\\s*file:\\s*'${m.file}',\\s*method:\\s*)'[^']*'(,\\s*path:\\s*)'[^']*'`,
      'g'
    );
    out = out.replace(re, `$1'${m.backend.method}'$2'${m.backend.path}'`);
  }
  return out;
}

function appendNewBlocks(text, newEntries) {
  if (newEntries.length === 0) return text;
  // Insert before the closing "];" of SKILL_ENDPOINT_METADATA.
  const marker =
    /(const SKILL_ENDPOINT_METADATA: SkillEndpointMetadata\[\] = \[[\s\S]*?)(\n\];)/;
  const block = newEntries.map(buildBlock).join('\n');
  return text.replace(marker, `$1\n${block}$2`);
}

async function main() {
  const text = readFileSync(SRC, 'utf8');
  const entries = parseLocalEntries(text);
  if (entries.length === 0) {
    console.error(
      'FATAL: parsed 0 entries from skillEndpoints.ts — regex broken or file moved'
    );
    process.exit(2);
  }
  console.error(`parsed ${entries.length} local entries`);

  const stale = [];
  const mismatched = []; // { ...entry, backend: { method, path } }
  const errs = [];
  const summaryCache = new Map();
  const listedSkills = await listAllSkills();
  for (const e of entries) {
    const status = await endpointExists(e.skill, e.file);
    if (status === 'NOT_FOUND') {
      if (!summaryCache.has(e.skill)) {
        summaryCache.set(e.skill, await summaryContent(e.skill));
      }
      // Delete only what the summary no longer declares: a file its endpoint
      // table still lists, or a row matching its declared route (the
      // passthrough, which has no table and would never be re-added), is
      // reported instead.
      // A skill the (successfully read) skill list no longer has is gone
      // with all its rows.
      const skillGone =
        listedSkills !== null && !listedSkills.includes(e.skill);
      if (!skillGone && isStillDeclared(summaryCache.get(e.skill) ?? '', e)) {
        errs.push({ ...e, status: 'NOT_FOUND_UNCONFIRMED' });
      } else {
        stale.push(e);
      }
      continue;
    }
    if (status !== 'OK') {
      errs.push({ ...e, status });
      continue;
    }
    // Verify method/path against the endpoint doc — without this an
    // existing row can drift to a bogus path silently while still
    // "existing" on the backend.
    //
    // Skip the alias rows (see ALIAS_ROWS).
    if (ALIAS_ROWS.has(`${e.skill}/${e.file}`)) continue;
    const doc = await endpointDocContent(e.skill, e.file);
    if (doc === null) {
      errs.push({ ...e, status: 'DOC_UNAVAILABLE' });
      continue;
    }
    // Collect every method/path declared in the doc — both absolute
    // (`GET /api/v1/...`) and relative (`GET crypto/detail`) forms.
    const backendPairs = [
      ...doc.matchAll(/\b(GET|POST)\s+(\/api\/v1\/[^\s`?\n]+)/g),
    ].map((m) => ({ method: m[1], path: m[2] }));
    for (const rel of doc.matchAll(/\b(GET|POST)\s+([a-z][a-z0-9_\-/{}.]*)/g)) {
      if (KNOWN_PREFIXES.test(rel[2])) {
        backendPairs.push({ method: rel[1], path: `/api/v1/${rel[2]}` });
      }
    }
    // Some skills declare their route only in the summary (the analytics
    // passthrough's documents are contracts and catalogs with no
    // `GET /api/v1/...` line). Check those rows against the summary's route
    // for this file; when it cannot be pinned to exactly one route, report
    // the row as unverifiable instead of passing or rewriting it.
    // Rows outside the Arrays gateway (`polymarket:/book`) have no Arrays
    // route to check.
    if (backendPairs.length === 0 && EXTERNAL_SKILLS.has(e.skill)) continue;
    if (backendPairs.length === 0) {
      if (!summaryCache.has(e.skill)) {
        summaryCache.set(e.skill, await summaryContent(e.skill));
      }
      const routes = summaryRoutesForFile(
        summaryCache.get(e.skill) ?? '',
        e.file
      );
      if (routes.length !== 1) {
        errs.push({
          ...e,
          status: routes.length === 0 ? 'NO_ROUTE' : 'AMBIGUOUS_ROUTE',
        });
        continue;
      }
      backendPairs.push(routes[0]);
    }
    if (backendPairs.length === 0) continue;
    const match = backendPairs.find(
      (p) => p.method === e.method && p.path === e.path
    );
    if (!match) {
      mismatched.push({ ...e, backend: backendPairs[0] });
    }
  }

  // Enumerate the backend universe, not just skills that already appear
  // locally — a skill with zero local rows would otherwise be invisible.
  const backendSkills = listedSkills ?? [];
  if (listedSkills === null) {
    errs.push({
      skill: '(skill list)',
      file: null,
      status: 'LIST_UNAVAILABLE',
    });
  }
  const skills = [
    ...new Set([...backendSkills, ...entries.map((e) => e.skill)]),
  ];
  const missing = []; // { skill, file }
  const summaryBySkill = new Map();
  for (const skill of skills) {
    const content = await summaryContent(skill);
    summaryBySkill.set(skill, content);
    if (!content) {
      errs.push({ skill, file: null, status: 'NO_CONTENT' });
      continue;
    }
    const backendFiles = extractBackendFiles(content);
    const localFiles = new Set(
      entries.filter((e) => e.skill === skill).map((e) => e.file)
    );
    for (const f of backendFiles) {
      if (!localFiles.has(f)) missing.push({ skill, file: f });
    }
  }

  // Resolve canonical method/path for each missing file so --apply can write
  // a structurally valid entry. (Always done so the report can show paths.)
  const resolvedMissing = [];
  for (const m of missing) {
    const doc = await endpointDocContent(m.skill, m.file);
    // A file the summary lists but whose document cannot be read yet is
    // reported, never appended (it would be removed again as stale).
    if (doc === null) {
      errs.push({ ...m, status: 'DOC_UNAVAILABLE' });
      continue;
    }
    let mp = extractMethodAndPath(doc, null);
    if (!mp) {
      const routes = summaryRoutesForFile(
        summaryBySkill.get(m.skill) ?? '',
        m.file
      );
      if (routes.length !== 1) {
        errs.push({
          ...m,
          status: routes.length === 0 ? 'NO_PATH' : 'AMBIGUOUS_ROUTE',
        });
        continue;
      }
      mp = routes[0];
    }
    resolvedMissing.push({ ...m, method: mp.method, path: mp.path });
  }

  const ok =
    stale.length === 0 &&
    mismatched.length === 0 &&
    resolvedMissing.length === 0 &&
    errs.length === 0;
  const lines = [];
  lines.push(`# Skill registry audit — ${new Date().toISOString()}`);
  lines.push('');
  lines.push(`- backend: \`${BASE}\``);
  lines.push(
    `- local entries audited: **${entries.length}** across **${skills.length}** skills`
  );
  lines.push(`- result: **${ok ? 'in sync' : 'DRIFT'}**`);
  if (APPLY) lines.push(`- mode: \`--apply\``);
  lines.push('');
  if (stale.length > 0) {
    lines.push(
      `## Stale (${stale.length}) — local row, backend returns NOT_FOUND`
    );
    lines.push('');
    lines.push('| skill | file | path |');
    lines.push('|---|---|---|');
    for (const e of stale)
      lines.push(`| \`${e.skill}\` | \`${e.file}\` | \`${e.path}\` |`);
    lines.push('');
  }
  if (mismatched.length > 0) {
    lines.push(
      `## Mismatched (${mismatched.length}) — local method/path differs from backend`
    );
    lines.push('');
    lines.push('| skill | file | local | backend |');
    lines.push('|---|---|---|---|');
    for (const e of mismatched)
      lines.push(
        `| \`${e.skill}\` | \`${e.file}\` | ${e.method} \`${e.path}\` | ${e.backend.method} \`${e.backend.path}\` |`
      );
    lines.push('');
  }
  if (resolvedMissing.length > 0) {
    lines.push(
      `## Missing (${resolvedMissing.length}) — backend declares, no local row`
    );
    lines.push('');
    lines.push('| skill | file | method | path |');
    lines.push('|---|---|---|---|');
    for (const e of resolvedMissing)
      lines.push(
        `| \`${e.skill}\` | \`${e.file}\` | ${e.method} | \`${e.path}\` |`
      );
    lines.push('');
  }
  if (errs.length > 0) {
    lines.push(`## Errors (${errs.length}) — unexpected status`);
    lines.push('');
    lines.push('| skill | file | status |');
    lines.push('|---|---|---|');
    for (const e of errs)
      lines.push(`| \`${e.skill}\` | \`${e.file ?? '-'}\` | ${e.status} |`);
    lines.push('');
  }
  if (ok) {
    lines.push(
      'No drift. Every local row resolves on the backend; every backend-declared file has a local row.'
    );
    lines.push('');
  } else if (APPLY) {
    lines.push('## Auto-patch');
    lines.push('');
    lines.push(
      'Rewrote `src/resources/skillEndpoints.ts`: removed stale rows, fixed method/path drift, and appended missing endpoint inventory rows.'
    );
    lines.push('');
  } else {
    lines.push('## How to fix');
    lines.push('');
    lines.push(
      'Re-run with `--apply` to rewrite `src/resources/skillEndpoints.ts` in place, then review the endpoint inventory diff and commit.'
    );
    lines.push('');
  }
  const report = lines.join('\n');
  writeFileSync(REPORT_PATH, report);
  console.log(report);

  if (!ok && APPLY) {
    let patched = removeStaleBlocks(text, stale);
    patched = applyMethodPathFixes(patched, mismatched);
    patched = appendNewBlocks(patched, resolvedMissing);
    writeFileSync(SRC, patched);
    console.error(
      `applied: removed ${stale.length} stale, rewrote ${mismatched.length} mismatched, appended ${resolvedMissing.length} missing`
    );
  }
  if (!ok) process.exit(1);
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  main().catch((e) => {
    console.error('FATAL:', e?.stack ?? e);
    process.exit(2);
  });
}
