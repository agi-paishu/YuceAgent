export interface TolerantJsonParseResult {
  value: unknown;
  warnings: string[];
  recovered: boolean;
  source: string;
}

const JSON_ARRAY_KEYS = [
  'shot_list',
  'shots',
  'storyboard_shots',
  'timeline',
  'segments',
  'timeline_segments',
  'breakdown',
  'scene_breakdown',
];

const stripInvalidJsonControlChars = (text: string) => Array.from(text)
  .filter((char) => {
    const code = char.charCodeAt(0);
    return code > 0x1F || code === 0x09 || code === 0x0A || code === 0x0D;
  })
  .join('');

const stripFences = (text: string) => text
  .replace(/^\uFEFF/, '')
  .replace(/```(?:json)?/gi, '')
  .replace(/```/g, '')
  .trim();

const normalizeJsonLike = (text: string) => stripInvalidJsonControlChars(text)
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/,\s*([}\]])/g, '$1')
  .replace(/([{,]\s*)([A-Za-z_][\w$-]*)(\s*:)/g, '$1"$2"$3')
  .replace(/:\s*(undefined|NaN|Infinity|-Infinity)(\s*[,}\]])/g, ': null$2');

const parseCandidate = (candidate: string) => {
  try {
    return JSON.parse(candidate);
  } catch {
    return JSON.parse(normalizeJsonLike(candidate));
  }
};

const extractBalancedBlocks = (text: string) => {
  const blocks: { text: string; start: number; end: number }[] = [];
  let start = -1;
  let stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{' || char === '[') {
      if (stack.length === 0) start = index;
      stack.push(char === '{' ? '}' : ']');
      continue;
    }

    if ((char === '}' || char === ']') && stack.length > 0) {
      const expected = stack[stack.length - 1];
      if (char !== expected) {
        stack = [];
        start = -1;
        continue;
      }
      stack.pop();
      if (stack.length === 0 && start >= 0) {
        blocks.push({ text: text.slice(start, index + 1), start, end: index + 1 });
        start = -1;
      }
    }
  }

  return blocks.sort((a, b) => b.text.length - a.text.length);
};

const completePossiblyTruncatedJson = (text: string) => {
  const firstObject = text.indexOf('{');
  const firstArray = text.indexOf('[');
  const starts = [firstObject, firstArray].filter(index => index >= 0);
  if (!starts.length) return '';

  const start = Math.min(...starts);
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let result = text.slice(start).trim();

  for (let index = 0; index < result.length; index += 1) {
    const char = result[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{' || char === '[') stack.push(char === '{' ? '}' : ']');
    if ((char === '}' || char === ']') && stack[stack.length - 1] === char) stack.pop();
  }

  if (inString) result += '"';
  result = result.replace(/,\s*$/, '');
  while (stack.length) result += stack.pop();
  return result;
};

const extractArrayItems = (text: string, key: string) => {
  const keyPattern = new RegExp(`["']?${key}["']?\\s*:`, 'i');
  const keyMatch = keyPattern.exec(text);
  if (!keyMatch) return [];

  const arrayStart = text.indexOf('[', keyMatch.index + keyMatch[0].length);
  if (arrayStart < 0) return [];

  const items: string[] = [];
  let objectStart = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = arrayStart + 1; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      if (depth === 0) objectStart = index;
      depth += 1;
      continue;
    }
    if (char === '}') {
      depth -= 1;
      if (depth === 0 && objectStart >= 0) {
        items.push(text.slice(objectStart, index + 1));
        objectStart = -1;
      }
      continue;
    }
    if (char === ']' && depth === 0) break;
  }

  return items;
};

const parsePartialArrayObject = (text: string, warnings: string[]) => {
  for (const key of JSON_ARRAY_KEYS) {
    const items = extractArrayItems(text, key);
    if (!items.length) continue;

    const parsedItems: unknown[] = [];
    items.forEach((item, index) => {
      try {
        parsedItems.push(parseCandidate(item));
      } catch (error) {
        warnings.push(`${key}[${index}] skipped: ${error instanceof Error ? error.message : String(error)}`);
      }
    });

    if (parsedItems.length) {
      warnings.push(`Recovered ${parsedItems.length}/${items.length} items from ${key}`);
      return {
        value: { [key]: parsedItems, recovered_from_partial_array: true },
        source: `partial-array:${key}`,
      };
    }
  }
  return null;
};

export const parseTolerantJsonObject = (rawText: string): TolerantJsonParseResult => {
  const warnings: string[] = [];
  const cleaned = stripFences(rawText);

  try {
    return { value: parseCandidate(cleaned), warnings, recovered: false, source: 'full-text' };
  } catch (error) {
    warnings.push(`full-text failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  const blocks = extractBalancedBlocks(cleaned);
  for (const block of blocks) {
    try {
      const parsed = parseCandidate(block.text);
      return {
        value: Array.isArray(parsed) ? { shot_list: parsed } : parsed,
        warnings,
        recovered: block.start > 0 || block.end < cleaned.length,
        source: Array.isArray(parsed) ? 'balanced-array' : 'balanced-object',
      };
    } catch (error) {
      warnings.push(`balanced block failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const partial = parsePartialArrayObject(cleaned, warnings);
  if (partial) {
    return { value: partial.value, warnings, recovered: true, source: partial.source };
  }

  const completed = completePossiblyTruncatedJson(cleaned);
  if (completed) {
    try {
      const parsed = parseCandidate(completed);
      warnings.push('Completed truncated JSON with closing brackets');
      return {
        value: Array.isArray(parsed) ? { shot_list: parsed } : parsed,
        warnings,
        recovered: true,
        source: Array.isArray(parsed) ? 'completed-array' : 'completed-object',
      };
    } catch (error) {
      warnings.push(`completed JSON failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new Error(`模型返回 JSON 无法解析：${warnings.slice(-3).join(' | ')}`);
};

export const parseTolerantJsonValue = (rawText: string) => parseTolerantJsonObject(rawText).value;
