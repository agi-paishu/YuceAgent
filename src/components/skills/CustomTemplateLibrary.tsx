import { useRef, useState, type CSSProperties } from 'react';
import {
  DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
  createCustomTemplateDraft,
  type CustomTemplateCategory,
  type CustomTemplateDefinition,
} from './custom-template-model';
import { buildCustomTemplatePrompt } from './custom-template-prompt';
import {
  CustomTemplateEditorModal,
} from './CustomTemplateEditorModal';
import type { ApiConfig, LabelMode } from '../../types';

type TranslateFn = (key: string, values?: Record<string, string | number | boolean | null | undefined>) => string;

interface CustomTemplateLibraryProps {
  t: TranslateFn;
  apiConfig: ApiConfig;
  textModel: string;
  labelMode: LabelMode;
  currentPromptText?: string;
  onApplyTemplate: (template: CustomTemplateDefinition, prompt: string) => void;
}

const CUSTOM_TEMPLATE_STORAGE_KEY = 'guanghe_custom_templates';
const CUSTOM_TEMPLATE_CATEGORY_STORAGE_KEY = 'guanghe_custom_template_categories';

const nowIso = () => new Date().toISOString();

function createCategoryId(name: string) {
  const safeName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `cat_${safeName || Date.now().toString(36)}_${Date.now().toString(36)}`;
}

function createDefaultCategory(t: TranslateFn): CustomTemplateCategory {
  const now = nowIso();
  return {
    id: DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
    name: t('skills.customTemplate.categoryDefault'),
    builtin: true,
    createdAt: now,
    updatedAt: now,
  };
}

function createUserCategory(name: string): CustomTemplateCategory {
  const now = nowIso();
  return {
    id: createCategoryId(name),
    name,
    createdAt: now,
    updatedAt: now,
  };
}

function getCategoryDisplayName(category: CustomTemplateCategory, t: TranslateFn) {
  return category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID
    ? t('skills.customTemplate.categoryDefault')
    : category.name;
}

function normalizeStoredCategory(value: unknown, t: TranslateFn): CustomTemplateCategory | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Partial<CustomTemplateCategory>;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const id = typeof input.id === 'string' && input.id.trim()
    ? input.id.trim()
    : name
      ? createCategoryId(name)
      : '';
  if (!id) return null;
  if (id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID) return createDefaultCategory(t);
  const now = nowIso();
  return {
    id,
    name: name || id,
    builtin: Boolean(input.builtin),
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : now,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : now,
  };
}

function readCustomTemplateCategories(t: TranslateFn): CustomTemplateCategory[] {
  const defaultCategory = createDefaultCategory(t);
  try {
    const raw = window.localStorage.getItem(CUSTOM_TEMPLATE_CATEGORY_STORAGE_KEY);
    if (!raw) return [defaultCategory];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [defaultCategory];

    const seenIds = new Set<string>();
    const categories = parsed
      .map(item => normalizeStoredCategory(item, t))
      .filter((item): item is CustomTemplateCategory => Boolean(item))
      .reduce<CustomTemplateCategory[]>((result, category) => {
        if (seenIds.has(category.id)) return result;
        seenIds.add(category.id);
        result.push(category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID ? defaultCategory : category);
        return result;
      }, []);
    if (!seenIds.has(DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID)) return [defaultCategory, ...categories];
    return categories;
  } catch {
    return [defaultCategory];
  }
}

function writeCustomTemplateCategories(categories: CustomTemplateCategory[]) {
  try {
    window.localStorage.setItem(CUSTOM_TEMPLATE_CATEGORY_STORAGE_KEY, JSON.stringify(categories));
  } catch {
    // Storage can fail in restricted environments; the current session still keeps state.
  }
}

