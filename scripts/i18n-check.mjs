#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(rootDir, 'scripts', 'i18n-hardcoded-baseline.json');
const args = new Set(process.argv.slice(2));
const shouldUpdateBaseline = args.has('--update-baseline') || args.has('--write-baseline');

const cjkPattern = /[\u3400-\u9fff]/;
const ignoreLineToken = 'i18n-check-ignore-line';
const sourceExtensions = new Set(['.ts', '.tsx']);
const uiScanRoots = [
  path.join(rootDir, 'src', 'App.tsx'),
  path.join(rootDir, 'src', 'components'),
];
const hardcodedTextExcludes = [
  /[\\/]src[\\/]components[\\/]video[\\/]prompts\.ts$/,
];
const visibleAttributeNames = new Set([
  'aria-label',
  'alt',
  'label',
  'placeholder',
  'title',
]);
const visiblePropertyNames = new Set([
  'ariaLabel',
  'caption',
  'desc',
  'description',
  'emptyText',
  'helperText',
  'hint',
  'label',
  'message',
  'name',
  'placeholder',
  'subtitle',
  'text',
  'title',
  'tooltip',
]);
const visibleCallNames = new Set([
  'alert',
  'confirm',
]);

const toRelativePath = filePath => path.relative(rootDir, filePath).replace(/\\/g, '/');

const readText = filePath => fs.readFileSync(filePath, 'utf8');

const collectFiles = targetPath => {
  if (!fs.existsSync(targetPath)) return [];
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return sourceExtensions.has(path.extname(targetPath)) ? [targetPath] : [];
  }

  const files = [];
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const childPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(childPath));
    } else if (sourceExtensions.has(path.extname(entry.name))) {
      files.push(childPath);
    }
  }
  return files;
};

const getSourceFile = filePath =>
  ts.createSourceFile(filePath, readText(filePath), ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const getLineNumber = (sourceFile, node) =>
  sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

const lineHasIgnoreToken = (sourceText, lineNumber) => {
  const lines = sourceText.split(/\r?\n/);
  const line = lines[lineNumber - 1] || '';
  const previousLine = lines[lineNumber - 2] || '';
  return line.includes(ignoreLineToken) || previousLine.includes(ignoreLineToken);
};

const normalizeText = text =>
  text.replace(/\s+/g, ' ').trim();

const expressionName = expression => {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return '';
};

const propertyNameText = name => {
  if (!name) return '';
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return '';
};

const isVisibleCallArgument = node => {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isCallExpression(parent)) {
    return visibleCallNames.has(expressionName(parent.expression));
  }
  if (ts.isNewExpression(parent)) {
    return expressionName(parent.expression) === 'Error';
  }
  return false;
};

const isVisiblePropertyValue = node => {
  const parent = node.parent;
  if (!parent || !ts.isPropertyAssignment(parent)) return false;
  if (parent.name === node) return false;
  return visiblePropertyNames.has(propertyNameText(parent.name));
};

const isVisibleStringContext = node => {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isJsxAttribute(parent)) {
    return visibleAttributeNames.has(propertyNameText(parent.name));
  }
  if (ts.isJsxExpression(parent)) return true;
  return isVisiblePropertyValue(node) || isVisibleCallArgument(node);
};

const templateText = node => {
  const parts = [node.head.text];
  for (const span of node.templateSpans) {
    parts.push('${...}', span.literal.text);
  }
  return parts.join('');
};

