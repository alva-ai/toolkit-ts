import type {
  DataSkillsDiscovery,
  SkillSummary,
  SkillDoc,
} from '../resources/dataSkills.js';

export function formatSkillsList(payload: { skills: SkillSummary[] }): string {
  const skills = payload.skills ?? [];
  if (skills.length === 0) return '(no skills)\n';
  const lines: string[] = [`${skills.length} skill(s):`, ''];
  for (const s of skills) {
    const tag = s.metadata ? ` [${s.metadata.endpoint_count} endpoints]` : '';
    lines.push(`• ${s.name}${tag}`);
    if (s.description) lines.push(`    ${s.description}`);
    lines.push('');
  }
  return lines.join('\n');
}

function formatEndpointMetadataTable(
  endpoints: NonNullable<SkillDoc['endpoint_metadata']>
): string {
  if (endpoints.length === 0) return '';
  const rows = endpoints.map((endpoint) => ({
    method: endpoint.method,
    path: endpoint.path,
    file: endpoint.file,
  }));
  const headers = ['METHOD', 'PATH', 'FILE'];
  const keys = ['method', 'path', 'file'] as const;
  const widths = headers.map((header, index) =>
    Math.max(
      header.length,
      ...rows.map((row) => String(row[keys[index]]).length)
    )
  );
  const pad = (value: string, width: number) =>
    value + ' '.repeat(Math.max(0, width - value.length));
  return [
    headers.map((header, index) => pad(header, widths[index])).join('  '),
    widths.map((width) => '-'.repeat(width)).join('  '),
    ...rows.map((row) =>
      keys.map((key, index) => pad(String(row[key]), widths[index])).join('  ')
    ),
  ].join('\n');
}

function isEndpointMetadata(
  metadata: SkillDoc['metadata']
): metadata is NonNullable<SkillDoc['endpoint_metadata']>[number] {
  return (
    !!metadata &&
    typeof metadata === 'object' &&
    'path' in metadata &&
    'method' in metadata
  );
}

export function formatSkillSummary(doc: SkillDoc): string {
  const sections: string[] = [];
  sections.push(`# ${doc.name}`);
  if (doc.description) sections.push(doc.description);
  if (doc.metadata && !isEndpointMetadata(doc.metadata)) {
    sections.push(`(${doc.metadata.endpoint_count} endpoints)`);
  }
  sections.push('---');
  sections.push((doc.content ?? '').trimEnd());
  if (doc.endpoint_metadata && doc.endpoint_metadata.length > 0) {
    sections.push('---');
    sections.push(formatEndpointMetadataTable(doc.endpoint_metadata));
  }
  return sections.join('\n\n') + '\n';
}

export function formatSkillEndpoint(doc: SkillDoc): string {
  const sections: string[] = [];
  sections.push(`# ${doc.name}`);
  if (doc.description) sections.push(doc.description);
  if (isEndpointMetadata(doc.metadata)) {
    sections.push(
      [
        'Endpoint metadata:',
        `  ${doc.metadata.method} ${doc.metadata.path}`,
        `  file: ${doc.metadata.file}`,
      ].join('\n')
    );
  }
  sections.push('---');
  sections.push((doc.content ?? '').trimEnd());
  return sections.join('\n\n') + '\n';
}

const DISCOVERY_NEXT_STEP: Record<
  Exclude<DataSkillsDiscovery['result'], 'MATCH'>,
  string
> = {
  NEEDS_CLARIFICATION:
    'Arrays needs a clearer query: name the instrument, the measure and the window, or ask the user if their request is ambiguous.',
  NO_MATCH:
    'Arrays found no endpoint. Confirm with `alva data-skills list` and the summary of each skill that could hold the data before saying it is missing.',
  UNSUPPORTED:
    'Arrays reports the need as unsupported. Confirm with `alva data-skills list` and the summary of each skill that could hold the data before saying it is missing.',
};

export function formatSkillsDiscovery(payload: DataSkillsDiscovery): string {
  if (payload.result !== 'MATCH') {
    return `${payload.result}\n\n${DISCOVERY_NEXT_STEP[payload.result]}\n`;
  }
  const sections: string[] = [
    `MATCH: ${payload.endpoints.map((e) => e.endpoint).join(', ')}`,
  ];
  for (const endpoint of payload.endpoints) {
    sections.push(`## Endpoint ${endpoint.endpoint}`, endpoint.content.trim());
  }
  for (const skill of payload.skills) {
    sections.push(`## Shared rules of ${skill.skill}`, skill.content.trim());
  }
  return sections.join('\n\n') + '\n';
}