function normalizeStoredTemplate(value: unknown): CustomTemplateDefinition | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Partial<CustomTemplateDefinition>;
  if (!input.name && !input.promptTemplate) return null;
  const draft = createCustomTemplateDraft();
  const now = nowIso();
  return {
    ...draft,
    ...input,
    id: typeof input.id === 'string' && input.id ? input.id : `custom_${Date.now()}`,
    name: typeof input.name === 'string' ? input.name : '',
    description: typeof input.description === 'string' ? input.description : '',
    categoryId: typeof input.categoryId === 'string' && input.categoryId
      ? input.categoryId
      : DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
    categoryName: typeof input.categoryName === 'string' ? input.categoryName : undefined,
    fieldsText: typeof input.fieldsText === 'string' ? input.fieldsText : '',
    productionPromptOverride: typeof input.productionPromptOverride === 'string' ? input.productionPromptOverride : '',
    promptTemplate: typeof input.promptTemplate === 'string' ? input.promptTemplate : '',
    negativePrompt: typeof input.negativePrompt === 'string' ? input.negativePrompt : '',
    thumbnailSrc: typeof input.thumbnailSrc === 'string' ? input.thumbnailSrc : undefined,
    previewImageSrc: typeof input.previewImageSrc === 'string' ? input.previewImageSrc : undefined,
    source: input.source === 'imported' ? 'imported' : 'user',
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : now,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : now,
  };
}

function readCustomTemplates(): CustomTemplateDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_TEMPLATE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
        .map(normalizeStoredTemplate)
        .filter((item): item is CustomTemplateDefinition => Boolean(item))
      : [];
  } catch {
    return [];
  }
}