const collectHardcodedTexts = () => {
  const findings = new Map();
  const addFinding = (filePath, sourceFile, node, rawText) => {
    const text = normalizeText(rawText);
    if (!text || !cjkPattern.test(text)) return;
    const sourceText = sourceFile.getFullText();
    const line = getLineNumber(sourceFile, node);
    if (lineHasIgnoreToken(sourceText, line)) return;

    const relativePath = toRelativePath(filePath);
    const key = `${relativePath}\u0000${text}`;
    const existing = findings.get(key) || { file: relativePath, text, count: 0, lines: [] };
    existing.count += 1;
    if (existing.lines.length < 5) existing.lines.push(line);
    findings.set(key, existing);
  };

  const files = [...new Set(uiScanRoots.flatMap(collectFiles))]
    .filter(filePath => !hardcodedTextExcludes.some(pattern => pattern.test(filePath)));

  for (const filePath of files) {
    const sourceFile = getSourceFile(filePath);
    const visit = node => {
      if (ts.isJsxText(node)) {
        addFinding(filePath, sourceFile, node, node.getText(sourceFile));
      } else if (
        (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        && isVisibleStringContext(node)
      ) {
        addFinding(filePath, sourceFile, node, node.text);
      } else if (ts.isTemplateExpression(node) && isVisibleStringContext(node)) {
        addFinding(filePath, sourceFile, node, templateText(node));
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  return [...findings.values()].sort((a, b) =>
    a.file.localeCompare(b.file) || a.text.localeCompare(b.text)
  );
};

const baselineKey = entry => `${entry.file}\u0000${entry.text}`;

const loadBaseline = () => {
  if (!fs.existsSync(baselinePath)) {
    throw new Error(`Missing i18n hardcoded baseline: ${toRelativePath(baselinePath)}`);
  }
  const baseline = JSON.parse(readText(baselinePath));
  return new Map(baseline.entries.map(entry => [baselineKey(entry), entry.count]));
};

const writeBaseline = entries => {
  const payload = {
    description: 'Baseline of existing hardcoded Chinese UI text. Run npm run i18n:check to block new hardcoded UI text.',
    updatedAt: new Date().toISOString(),
    entries: entries.map(({ file, text, count }) => ({ file, text, count })),
  };
  fs.writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
};

const unwrapExpression = expression => {
  let current = expression;
  while (
    ts.isAsExpression(current)
    || ts.isSatisfiesExpression(current)
    || ts.isParenthesizedExpression(current)
    || ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

const extractCatalogKeys = (filePath, exportName) => {
  const sourceFile = getSourceFile(filePath);
  const keys = new Set();

  const readObject = (node, prefix = []) => {
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const key = propertyNameText(property.name);
      if (!key) continue;
      const value = unwrapExpression(property.initializer);
      const nextPrefix = [...prefix, key];
      if (ts.isObjectLiteralExpression(value)) {
        readObject(value, nextPrefix);
      } else if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
        keys.add(nextPrefix.join('.'));
      }
    }
  };

  const visit = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === exportName && node.initializer) {
      const initializer = unwrapExpression(node.initializer);
      if (ts.isObjectLiteralExpression(initializer)) readObject(initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return keys;
};

const collectTranslationKeyReferences = () => {
  const files = collectFiles(path.join(rootDir, 'src'));
  const references = [];
  for (const filePath of files) {
    const sourceFile = getSourceFile(filePath);
    const visit = node => {
      if (
        ts.isCallExpression(node)
        && ts.isIdentifier(node.expression)
        && node.expression.text === 't'
        && node.arguments.length > 0
      ) {
        const firstArg = node.arguments[0];
        if (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) {
          references.push({
            key: firstArg.text,
            file: toRelativePath(filePath),
            line: getLineNumber(sourceFile, firstArg),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return references;
};

const reportHardcodedTextChanges = entries => {
  if (shouldUpdateBaseline) {
    writeBaseline(entries);
    console.log(`Updated ${toRelativePath(baselinePath)} with ${entries.length} hardcoded UI text entries.`);
    return [];
  }

  const baseline = loadBaseline();
  return entries.filter(entry => entry.count > (baseline.get(baselineKey(entry)) || 0));
};

const reportTranslationKeyProblems = () => {
  const zhKeys = extractCatalogKeys(path.join(rootDir, 'languages', 'zh-CN.ts'), 'zhCN');
  const enKeys = extractCatalogKeys(path.join(rootDir, 'languages', 'en-US.ts'), 'enUS');
  const references = collectTranslationKeyReferences();
  const problems = [];

  for (const key of zhKeys) {
    if (!enKeys.has(key)) {
      problems.push({ kind: 'missing-en-US', key, file: 'languages/en-US.ts', line: 1 });
    }
  }
  for (const key of enKeys) {
    if (!zhKeys.has(key)) {
      problems.push({ kind: 'missing-zh-CN', key, file: 'languages/zh-CN.ts', line: 1 });
    }
  }
  for (const reference of references) {
    if (!zhKeys.has(reference.key)) {
      problems.push({ kind: 'missing-zh-CN-reference', ...reference });
    }
    if (!enKeys.has(reference.key)) {
      problems.push({ kind: 'missing-en-US-reference', ...reference });
    }
  }

  return problems;
};

const main = () => {
  const hardcodedEntries = collectHardcodedTexts();
  const hardcodedProblems = reportHardcodedTextChanges(hardcodedEntries);
  const keyProblems = reportTranslationKeyProblems();

  if (hardcodedProblems.length === 0 && keyProblems.length === 0) {
    console.log(`i18n check passed. Scanned ${hardcodedEntries.length} hardcoded UI baseline entries.`);
    return;
  }

  if (hardcodedProblems.length > 0) {
    console.error('\nNew hardcoded Chinese UI text found. Move it to languages/*.ts and use t("...").');
    for (const item of hardcodedProblems.slice(0, 30)) {
      console.error(`- ${item.file}:${item.lines[0]} "${item.text}"`);
    }
    if (hardcodedProblems.length > 30) {
      console.error(`...and ${hardcodedProblems.length - 30} more.`);
    }
  }

  if (keyProblems.length > 0) {
    console.error('\nTranslation key problems found.');
    for (const item of keyProblems.slice(0, 50)) {
      console.error(`- ${item.kind}: ${item.key} (${item.file}:${item.line})`);
    }
    if (keyProblems.length > 50) {
      console.error(`...and ${keyProblems.length - 50} more.`);
    }
  }

  process.exit(1);
};

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
