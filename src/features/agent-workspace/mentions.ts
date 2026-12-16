import type { AgentKmsSummary, AgentSkillSummary } from './types';

export type AgentMentionKind = 'skill' | 'kms';

export interface AgentMentionCandidate {
  id: string;
  kind: AgentMentionKind;
  source?: AgentSkillSummary['source'];
  name: string;
  label: string;
  description: string;
  searchText: string;
  active?: boolean;
  pages?: string[];
}

export interface AgentMentionSelection {
  id: string;
  kind: AgentMentionKind;
  source?: AgentSkillSummary['source'];
  name: string;
  label: string;
}

export interface AgentMentionQuery {
  start: number;
  end: number;
  query: string;
}

export interface AgentTurnResources {
  schema: 'chaojizhiti.turn-resources/v1';
  skills: string[];
  knowledgeBases: string[];
}

export const TURN_RESOURCE_MARKER = '\n\n<!-- chaojizhiti-turn-resources:v1 -->\n';

const compactText = (value: string, maxLength = 140) => {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
};

const skillDescription = (content: string) => {
  const frontmatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  const description = frontmatter?.[1].match(/^description\s*:\s*(.+)$/m)?.[1]
    ?.trim()
    .replace(/^['"]|['"]$/g, '');
  if (description) return compactText(description);

  const firstBodyLine = content
    .replace(/^---\s*\r?\n[\s\S]*?\r?\n---/, '')
    .split(/\r?\n/)
    .map(line => line.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  return compactText(firstBodyLine || 'SKILL.md');
};

export const buildMentionCandidates = (
  skills: AgentSkillSummary[],
  knowledgeBases: AgentKmsSummary[],
): AgentMentionCandidate[] => {
  const skillItems = skills
    .filter(skill => skill.enabled && skill.valid)
    .map(skill => {
      const description = skillDescription(skill.content);
      return {
        id: `skill:${skill.name}`,
        kind: 'skill' as const,
        source: skill.source,
        name: skill.name,
        label: skill.name,
        description,
        searchText: `${skill.name}\n${description}\n${skill.content}`.toLocaleLowerCase(),
      };
    });

  const kmsItems = knowledgeBases.map(base => {
    const pages = Array.isArray(base.pages) ? base.pages : [];
    const description = pages.length > 0
      ? `${pages.length} pages · ${pages.slice(0, 3).join(' · ')}`
      : '0 pages';
    return {
      id: `kms:${base.name}`,
      kind: 'kms' as const,
      name: base.name,
      label: base.name,
      description,
      searchText: `${base.name}\n${pages.join('\n')}`.toLocaleLowerCase(),
      active: base.active,
      pages,
    };
  });

  return [...skillItems, ...kmsItems];
};

export const filterMentionCandidates = (
  candidates: AgentMentionCandidate[],
  query: string,
) => {
  const terms = query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return candidates;
  return candidates.filter(candidate => terms.every(term => candidate.searchText.includes(term)));
};

export const detectMentionQuery = (value: string, cursor: number): AgentMentionQuery | null => {
  const safeCursor = Math.max(0, Math.min(cursor, value.length));
  const beforeCursor = value.slice(0, safeCursor);
  const match = beforeCursor.match(/(?:^|[\s([{，。；：、])@([^\s@()[\]{}，。；：、!?！？]*)$/u);
  if (!match) return null;
  const start = beforeCursor.lastIndexOf('@');
  if (start < 0) return null;
  return { start, end: safeCursor, query: match[1] || '' };
};

export const removeMentionQuery = (
  value: string,
  query: AgentMentionQuery,
) => {
  const start = Math.max(0, Math.min(query.start, value.length));
  const end = Math.max(start, Math.min(query.end, value.length));
  return {
    value: `${value.slice(0, start)}${value.slice(end)}`,
    cursor: start,
  };
};

export const candidateToSelection = (candidate: AgentMentionCandidate): AgentMentionSelection => ({
  id: candidate.id,
  kind: candidate.kind,
  source: candidate.source,
  name: candidate.name,
  label: candidate.label,
});

export const buildTurnResources = (
  selections: AgentMentionSelection[],
): AgentTurnResources | undefined => {
  if (selections.length === 0) return undefined;
  return {
    schema: 'chaojizhiti.turn-resources/v1',
    skills: selections.filter(item => item.kind === 'skill').map(item => item.name),
    knowledgeBases: selections.filter(item => item.kind === 'kms').map(item => item.name),
  };
};

export const stripTurnResourceContext = (value: string) => {
  const markerIndex = value.indexOf(TURN_RESOURCE_MARKER);
  return markerIndex >= 0 ? value.slice(0, markerIndex) : value;
};