function writeCustomTemplates(templates: CustomTemplateDefinition[]) {
  try {
    window.localStorage.setItem(CUSTOM_TEMPLATE_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Storage can fail in restricted environments; the current session still keeps state.
  }
}

function mergeTemplateCategories(
  categories: CustomTemplateCategory[],
  templates: CustomTemplateDefinition[],
  t: TranslateFn,
) {
  const defaultCategory = categories.find(category => category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID) || createDefaultCategory(t);
  const byId = new Set<string>();
  const mergedCategories: CustomTemplateCategory[] = [];
  const sourceCategories = categories.length > 0 ? categories : [defaultCategory];
  sourceCategories.forEach(category => {
    if (byId.has(category.id)) return;
    byId.add(category.id);
    mergedCategories.push(category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID ? defaultCategory : category);
  });
  if (!byId.has(DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID)) {
    byId.add(DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID);
    mergedCategories.unshift(defaultCategory);
  }

  templates.forEach(template => {
    const categoryId = template.categoryId || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID;
    if (categoryId === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID || byId.has(categoryId)) return;
    const now = nowIso();
    byId.add(categoryId);
    mergedCategories.push({
      id: categoryId,
      name: template.categoryName || categoryId,
      createdAt: template.createdAt || now,
      updatedAt: template.updatedAt || now,
    });
  });

  return mergedCategories;
}

function normalizeImportedTemplate(value: unknown, category: CustomTemplateCategory, importIndex = 0): CustomTemplateDefinition | null {
  const template = normalizeStoredTemplate(value);
  if (!template) return null;
  const now = nowIso();
  return {
    ...template,
    id: `imported_${Date.now()}_${importIndex.toString(36)}`,
    categoryId: category.id,
    categoryName: category.name,
    source: 'imported',
    createdAt: now,
    updatedAt: now,
  };
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function CustomTemplateCategoryManagerModal({
  categories,
  templateCounts,
  t,
  onClose,
  onSave,
}: {
  categories: CustomTemplateCategory[];
  templateCounts: Record<string, number>;
  t: TranslateFn;
  onClose: () => void;
  onSave: (categories: CustomTemplateCategory[]) => void;
}) {
  const [draftCategories, setDraftCategories] = useState<CustomTemplateCategory[]>(() =>
    categories.map(category => ({
      ...category,
      name: getCategoryDisplayName(category, t),
    }))
  );
  const [newCategoryName, setNewCategoryName] = useState('');

  const findDraftCategoryByName = (name: string, excludeId?: string) => {
    const normalizedName = name.trim().toLocaleLowerCase();
    return draftCategories.find(category =>
      category.id !== excludeId
      && getCategoryDisplayName(category, t).trim().toLocaleLowerCase() === normalizedName
    );
  };

  const handleAddCategory = () => {
    const trimmedName = newCategoryName.trim();
    if (!trimmedName) {
      window.alert(t('skills.customTemplate.categoryEmptyName'));
      return;
    }
    if (findDraftCategoryByName(trimmedName)) {
      window.alert(t('skills.customTemplate.categoryDuplicate'));
      return;
    }
    setDraftCategories(prev => [...prev, createUserCategory(trimmedName)]);
    setNewCategoryName('');
  };

  const handleRenameCategory = (categoryId: string, name: string) => {
    setDraftCategories(prev => prev.map(category =>
      category.id === categoryId
        ? { ...category, name, updatedAt: nowIso() }
        : category
    ));
  };

  const handleDeleteCategory = (category: CustomTemplateCategory) => {
    if (category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID || category.builtin) {
      window.alert(t('skills.customTemplate.categoryCannotDeleteDefault'));
      return;
    }
    if (!window.confirm(t('skills.customTemplate.categoryDeleteConfirm', { name: category.name }))) return;
    setDraftCategories(prev => prev.filter(item => item.id !== category.id));
  };

  const handleMoveCategory = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= draftCategories.length) return;
    setDraftCategories(prev => {
      const next = [...prev];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const handleSave = () => {
    const normalizedCategories = draftCategories.map(category => ({
      ...category,
      name: getCategoryDisplayName(category, t).trim(),
      updatedAt: nowIso(),
    }));
    for (const category of normalizedCategories) {
      if (!category.name) {
        window.alert(t('skills.customTemplate.categoryEmptyName'));
        return;
      }
      if (findDraftCategoryByName(category.name, category.id)) {
        window.alert(t('skills.customTemplate.categoryDuplicate'));
        return;
      }
    }
    onSave(normalizedCategories);
  };

  const modal = (
    <div className="fixed inset-0 z-[1990] flex items-center justify-center px-5" onClick={onClose}>
      <div className="absolute inset-0 bg-black/66 backdrop-blur-sm" />
      <div
        className="relative flex max-h-[86vh] w-[720px] max-w-[94vw] flex-col overflow-hidden rounded-ui-md border-line border-secondary/28 bg-bg-panel shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        style={{ backdropFilter: 'var(--panel-blur)' }}
      >
        <div className="flex items-center justify-between gap-4 border-b border-border-line/15 px-5 py-4">
          <div className="min-w-0">
            <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main">
              {t('skills.customTemplate.categorySettingsTitle')}
            </div>
            <div className="mt-1 text-ui-caption leading-relaxed text-text-main/42">
              {t('skills.customTemplate.categorySettingsSubtitle')}
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-h-ui-control-sm w-9 rounded-ui-md border-line border-border-line/15 bg-bg-input text-text-main/45 transition-all hover:text-text-main/75"
            aria-label={t('common.actions.close')}
          >
            x
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto custom-scrollbar p-5">
          <div className="rounded-ui-md border-line border-primary/15 bg-primary/8 p-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleAddCategory();
                }}
                className="min-h-ui-control-md flex-1 rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
                placeholder={t('skills.customTemplate.categoryAddPlaceholder')}
              />
              <button
                onClick={handleAddCategory}
                className="min-h-ui-control-md rounded-ui-md border-line border-primary/30 bg-primary/16 px-5 text-ui-label font-black text-primary transition-all hover:bg-primary/24"
              >
                {t('skills.customTemplate.categoryAdd')}
              </button>
            </div>
            <div className="mt-2 text-ui-caption text-text-main/42">
              {t('skills.customTemplate.categoryOrderHint')}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {draftCategories.map((category, index) => {
              const isDefault = category.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID || category.builtin;
              const count = templateCounts[category.id] || 0;
              return (
                <div
                  key={category.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-ui-md border-line border-border-line/12 bg-bg-input/55 p-3"
                >
                  <div className="min-w-0">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="text-ui-caption font-bold text-text-main/55">
                        {t('skills.customTemplate.categoryName')}
                      </span>
                      {isDefault && (
                        <span className="rounded-ui-sm border-line border-secondary/20 bg-secondary/10 px-2 py-0.5 text-ui-micro font-black text-secondary">
                          {t('skills.customTemplate.categoryDefaultBadge')}
                        </span>
                      )}
                      <span className="text-ui-caption text-text-main/35">
                        {t('skills.customTemplate.categoryTemplateCount', { count })}
                      </span>
                    </div>
                    <input
                      value={getCategoryDisplayName(category, t)}
                      onChange={(event) => handleRenameCategory(category.id, event.target.value)}
                      disabled={isDefault}
                      className={`min-h-ui-control-md w-full rounded-ui-md border-line px-3.5 text-ui-label outline-none transition-colors ${
                        isDefault
                          ? 'border-border-line/10 bg-bg-panel/40 text-text-main/42 cursor-not-allowed'
                          : 'border-border-line/20 bg-bg-panel/65 text-text-main focus:border-primary/45'
                      }`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 self-end">
                    <button
                      onClick={() => handleMoveCategory(index, -1)}
                      disabled={index === 0}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/12 bg-bg-panel/55 px-3 text-ui-caption font-bold text-text-main/48 transition-all hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                      title={t('skills.customTemplate.categoryMoveUp')}
                      aria-label={t('skills.customTemplate.categoryMoveUp')}
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => handleMoveCategory(index, 1)}
                      disabled={index === draftCategories.length - 1}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/12 bg-bg-panel/55 px-3 text-ui-caption font-bold text-text-main/48 transition-all hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                      title={t('skills.customTemplate.categoryMoveDown')}
                      aria-label={t('skills.customTemplate.categoryMoveDown')}
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => handleDeleteCategory(category)}
                      disabled={isDefault}
                      className="col-span-2 min-h-ui-control-sm rounded-ui-md border-line border-red-400/18 bg-red-400/8 px-3 text-ui-caption font-bold text-red-300/75 transition-all hover:bg-red-400/14 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      {t('common.actions.delete')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-line/15 px-5 py-4">
          <button
            onClick={onClose}
            className="min-h-ui-control-md rounded-ui-md border-line border-border-line/15 bg-bg-input px-5 text-ui-label font-bold text-text-main/52 transition-all hover:text-text-main/78"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            onClick={handleSave}
            className="min-h-ui-control-md rounded-ui-md border-line border-secondary/35 bg-secondary/18 px-6 text-ui-label font-black text-secondary transition-all hover:bg-secondary/25"
          >
            {t('skills.customTemplate.categorySave')}
          </button>
        </div>
      </div>
    </div>
  );

  return modal;
}

export function CustomTemplateLibrary({
  t,
  apiConfig,
  textModel,
  labelMode,
  currentPromptText,
  onApplyTemplate,
}: CustomTemplateLibraryProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [templates, setTemplates] = useState<CustomTemplateDefinition[]>(readCustomTemplates);
  const [categories, setCategories] = useState<CustomTemplateCategory[]>(() =>
    mergeTemplateCategories(readCustomTemplateCategories(t), templates, t)
  );
  const [activeCategoryId, setActiveCategoryId] = useState(DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID);
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<CustomTemplateDefinition | null | 'new'>(null);
  const [previewTemplate, setPreviewTemplate] = useState<CustomTemplateDefinition | null>(null);

  const activeCategory = categories.find(category => category.id === activeCategoryId) || categories[0] || createDefaultCategory(t);
  const filteredTemplates = templates.filter(template =>
    (template.categoryId || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID) === activeCategory.id
  );

  const persistTemplates = (nextTemplates: CustomTemplateDefinition[]) => {
    setTemplates(nextTemplates);
    writeCustomTemplates(nextTemplates);
  };

  const persistCategories = (nextCategories: CustomTemplateCategory[]) => {
    setCategories(nextCategories);
    writeCustomTemplateCategories(nextCategories);
  };

  const findCategoryByName = (
    name: string,
    excludeId?: string,
    sourceCategories: CustomTemplateCategory[] = categories,
  ) => {
    const normalizedName = name.trim().toLocaleLowerCase();
    return sourceCategories.find(category =>
      category.id !== excludeId
      && getCategoryDisplayName(category, t).trim().toLocaleLowerCase() === normalizedName
    );
  };

  const handleSaveCategories = (nextCategories: CustomTemplateCategory[]) => {
    const defaultCategory = nextCategories.find(item => item.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID) || createDefaultCategory(t);
    const defaultCategoryName = getCategoryDisplayName(defaultCategory, t);
    const categoryIds = new Set(nextCategories.map(category => category.id));
    const categoryNameById = new Map(nextCategories.map(category => [category.id, getCategoryDisplayName(category, t)]));
    const nextTemplates = templates.map(template =>
      !categoryIds.has(template.categoryId || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID)
        ? {
          ...template,
          categoryId: DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
          categoryName: defaultCategoryName,
        }
        : {
          ...template,
          categoryName: categoryNameById.get(template.categoryId) || template.categoryName,
        }
    );
    persistCategories(nextCategories);
    persistTemplates(nextTemplates);
    if (!categoryIds.has(activeCategoryId)) {
      setActiveCategoryId(DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID);
    }
    setShowCategoryManager(false);
  };

  const handleSaveTemplate = (template: CustomTemplateDefinition) => {
    const selectedCategory = categories.find(category => category.id === template.categoryId)
      || activeCategory
      || createDefaultCategory(t);
    const normalizedTemplate: CustomTemplateDefinition = {
      ...template,
      categoryId: selectedCategory.id,
      categoryName: getCategoryDisplayName(selectedCategory, t),
    };
    const exists = templates.some(item => item.id === normalizedTemplate.id);
    const nextTemplates = exists
      ? templates.map(item => item.id === normalizedTemplate.id ? normalizedTemplate : item)
      : [normalizedTemplate, ...templates];
    persistTemplates(nextTemplates);
    setActiveCategoryId(selectedCategory.id);
    setEditingTemplate(null);
  };

  const handleDeleteTemplate = (templateId: string) => {
    if (!window.confirm(t('skills.customTemplate.deleteConfirm'))) return;
    persistTemplates(templates.filter(template => template.id !== templateId));
  };

  const handleExportTemplate = (template: CustomTemplateDefinition) => {
    const category = categories.find(item => item.id === template.categoryId) || activeCategory;
    const exportTemplate: CustomTemplateDefinition = {
      ...template,
      categoryId: category.id,
      categoryName: getCategoryDisplayName(category, t),
    };
    const payload = {
      schemaVersion: 2,
      type: 'guanghe-custom-template',
      template: exportTemplate,
    };
    downloadTextFile(`${template.name || 'guanghe-template'}.ghtemplate.json`, JSON.stringify(payload, null, 2));
  };

  const handleExportCurrentCategory = () => {
    if (filteredTemplates.length === 0) {
      window.alert(t('skills.customTemplate.exportEmpty'));
      return;
    }
    const categoryName = getCategoryDisplayName(activeCategory, t);
    const exportTemplates = filteredTemplates.map(template => ({
      ...template,
      categoryId: activeCategory.id,
      categoryName,
    }));
    const payload = {
      schemaVersion: 2,
      type: 'guanghe-custom-template-bundle',
      category: {
        ...activeCategory,
        name: categoryName,
      },
      templates: exportTemplates,
    };
    downloadTextFile(`${categoryName || 'guanghe-templates'}.ghtemplate.json`, JSON.stringify(payload, null, 2));
  };

  const resolveImportedCategory = (
    input: Partial<CustomTemplateDefinition>,
    sourceCategories: CustomTemplateCategory[] = categories,
  ) => {
    const defaultCategory = sourceCategories.find(item => item.id === DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID) || createDefaultCategory(t);
    const rawCategoryId = typeof input.categoryId === 'string' ? input.categoryId.trim() : '';
    const rawCategoryName = typeof input.categoryName === 'string' ? input.categoryName.trim() : '';
    const matchedById = rawCategoryId
      ? sourceCategories.find(category => category.id === rawCategoryId)
      : null;
    if (matchedById) return { category: matchedById, nextCategories: sourceCategories };

    if (rawCategoryName && rawCategoryName !== getCategoryDisplayName(defaultCategory, t)) {
      const matchedByName = findCategoryByName(rawCategoryName, undefined, sourceCategories);
      if (matchedByName) return { category: matchedByName, nextCategories: sourceCategories };
      const category = createUserCategory(rawCategoryName);
      return { category, nextCategories: [...sourceCategories, category] };
    }

    return { category: defaultCategory, nextCategories: sourceCategories };
  };

  const handleImportTemplate = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const importedRawList: unknown[] = Array.isArray(parsed.templates)
        ? parsed.templates
        : [parsed.template || parsed];
      let nextCategories = categories;
      const importedTemplates = importedRawList
        .map((importedRaw: unknown, index: number) => {
          const resolved = resolveImportedCategory(importedRaw as Partial<CustomTemplateDefinition>, nextCategories);
          nextCategories = resolved.nextCategories;
          const categoryForTemplate = {
            ...resolved.category,
            name: getCategoryDisplayName(resolved.category, t),
          };
          return normalizeImportedTemplate(importedRaw, categoryForTemplate, index);
        })
        .filter((item): item is CustomTemplateDefinition => Boolean(item));
      if (importedTemplates.length === 0) {
        window.alert(t('skills.customTemplate.importFailed'));
        return;
      }
      if (nextCategories !== categories) persistCategories(nextCategories);
      persistTemplates([...importedTemplates, ...templates]);
      setActiveCategoryId(importedTemplates[0].categoryId);
    } catch {
      window.alert(t('skills.customTemplate.importFailed'));
    }
  };

  const applyTemplate = (template: CustomTemplateDefinition) => {
    const category = categories.find(item => item.id === template.categoryId) || activeCategory;
    const categoryName = getCategoryDisplayName(category, t);
    onApplyTemplate(
      { ...template, categoryName },
      buildCustomTemplatePrompt(template, t, currentPromptText),
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main/78">
            {t('skills.customTemplate.title')}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,.ghtemplate,.ghtemplate.json,application/json"
            className="hidden"
            onChange={(event) => {
              void handleImportTemplate(event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
          <button
            onClick={handleExportCurrentCategory}
            className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-input px-4 text-ui-caption font-bold text-text-main/55 transition-all hover:border-primary/25 hover:text-text-main/78"
          >
            {t('skills.customTemplate.exportTemplate')}
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-input px-4 text-ui-caption font-bold text-text-main/55 transition-all hover:border-primary/25 hover:text-text-main/78"
          >
            {t('skills.customTemplate.import')}
          </button>
          <button
            onClick={() => setShowCategoryManager(true)}
            className="min-h-ui-control-sm rounded-ui-md border-line border-secondary/25 bg-secondary/12 px-4 text-ui-caption font-black text-secondary transition-all hover:bg-secondary/20"
          >
            {t('skills.customTemplate.categorySettings')}
          </button>
          <button
            onClick={() => setEditingTemplate('new')}
            className="min-h-ui-control-sm rounded-ui-md border-line border-primary/30 bg-primary/16 px-4 text-ui-caption font-black text-primary transition-all hover:bg-primary/24"
          >
            {t('skills.customTemplate.create')}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-ui-md border-line border-border-line/10 bg-bg-input/35 p-2">
        {categories.map(category => {
          const selected = activeCategory.id === category.id;
          const categoryName = getCategoryDisplayName(category, t);
          return (
            <button
              key={category.id}
              onClick={() => setActiveCategoryId(category.id)}
              className={`flex items-center overflow-hidden rounded-ui-md border-line transition-all ${
                selected
                  ? 'border-primary/35 bg-primary/15 text-primary'
                  : 'border-border-line/10 bg-bg-panel/45 text-text-main/48 hover:border-primary/20 hover:text-text-main/72'
              }`}
            >
              <span className="min-h-ui-control-sm px-4 flex items-center text-ui-caption 2xl:text-ui-label font-bold">
                {categoryName}
              </span>
            </button>
          );
        })}
      </div>

      {filteredTemplates.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredTemplates.map(template => {
            const previewSrc = template.thumbnailSrc || template.previewImageSrc;
            const thumbnailStyle: CSSProperties = { aspectRatio: '3 / 4' };
            return (
              <div key={template.id} className="rounded-ui-lg border-line border-border-line/10 bg-bg-input/65 p-2.5 transition-all hover:border-primary/25 hover:bg-bg-input">
                <div className="relative overflow-hidden rounded-ui-md border-line border-white/12 bg-bg-panel" style={thumbnailStyle}>
                  {previewSrc ? (
                    <img src={previewSrc} alt={template.name} className="h-full w-full object-cover" draggable={false} />
                  ) : (
                    <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 px-4 text-center">
                      <div className="text-ui-title-sm font-black text-primary/65">{template.name.slice(0, 2).toUpperCase()}</div>
                      <div className="text-ui-caption text-text-main/35">{t('skills.customTemplate.noThumbnail')}</div>
                    </div>
                  )}
                  <button
                    onClick={() => setPreviewTemplate(template)}
                    className="absolute bottom-2 right-2 min-h-ui-control-sm rounded-ui-md border-line border-border-line/25 bg-bg-panel/88 px-3 text-ui-caption font-bold text-text-main/72 shadow-panel transition-all hover:border-primary/35 hover:text-primary"
                  >
                    {t('skills.fixedTemplateView')}
                  </button>
                </div>

                <div className="mt-3 text-center text-ui-label 2xl:text-ui-body font-black text-text-main/78 truncate">
                  {template.name}
                </div>
                <div className="mt-1 text-center text-ui-caption text-text-main/38 truncate">
                  {t(template.source === 'imported' ? 'skills.customTemplate.sourceImported' : 'skills.customTemplate.sourceUser')}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => applyTemplate(template)}
                    className="min-h-ui-control-sm rounded-ui-md border-line border-secondary/30 bg-secondary/16 text-ui-caption font-bold text-secondary transition-all hover:bg-secondary/24"
                  >
                    {t('skills.fixedTemplateSelect')}
                  </button>
                  <button
                    onClick={() => setEditingTemplate(template)}
                    className="min-h-ui-control-sm rounded-ui-md border-line border-primary/20 bg-primary/12 text-ui-caption font-bold text-primary transition-all hover:bg-primary/20"
                  >
                    {t('common.actions.edit')}
                  </button>
                  <button
                    onClick={() => handleExportTemplate(template)}
                    className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/12 bg-bg-panel/55 text-ui-caption font-bold text-text-main/50 transition-all hover:text-text-main/75"
                  >
                    {t('skills.customTemplate.export')}
                  </button>
                  <button
                    onClick={() => handleDeleteTemplate(template.id)}
                    className="min-h-ui-control-sm rounded-ui-md border-line border-red-400/18 bg-red-400/8 text-ui-caption font-bold text-red-300/75 transition-all hover:bg-red-400/14 hover:text-red-300"
                  >
                    {t('common.actions.delete')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-ui-md border-line border-dashed border-border-line/20 bg-bg-input/40 px-6 text-center">
          <div className="text-ui-body font-black text-text-main/55">{t('skills.customTemplate.emptyTitle')}</div>
          <div className="mt-2 max-w-[520px] text-ui-caption leading-relaxed text-text-main/38">
            {t('skills.customTemplate.emptySubtitle')}
          </div>
          <button
            onClick={() => setEditingTemplate('new')}
            className="mt-4 min-h-ui-control-md rounded-ui-md border-line border-primary/30 bg-primary/16 px-5 text-ui-label font-black text-primary transition-all hover:bg-primary/24"
          >
            {t('skills.customTemplate.createFirst')}
          </button>
        </div>
      )}

      {editingTemplate && (
        <CustomTemplateEditorModal
          template={editingTemplate === 'new' ? null : editingTemplate}
          categories={categories}
          defaultCategoryId={activeCategory.id}
          apiConfig={apiConfig}
          textModel={textModel}
          labelMode={labelMode}
          t={t}
          onClose={() => setEditingTemplate(null)}
          onSave={handleSaveTemplate}
        />
      )}

      {showCategoryManager && (
        <CustomTemplateCategoryManagerModal
          categories={categories}
          templateCounts={templates.reduce<Record<string, number>>((counts, template) => {
            const categoryId = template.categoryId || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID;
            counts[categoryId] = (counts[categoryId] || 0) + 1;
            return counts;
          }, {})}
          t={t}
          onClose={() => setShowCategoryManager(false)}
          onSave={handleSaveCategories}
        />
      )}

      {previewTemplate && (
        <div className="fixed inset-0 z-[998] flex items-center justify-center px-5" onClick={() => setPreviewTemplate(null)}>
          <div className="absolute inset-0 bg-black/68 backdrop-blur-sm" />
          <div
            className="relative w-[760px] max-w-[92vw] rounded-panel border-line border-primary/30 bg-bg-panel p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            style={{ backdropFilter: 'var(--panel-blur)' }}
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <div className="min-w-0 text-ui-body 2xl:text-ui-title-sm font-black text-text-main truncate">
                {previewTemplate.name}
              </div>
              <button
                onClick={() => setPreviewTemplate(null)}
                className="min-h-ui-control-sm w-9 rounded-ui-md bg-bg-input text-text-main/45 border-line border-border-line/15 hover:text-text-main/75 transition-all"
              >
                x
              </button>
            </div>
            <div className="mx-auto flex max-h-[72vh] max-w-[640px] items-center justify-center overflow-hidden rounded-ui-md border-line border-border-line/15 bg-bg-input">
              {previewTemplate.previewImageSrc || previewTemplate.thumbnailSrc ? (
                <img
                  src={previewTemplate.previewImageSrc || previewTemplate.thumbnailSrc}
                  alt={previewTemplate.name}
                  className="max-h-[72vh] w-full object-contain"
                  draggable={false}
                />
              ) : (
                <div className="flex min-h-[360px] w-full items-center justify-center text-ui-label text-text-main/35">
                  {t('skills.customTemplate.noPreview')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
