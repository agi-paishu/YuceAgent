import { getLegacyTextMap } from '../../languages/legacy-text';
import type { SupportedLocale } from '../../languages';

const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Map<string, string>>();
const LOCALIZED_ATTRS = ['placeholder', 'title', 'aria-label'];
let observer: MutationObserver | null = null;
let isApplying = false;

const shouldSkipNode = (node: Node) => {
  const parent = node.parentElement;
  if (!parent) return true;
  return Boolean(parent.closest('script, style, textarea, input, [data-i18n-skip="true"]'));
};

const translateTextValueWithInlineParts = (value: string, map: Record<string, string>) => {
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (Object.prototype.hasOwnProperty.call(map, trimmed)) {
    return value.replace(trimmed, map[trimmed]);
  }
  const spacedExact = Object.entries(map).find(([source]) =>
    source.trim() === trimmed && source !== trimmed
  );
  if (spacedExact) return value.replace(trimmed, spacedExact[1].trimEnd());

  let next = trimmed;
  for (const [source, target] of Object.entries(map)) {
    if (!source || !next.includes(source)) continue;
    const isInlineSafe = source.endsWith(':') || source.endsWith('：') || source.endsWith(' ') || source.startsWith(' ');
    if (isInlineSafe) next = next.split(source).join(target);
  }
  return next === trimmed ? value : value.replace(trimmed, next);
};

const localizeTextNode = (node: Text, locale: SupportedLocale, map: Record<string, string>) => {
  if (shouldSkipNode(node)) return;
  const current = node.nodeValue ?? '';
  const existingOriginal = textOriginals.get(node);
  if (!existingOriginal) {
    if (translateTextValueWithInlineParts(current, map) === current) return;
    textOriginals.set(node, current);
  }
  const original = textOriginals.get(node) ?? current;
  const nextValue = locale === 'zh-CN' ? original : translateTextValueWithInlineParts(original, map);
  if (node.nodeValue !== nextValue) node.nodeValue = nextValue;
};

const localizeElementAttributes = (element: Element, locale: SupportedLocale, map: Record<string, string>) => {
  if (element.closest('script, style, [data-i18n-skip="true"]')) return;
  for (const attr of LOCALIZED_ATTRS) {
    if (!element.hasAttribute(attr)) continue;
    let originals = attrOriginals.get(element);
    const current = element.getAttribute(attr) || '';
    if (!originals) {
      originals = new Map<string, string>();
      attrOriginals.set(element, originals);
    }
    if (!originals.has(attr)) {
      if (translateTextValueWithInlineParts(current, map) === current) continue;
      originals.set(attr, current);
    }
    const original = originals.get(attr) || '';
    const nextValue = locale === 'zh-CN' ? original : translateTextValueWithInlineParts(original, map);
    if (element.getAttribute(attr) !== nextValue) element.setAttribute(attr, nextValue);
  }
};

const walkAndLocalize = (root: ParentNode, locale: SupportedLocale, map: Record<string, string>) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    localizeTextNode(current as Text, locale, map);
    current = walker.nextNode();
  }

  if (root instanceof Element) localizeElementAttributes(root, locale, map);
  root.querySelectorAll?.('*').forEach(element => localizeElementAttributes(element, locale, map));
};

export const applyLegacyDomLocalization = (locale: SupportedLocale) => {
  const root = document.getElementById('root');
  if (!root || isApplying) return;

  const map = getLegacyTextMap(locale);
  isApplying = true;
  try {
    walkAndLocalize(root, locale, map);
  } finally {
    isApplying = false;
  }
};

export const startLegacyDomLocalization = (locale: SupportedLocale) => {
  const root = document.getElementById('root');
  if (!root) return () => {};

  applyLegacyDomLocalization(locale);
  observer?.disconnect();
  observer = new MutationObserver(() => {
    if (isApplying) return;
    window.requestAnimationFrame(() => applyLegacyDomLocalization(locale));
  });
  observer.observe(root, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: LOCALIZED_ATTRS,
  });

  return () => {
    observer?.disconnect();
    observer = null;
  };
};
