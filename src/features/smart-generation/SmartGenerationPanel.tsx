import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiConfig } from '../../types';
import type { FixedTemplateDefinition, FixedTemplateField } from '../../data/fixed-templates';
import { isFixedTemplateFieldVisible } from '../../data/fixed-templates';
import { compressImageFileForUpload } from '../../utils/canvas';
import { isTauri } from '../../hooks/usePlatform';
import {
  cleanupSmartTemplateReferenceAssets,
  copySmartTemplateReferenceSchemeAssets,
  deleteSmartTemplateReferenceAssets,
  saveSmartTemplateReferenceAsset,
  revokeTauriFileUrls,
  toTauriFileUrl,
} from '../../utils/tauri-bridge';
import {
  BACKGROUND_REFERENCE_IMAGE_OPTION,
  createDefaultValues,
  buildPresetSmartTemplates,
  getSmartTemplateTypeLabel,
  getSmartDetailSection,
  PERSON_REFERENCE_IMAGE_OPTION,
  parseSmartDetailSections,
  SMART_BACKGROUND_REFERENCE_OPTIONS,
  SMART_DETAIL_SECTION_OPTIONS,
  SMART_PERSON_SETTING_OPTIONS,
} from './smart-template-presets';
import {
  createEmptySmartScheme,
  readActiveSmartSchemeId,
  readSmartSchemes,
  writeActiveSmartSchemeId,
  writeSmartSchemes,
} from './smart-scheme-store';
import {
  createSmartCustomParameter,
  parseSmartCustomParameters,
  SMART_CUSTOM_PARAMETER_CUSTOM_VALUE,
  SMART_CUSTOM_PARAMETER_PRESETS,
  SMART_CUSTOM_PARAMETER_USAGE_OPTIONS,
  SMART_CUSTOM_PARAMETERS_KEY,
  stringifySmartCustomParameters,
} from './custom-parameters';
import type { SmartCustomParameter } from './custom-parameters';
import { renderSmartBuiltinPrompt } from './prompt-renderer';
import type { SmartGenerationScheme, SmartPromptMode, SmartSchemeItem, SmartTemplatePreset, SmartTemplateType } from './types';
import { getSupportedAspectRatios } from '../../utils/gpt-image-size';

const RESOLUTIONS = ['2K', '4K'];

const parseModelList = (models: string) =>
  models
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

const emptyToFallback = (value: string, fallback: string) => value.trim() || fallback;

const DETAIL_SECTION_CUSTOM_OPTION = '自定义';
const SMART_TEMPLATE_REFERENCE_MAX_EDGE_LABEL = '2K';

const DETAIL_SECTION_DIRECTION_OPTIONS: Record<string, string[]> = {
  productHero: ['智能', '首屏英雄产品大图', '产品+主标题+核心卖点', '产品+品牌色块首屏', '产品+场景氛围首屏', '模特/手持使用首屏', '产品+背景大字首屏', '中轴对称首屏', DETAIL_SECTION_CUSTOM_OPTION],
  productCollage: ['智能', '3×3同主体九宫格', '2×2重点四宫格', '主图+3个局部切片', '多产品图角度拼接', '产品系列陈列拼接', '前后对照/使用前后拼接', '图文节奏拼接', DETAIL_SECTION_CUSTOM_OPTION],
  productDetail: ['智能', '产品全图+3个细节标注', '产品全图+4个细节标注', '局部放大镜', '结构拆解标注', '功能部位标注', '包装/标签细节标注', '工艺/做工细节标注', DETAIL_SECTION_CUSTOM_OPTION],
  materialTexture: ['智能', '材质微距特写', '材质触感情绪图', '光泽/反射质感', '柔软/厚度/褶皱质感', '透明/水润/清爽质感', '金属/玻璃/塑料质感', '材质背景+产品前景', DETAIL_SECTION_CUSTOM_OPTION],
  sceneShowcase: ['智能', '真实使用场景', '人物使用/穿戴场景', '家居/办公/通勤场景', '户外/运动/旅行场景', '摄影棚商业场景', '节日/礼赠/氛围场景', '场景前中后景分层', DETAIL_SECTION_CUSTOM_OPTION],
  sellingPoints: ['智能', '3个核心卖点卡', '4个核心卖点卡', '5个核心卖点卡', '图标+短标题卖点', '产品旁环绕卖点', '痛点-解决方案卖点', '对比式卖点说明', DETAIL_SECTION_CUSTOM_OPTION],
  specParams: ['智能', '参数表格', '规格信息卡', '图标参数矩阵', '尺寸/容量/型号信息', '包装信息/清单信息', '对比参数表', '极简参数信息条', DETAIL_SECTION_CUSTOM_OPTION],
};

const DETAIL_SECTION_STRICTNESS_OPTIONS = ['严格按所选版式', '允许轻微调整', '更自由创意'];
const DETAIL_SECTION_VISUAL_FOCUS_OPTIONS = ['智能', '产品主体最大', '文字视觉更强', '信息卡更强', '细节局部更强', '场景氛围更强', DETAIL_SECTION_CUSTOM_OPTION];
const DETAIL_SECTION_INFO_STRUCTURE_OPTIONS = ['智能', '无文字/极少文字', '主标题+副标题', '标题+卖点卡', '局部标签说明', '参数表格', '图标短标签', '背景大字+短卖点', DETAIL_SECTION_CUSTOM_OPTION];

const DETAIL_SECTION_NOTE_PLACEHOLDERS: Record<string, string> = {
  productHero: '可选，例如：首屏需要留出中文标题区，产品占比大一些。',
  productCollage: '可选，例如：多张产品图用于正面/侧面/局部拼接；只有一张图时不要编造背面或侧面。',
  productDetail: '可选，例如：优先从多张产品图中的局部图、包装图、标签图提取可见细节。',
  materialTexture: '可选，例如：只根据产品图可见质感突出柔软、清透、磨砂、金属、玻璃、织物、木纹等。',
  sceneShowcase: '可选，例如：放在干净客厅、户外、办公桌、浴室台面、摄影棚或品牌色空间。',
  sellingPoints: '可选，例如：从产品资料、包装图或用户输入提炼卖点，不要自动编造功效数值。',
  specParams: '可选，例如：只使用产品参数/规格资料或包装图中可读内容，没有参数就不要生成具体数值。',
};

const buildItemFromPreset = (
  preset: SmartTemplatePreset,
  defaultTextModel: string,
  defaultImageModel: string,
): SmartSchemeItem => ({
  id: `smart_item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
  type: preset.type,
  source: preset.source,
  templateId: preset.templateId,
  title: preset.name,
  enabled: true,
  promptMode: preset.defaultPromptMode,
  textModel: defaultTextModel,
  imageModel: defaultImageModel,
  aspectRatio: preset.defaultAspectRatio,
  resolution: preset.defaultResolution,
  count: 1,
  builtinPrompt: preset.builtinPrompt,
  values: createDefaultValues(preset.fixedTemplate),
});

const typeToneClass: Record<SmartTemplateType, string> = {
  main: 'text-cyan-300 bg-cyan-500/10 border-cyan-400/20',
  white: 'text-white bg-white/10 border-white/20',
  poster: 'text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-400/20',
  detail: 'text-amber-300 bg-amber-500/10 border-amber-400/20',
  custom: 'text-emerald-300 bg-emerald-500/10 border-emerald-400/20',
};

const typeInitial: Record<SmartTemplateType, string> = {
  main: '主',
  white: '白',
  poster: '海',
  detail: '详',
  custom: '自',
};

function updateSchemeList(
  schemes: SmartGenerationScheme[],
  activeScheme: SmartGenerationScheme,
) {
  const next = schemes.some(item => item.id === activeScheme.id)
    ? schemes.map(item => item.id === activeScheme.id ? activeScheme : item)
    : [activeScheme, ...schemes];
  writeSmartSchemes(next);
  return next;
}

function DetailSectionsControl({
  item,
  onChange,
}: {
  item: SmartSchemeItem;
  onChange: (key: string, value: string) => void;
}) {
  const selected = parseSmartDetailSections(item.values.detailSections);
  const selectedSet = new Set(selected);
  const setSelected = (next: string[]) => {
    const unique = Array.from(new Set(next));
    onChange('detailSections', (unique.length > 0 ? unique : [SMART_DETAIL_SECTION_OPTIONS[0].key]).join(','));
  };

  return (
    <div className="md:col-span-2 rounded-ui-md border-line border-amber-400/14 bg-amber-500/[0.045] p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <div className="text-ui-caption font-black text-amber-200">生成内容</div>
          <div className="mt-0.5 text-ui-micro font-bold text-text-main/38">
            可一次选择多个详情页类型，生成时会逐张拆分任务。
          </div>
        </div>
        <span className="shrink-0 rounded-full border-line border-amber-300/20 bg-amber-500/10 px-2 py-0.5 text-ui-micro font-black text-amber-200">
          {selected.length} 张
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {SMART_DETAIL_SECTION_OPTIONS.map(section => {
          const active = selectedSet.has(section.key);
          return (
            <button
              key={section.key}
              type="button"
              onClick={() => {
                setSelected(active
                  ? selected.filter(key => key !== section.key)
                  : [...selected, section.key]);
              }}
              className={`min-h-[76px] rounded-ui-md border-line p-2.5 text-left transition-all ${active ? 'border-emerald-300/32 bg-emerald-500/12 text-emerald-100' : 'border-border-line/12 bg-bg-base/38 text-text-main/62 hover:border-amber-300/28 hover:bg-amber-500/8'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-ui-caption font-black">{section.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-ui-micro font-black ${active ? 'bg-emerald-400/16 text-emerald-200' : 'bg-bg-input text-text-main/34'}`}>
                  {active ? '已选' : '可选'}
                </span>
              </div>
              <div className="mt-1 line-clamp-2 text-ui-micro font-bold leading-relaxed opacity-70">
                {section.description}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
        {selected.map(sectionKey => {
          const section = getSmartDetailSection(sectionKey);
          if (!section) return null;
          const directionKey = `detail_${section.key}_direction`;
          const customDirectionKey = `detail_${section.key}_customDirection`;
          const strictnessKey = `detail_${section.key}_strictness`;
          const visualFocusKey = `detail_${section.key}_visualFocus`;
          const customVisualFocusKey = `detail_${section.key}_customVisualFocus`;
          const textRoleKey = `detail_${section.key}_textRole`;
          const customTextRoleKey = `detail_${section.key}_customTextRole`;
          const noteKey = `detail_${section.key}_note`;
          const options = DETAIL_SECTION_DIRECTION_OPTIONS[section.key] || ['智能'];
          const directionRawValue = item.values[directionKey] || '智能';
          const directionValue = options.includes(directionRawValue) ? directionRawValue : '智能';
          const strictnessValue = item.values[strictnessKey] || DETAIL_SECTION_STRICTNESS_OPTIONS[0];
          const visualFocusRawValue = item.values[visualFocusKey] || '智能';
          const visualFocusValue = DETAIL_SECTION_VISUAL_FOCUS_OPTIONS.includes(visualFocusRawValue) ? visualFocusRawValue : '智能';
          const textRoleRawValue = item.values[textRoleKey] || '智能';
          const textRoleValue = DETAIL_SECTION_INFO_STRUCTURE_OPTIONS.includes(textRoleRawValue) ? textRoleRawValue : '智能';
          return (
            <div key={section.key} className="rounded-ui-md border-line border-border-line/10 bg-bg-base/34 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-ui-caption font-black text-text-main/75">{section.label}</div>
                <span className="rounded-full border-line border-border-line/12 bg-bg-input px-2 py-0.5 text-ui-micro font-black text-text-main/42">
                  可选微调
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-micro font-bold text-text-main/42">版式结构</span>
                  <select
                    value={directionValue}
                    onChange={event => onChange(directionKey, event.target.value)}
                    className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 text-ui-caption text-text-main outline-none focus:border-primary/40"
                  >
                    {options.map(option => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                {directionValue === DETAIL_SECTION_CUSTOM_OPTION && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-ui-micro font-bold text-text-main/42">自定义版式结构</span>
                    <textarea
                      value={item.values[customDirectionKey] || ''}
                      onChange={event => onChange(customDirectionKey, event.target.value)}
                      className="min-h-[58px] resize-none rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-caption leading-relaxed text-text-main/78 outline-none focus:border-primary/40"
                      placeholder="说明这一张详情页的排版方式、画面数量、文字位置、产品占比、信息层级和阅读顺序。"
                    />
                  </label>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-ui-micro font-bold text-text-main/42">版式严格度</span>
                    <select
                      value={strictnessValue}
                      onChange={event => onChange(strictnessKey, event.target.value)}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-2 text-ui-caption text-text-main outline-none focus:border-primary/40"
                    >
                      {DETAIL_SECTION_STRICTNESS_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-ui-micro font-bold text-text-main/42">视觉重点</span>
                    <select
                      value={visualFocusValue}
                      onChange={event => onChange(visualFocusKey, event.target.value)}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-2 text-ui-caption text-text-main outline-none focus:border-primary/40"
                    >
                      {DETAIL_SECTION_VISUAL_FOCUS_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-ui-micro font-bold text-text-main/42">信息结构</span>
                    <select
                      value={textRoleValue}
                      onChange={event => onChange(textRoleKey, event.target.value)}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-2 text-ui-caption text-text-main outline-none focus:border-primary/40"
                    >
                      {DETAIL_SECTION_INFO_STRUCTURE_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </label>
                </div>
                {(visualFocusValue === DETAIL_SECTION_CUSTOM_OPTION || textRoleValue === DETAIL_SECTION_CUSTOM_OPTION) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {visualFocusValue === DETAIL_SECTION_CUSTOM_OPTION && (
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-micro font-bold text-text-main/42">自定义视觉重点</span>
                        <textarea
                          value={item.values[customVisualFocusKey] || ''}
                          onChange={event => onChange(customVisualFocusKey, event.target.value)}
                          className="min-h-[58px] resize-none rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-caption leading-relaxed text-text-main/78 outline-none focus:border-primary/40"
                          placeholder="说明这一张图最想突出什么，例如产品占比、细节局部、场景氛围、文字视觉或信息卡。"
                        />
                      </label>
                    )}
                    {textRoleValue === DETAIL_SECTION_CUSTOM_OPTION && (
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-micro font-bold text-text-main/42">自定义信息结构</span>
                        <textarea
                          value={item.values[customTextRoleKey] || ''}
                          onChange={event => onChange(customTextRoleKey, event.target.value)}
                          className="min-h-[58px] resize-none rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-caption leading-relaxed text-text-main/78 outline-none focus:border-primary/40"
                          placeholder="说明文字和信息如何组织，例如主标题、副标题、卖点卡、局部标签、参数表或图标短标签。"
                        />
                      </label>
                    )}
                  </div>
                )}
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-micro font-bold text-text-main/42">细化要求</span>
                  <textarea
                    value={item.values[noteKey] || ''}
                    onChange={event => onChange(noteKey, event.target.value)}
                    className="min-h-[58px] resize-none rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-caption leading-relaxed text-text-main/78 outline-none focus:border-primary/40"
                    placeholder={DETAIL_SECTION_NOTE_PLACEHOLDERS[section.key] || '可选，说明这一张详情页想强调什么。'}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TemplateFieldControl({
  field,
  item,
  template,
  onChange,
}: {
  field: FixedTemplateField;
  item: SmartSchemeItem;
  template?: FixedTemplateDefinition;
  onChange: (key: string, value: string) => void;
}) {
  if (!isFixedTemplateFieldVisible(field, item.values, template?.fields || [])) return null;

  if (item.type === 'detail' && field.key === 'detailSections') {
    return (
      <DetailSectionsControl
        item={item}
        onChange={onChange}
      />
    );
  }

  const rawValue = item.values[field.key] ?? field.default ?? '';
  const options = field.options || [];
  const value = field.type === 'select' && options.length > 0 && !options.includes(rawValue)
    ? field.default || options[0] || ''
    : rawValue;
  const baseClass = 'w-full min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-label text-text-main/78 outline-none focus:border-primary/45';

  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-ui-caption font-bold text-text-main/45">
        {field.label}{field.required ? <span className="ml-1 text-rose-300">*</span> : null}
      </span>
      {field.type === 'select' ? (
        <select
          value={value}
          onChange={event => onChange(field.key, event.target.value)}
          className={baseClass}
        >
          {options.map(option => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      ) : field.type === 'textarea' ? (
        <textarea
          value={value}
          onChange={event => onChange(field.key, event.target.value)}
          className={`${baseClass} min-h-[68px] resize-none`}
          placeholder={field.placeholder}
        />
      ) : (
        <input
          value={value}
          onChange={event => onChange(field.key, event.target.value)}
          className={baseClass}
          placeholder={field.placeholder}
        />
      )}
    </label>
  );
}

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('图片读取失败'));
  reader.onerror = () => reject(reader.error || new Error('图片读取失败'));
  reader.readAsDataURL(file);
});

const dataUrlToFile = (dataUrl: string, filename: string): File | null => {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) return null;
  const mimeType = match[1] || 'image/jpeg';
  const isBase64 = Boolean(match[2]);
  const data = match[3] || '';
  const binary = isBase64 ? atob(data) : decodeURIComponent(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], filename, { type: mimeType });
};

const fileToBytes = async (file: File) => Array.from(new Uint8Array(await file.arrayBuffer()));

const getSmartSchemeReferencePaths = (schemes: SmartGenerationScheme[]) =>
  schemes.flatMap(scheme =>
    scheme.items.flatMap(item => [
      item.personReferenceImagePath || '',
      item.backgroundReferenceImagePath || '',
    ])
  ).filter(Boolean);

const remapCopiedReferencePaths = (
  scheme: SmartGenerationScheme,
  copies: Array<{ fromPath: string; toPath: string }>
): SmartGenerationScheme => {
  if (copies.length === 0) return scheme;
  const pathMap = new Map(copies.map(copy => [copy.fromPath, copy.toPath]));
  return {
    ...scheme,
    items: scheme.items.map(item => ({
      ...item,
      personReferenceImagePath: item.personReferenceImagePath
        ? pathMap.get(item.personReferenceImagePath) || item.personReferenceImagePath
        : item.personReferenceImagePath,
      backgroundReferenceImagePath: item.backgroundReferenceImagePath
        ? pathMap.get(item.backgroundReferenceImagePath) || item.backgroundReferenceImagePath
        : item.backgroundReferenceImagePath,
    })),
  };
};

const usesPersonReferenceImage = (item: SmartSchemeItem) =>
  item.values.personSetting === PERSON_REFERENCE_IMAGE_OPTION;

const usesBackgroundReferenceImage = (item: SmartSchemeItem) =>
  item.values.sceneMood === BACKGROUND_REFERENCE_IMAGE_OPTION
  || item.values.backgroundReference === BACKGROUND_REFERENCE_IMAGE_OPTION
  || item.values.backgroundStyle === BACKGROUND_REFERENCE_IMAGE_OPTION
  || item.values.visualSceneStyle === BACKGROUND_REFERENCE_IMAGE_OPTION;

function SmartCommonReferenceFields({
  item,
  onChange,
}: {
  item: SmartSchemeItem;
  onChange: (key: string, value: string) => void;
}) {
  if (item.type !== 'custom') return null;
  const personSetting = item.values.personSetting || '智能';
  const backgroundReference = item.values.backgroundReference || '智能';
  return (
    <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
      <TemplateFieldControl
        field={{
          key: 'personSetting',
          label: '人物设定',
          type: 'select',
          default: '智能',
          options: SMART_PERSON_SETTING_OPTIONS,
        }}
        item={{ ...item, values: { ...item.values, personSetting } }}
        onChange={onChange}
      />
      <TemplateFieldControl
        field={{
          key: 'backgroundReference',
          label: '背景参考',
          type: 'select',
          default: '智能',
          options: SMART_BACKGROUND_REFERENCE_OPTIONS,
        }}
        item={{ ...item, values: { ...item.values, backgroundReference } }}
        onChange={onChange}
      />
      {personSetting === '自定义' ? (
        <TemplateFieldControl
          field={{
            key: 'customPersonSetting',
            label: '自定义人物设定',
            type: 'textarea',
            placeholder: '说明人物性别、年龄感、气质、动作、镜头范围等。',
          }}
          item={item}
          onChange={onChange}
        />
      ) : null}
      {backgroundReference === '自定义' ? (
        <TemplateFieldControl
          field={{
            key: 'customBackgroundReference',
            label: '自定义背景参考',
            type: 'textarea',
            placeholder: '说明背景、空间、色调、氛围和光影方向。',
          }}
          item={item}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

function SmartTemplateReferenceUpload({
  schemeId,
  item,
  kind,
  onChange,
}: {
  schemeId: string;
  item: SmartSchemeItem;
  kind: 'person' | 'background';
  onChange: (patch: Partial<SmartSchemeItem>) => void;
}) {
  const isPerson = kind === 'person';
  const imageSrc = isPerson ? item.personReferenceImageSrc : item.backgroundReferenceImageSrc;
  const imagePath = isPerson ? item.personReferenceImagePath : item.backgroundReferenceImagePath;
  const imageName = isPerson ? item.personReferenceImageName : item.backgroundReferenceImageName;
  const usage = isPerson ? item.personReferenceUsage || '' : item.backgroundReferenceUsage || '';
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(imageSrc || imagePath || '');
  const [previewVersion, setPreviewVersion] = useState(0);
  const title = isPerson ? '人物参考图' : '背景参考图';
  const helper = isPerson
    ? '只参考人物身份、姿势、镜头范围、五官发型、气质等；服装、产品颜色和结构仍以产品图为准。'
    : '只参考空间结构、构图、光影、色彩和环境氛围；不得让背景图改变产品真实外观。';
  const placeholder = isPerson
    ? '例如：参考人物姿势和气质，不参考衣服颜色；产品必须穿/拿上传产品图中的款式。'
    : '例如：参考室内空间结构和暖色光影，不复制图中文字、品牌或人物。';
  const srcKey = isPerson ? 'personReferenceImageSrc' : 'backgroundReferenceImageSrc';
  const pathKey = isPerson ? 'personReferenceImagePath' : 'backgroundReferenceImagePath';
  const nameKey = isPerson ? 'personReferenceImageName' : 'backgroundReferenceImageName';
  const usageKey = isPerson ? 'personReferenceUsage' : 'backgroundReferenceUsage';

  useEffect(() => {
    let canceled = false;
    if (!imagePath) {
      setPreviewUrl(imageSrc || '');
      return () => {
        canceled = true;
      };
    }
    void toTauriFileUrl(imagePath)
      .then(url => {
        if (!canceled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!canceled) setPreviewUrl(imageSrc || '');
      });
    return () => {
      canceled = true;
    };
  }, [imagePath, imageSrc, previewVersion]);

  const handleUpload = async (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    setIsProcessing(true);
    try {
      const compressed = await compressImageFileForUpload(file);
      if (isTauri()) {
        const saved = await saveSmartTemplateReferenceAsset({
          schemeId,
          itemId: item.id,
          kind,
          fileName: compressed.name,
          bytes: await fileToBytes(compressed),
        });
        revokeTauriFileUrls([imagePath, saved.filePath].filter((value): value is string => Boolean(value)));
        setPreviewUrl('');
        setPreviewVersion(value => value + 1);
        onChange({
          [pathKey]: saved.filePath,
          [srcKey]: undefined,
          [nameKey]: compressed.name,
        } as Partial<SmartSchemeItem>);
      } else {
        onChange({
          [srcKey]: await fileToDataUrl(compressed),
          [pathKey]: undefined,
          [nameKey]: compressed.name,
        } as Partial<SmartSchemeItem>);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemove = () => {
    if (isTauri()) {
      revokeTauriFileUrls([imagePath].filter((value): value is string => Boolean(value)));
      void deleteSmartTemplateReferenceAssets({ schemeId, itemId: item.id, kind });
    }
    setPreviewUrl('');
    setPreviewVersion(value => value + 1);
    onChange({ [srcKey]: undefined, [pathKey]: undefined, [nameKey]: undefined } as Partial<SmartSchemeItem>);
  };

  return (
    <div className="rounded-ui-md border-line border-primary/14 bg-bg-base/38 p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <div className="text-ui-caption font-black text-text-main/72">{title}</div>
          <div className="mt-0.5 text-ui-micro font-bold text-text-main/38">单模板仅使用 1 张，超过 {SMART_TEMPLATE_REFERENCE_MAX_EDGE_LABEL} 自动压缩</div>
        </div>
        {(imageSrc || imagePath) ? (
          <button
            type="button"
            onClick={handleRemove}
            className="min-h-ui-control-sm rounded-ui-md border-line border-rose-400/18 bg-rose-500/10 px-3 text-ui-caption font-bold text-rose-300/80 hover:bg-rose-500/16"
          >
            移除
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[160px_minmax(0,1fr)]">
        <label className="flex aspect-[4/3] cursor-pointer items-center justify-center overflow-hidden rounded-ui-md border-line border-dashed border-border-line/18 bg-bg-input/55 text-center text-ui-caption font-bold text-text-main/38 hover:border-primary/35 hover:text-primary">
          {previewUrl ? (
            <img src={previewUrl} alt={title} className="h-full w-full object-cover" />
          ) : (
            <span className="px-3">{isProcessing ? '处理中...' : `上传${title}`}</span>
          )}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={isProcessing}
            onChange={(event) => {
              void handleUpload(event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <div className="flex min-w-0 flex-col gap-2">
          {imageName ? (
            <div className="truncate text-ui-micro font-bold text-text-main/38">{imageName}</div>
          ) : null}
          <textarea
            value={usage}
            onChange={event => onChange({ [usageKey]: event.target.value } as Partial<SmartSchemeItem>)}
            className="min-h-[78px] resize-none rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-label leading-relaxed text-text-main/78 outline-none focus:border-primary/45"
            placeholder={placeholder}
          />
          <div className="text-ui-micro leading-relaxed text-text-main/38">{helper}</div>
        </div>
      </div>
    </div>
  );
}

function SmartTemplateReferenceControls({
  schemeId,
  item,
  onChange,
}: {
  schemeId: string;
  item: SmartSchemeItem;
  onChange: (patch: Partial<SmartSchemeItem>) => void;
}) {
  const showPerson = usesPersonReferenceImage(item);
  const showBackground = usesBackgroundReferenceImage(item);
  if (!showPerson && !showBackground) return null;
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-ui-md border-line border-primary/12 bg-primary/[0.035] p-3">
      <div>
        <div className="text-ui-label font-black text-text-main/68">模板私有参考图</div>
        <div className="mt-0.5 text-ui-micro font-bold text-text-main/38">
          只作用于当前模板；主界面参考图仍作为公用参考图。
        </div>
      </div>
      {showPerson ? <SmartTemplateReferenceUpload schemeId={schemeId} item={item} kind="person" onChange={onChange} /> : null}
      {showBackground ? <SmartTemplateReferenceUpload schemeId={schemeId} item={item} kind="background" onChange={onChange} /> : null}
    </div>
  );
}

function CustomParametersControl({
  item,
  onChange,
}: {
  item: SmartSchemeItem;
  onChange: (key: string, value: string) => void;
}) {
  const parameters = parseSmartCustomParameters(item.values[SMART_CUSTOM_PARAMETERS_KEY]);
  const commitParameters = (nextParameters: SmartCustomParameter[]) => {
    onChange(SMART_CUSTOM_PARAMETERS_KEY, stringifySmartCustomParameters(nextParameters));
  };
  const updateParameter = (id: string, patch: Partial<SmartCustomParameter>) => {
    commitParameters(parameters.map(parameter => (
      parameter.id === id ? { ...parameter, ...patch } : parameter
    )));
  };
  const removeParameter = (id: string) => {
    commitParameters(parameters.filter(parameter => parameter.id !== id));
  };
  const addParameter = () => {
    commitParameters([...parameters, createSmartCustomParameter()]);
  };

  const baseInputClass = 'w-full rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 py-2 text-ui-label text-text-main/78 outline-none focus:border-primary/45';

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-ui-md border-line border-emerald-400/16 bg-emerald-500/[0.055] p-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-ui-label font-black text-emerald-200">自由参数</div>
            <div className="mt-0.5 text-ui-micro font-bold text-text-main/38">{parameters.length} 个参数</div>
          </div>
          <button
            type="button"
            onClick={addParameter}
            className="min-h-ui-control-sm rounded-ui-md border-line border-emerald-400/28 bg-emerald-500/14 px-3 text-ui-caption font-black text-emerald-200 hover:bg-emerald-500/22"
          >
            + 添加参数
          </button>
        </div>

        {parameters.length === 0 ? (
          <div className="rounded-ui-md border-line border-dashed border-emerald-300/18 bg-bg-base/34 px-3 py-4 text-ui-caption font-bold text-text-main/42">
            暂无参数
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {parameters.map((parameter, index) => (
              (() => {
                const selectedPreset = SMART_CUSTOM_PARAMETER_PRESETS.find(preset => preset.name === parameter.name);
                const parameterNameValue = selectedPreset?.key || SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;
                const contentOptions = selectedPreset?.contentOptions || [];
                const contentSelectValue = contentOptions.includes(parameter.value)
                  ? parameter.value
                  : SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;
                const usageSelectValue = SMART_CUSTOM_PARAMETER_USAGE_OPTIONS.includes(parameter.usage)
                  ? parameter.usage
                  : SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;
                const useCustomName = parameterNameValue === SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;
                const useCustomContent = contentSelectValue === SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;
                const useCustomUsage = usageSelectValue === SMART_CUSTOM_PARAMETER_CUSTOM_VALUE;

                return (
                  <div key={parameter.id} className="rounded-ui-md border-line border-border-line/10 bg-bg-base/42 p-3">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="rounded-full border-line border-emerald-300/18 bg-emerald-500/10 px-2 py-0.5 text-ui-micro font-black text-emerald-200">
                        参数 {index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeParameter(parameter.id)}
                        className="min-h-ui-control-xs rounded-ui-sm border-line border-rose-400/18 bg-rose-500/10 px-2 text-ui-micro font-bold text-rose-300 hover:bg-rose-500/16"
                      >
                        删除
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 lg:grid-cols-[180px_minmax(0,1fr)]">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-micro font-bold text-text-main/42">参数名称</span>
                        <select
                          value={parameterNameValue}
                          onChange={event => {
                            const nextPreset = SMART_CUSTOM_PARAMETER_PRESETS.find(preset => preset.key === event.target.value);
                            updateParameter(parameter.id, nextPreset ? {
                              name: nextPreset.name,
                              usage: nextPreset.defaultUsage,
                              value: nextPreset.contentOptions[0] || '',
                            } : {
                              name: '',
                              usage: '',
                              value: '',
                            });
                          }}
                          className={`${baseInputClass} min-h-ui-control-sm`}
                        >
                          {SMART_CUSTOM_PARAMETER_PRESETS.map(preset => (
                            <option key={preset.key} value={preset.key}>{preset.label}</option>
                          ))}
                          <option value={SMART_CUSTOM_PARAMETER_CUSTOM_VALUE}>自定义</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-micro font-bold text-text-main/42">使用方式</span>
                        <select
                          value={usageSelectValue}
                          onChange={event => updateParameter(parameter.id, {
                            usage: event.target.value === SMART_CUSTOM_PARAMETER_CUSTOM_VALUE ? '' : event.target.value,
                          })}
                          className={`${baseInputClass} min-h-ui-control-sm`}
                        >
                          {SMART_CUSTOM_PARAMETER_USAGE_OPTIONS.map(option => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                          <option value={SMART_CUSTOM_PARAMETER_CUSTOM_VALUE}>自定义</option>
                        </select>
                      </label>
                    </div>
                    {(useCustomName || useCustomUsage) ? (
                      <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-[180px_minmax(0,1fr)]">
                        {useCustomName ? (
                          <label className="flex flex-col gap-1.5">
                            <span className="text-ui-micro font-bold text-text-main/42">自定义名称</span>
                            <input
                              value={parameter.name}
                              onChange={event => updateParameter(parameter.id, { name: event.target.value })}
                              className={`${baseInputClass} min-h-ui-control-sm`}
                              placeholder="例如：镜头语言"
                            />
                          </label>
                        ) : <div />}
                        {useCustomUsage ? (
                          <label className="flex flex-col gap-1.5">
                            <span className="text-ui-micro font-bold text-text-main/42">自定义使用方式</span>
                            <input
                              value={parameter.usage}
                              onChange={event => updateParameter(parameter.id, { usage: event.target.value })}
                              className={`${baseInputClass} min-h-ui-control-sm`}
                              placeholder="例如：作为镜头构图硬性要求"
                            />
                          </label>
                        ) : <div />}
                      </div>
                    ) : null}
                    <label className="mt-2 flex flex-col gap-1.5">
                      <span className="text-ui-micro font-bold text-text-main/42">参数内容</span>
                      {selectedPreset ? (
                        <select
                          value={contentSelectValue}
                          onChange={event => updateParameter(parameter.id, {
                            value: event.target.value === SMART_CUSTOM_PARAMETER_CUSTOM_VALUE ? '' : event.target.value,
                          })}
                          className={`${baseInputClass} min-h-ui-control-sm`}
                        >
                          {contentOptions.map(option => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                          <option value={SMART_CUSTOM_PARAMETER_CUSTOM_VALUE}>自定义</option>
                        </select>
                      ) : null}
                      {useCustomContent ? (
                        <textarea
                          value={parameter.value}
                          onChange={event => updateParameter(parameter.id, { value: event.target.value })}
                          className={`${baseInputClass} min-h-[76px] resize-none leading-relaxed`}
                          placeholder="输入这项参数的具体内容"
                        />
                      ) : null}
                    </label>
                  </div>
                );
              })()
            ))}
          </div>
        )}
      </div>

      {item.promptMode === 'fixed' ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-ui-caption font-bold text-text-main/45">固定提示词</span>
          <textarea
            value={item.values.fixedPrompt || ''}
            onChange={event => onChange('fixedPrompt', event.target.value)}
            className={`${baseInputClass} min-h-[120px] resize-none leading-relaxed`}
            placeholder="可选。固定模式会以这里为基础，并追加自由参数。"
          />
        </label>
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="text-ui-caption font-bold text-text-main/45">AI 分析规则</span>
          <textarea
            value={item.values.aiInstruction || ''}
            onChange={event => onChange('aiInstruction', event.target.value)}
            className={`${baseInputClass} min-h-[120px] resize-none leading-relaxed`}
            placeholder="可选。AI 模式会结合自由参数和这里的规则生成最终提示词。"
          />
        </label>
      )}
    </div>
  );
}

export function SmartGenerationPanel({
  apiConfig,
  defaultTextModel,
  defaultImageModel,
  currentPromptText = '',
  onEnabledTemplateLabelsChange,
}: {
  apiConfig: ApiConfig;
  defaultTextModel: string;
  defaultImageModel: string;
  currentPromptText?: string;
  onEnabledTemplateLabelsChange?: (labels: string[]) => void;
}) {
  const imageModels = useMemo(() => parseModelList(apiConfig.imageModel), [apiConfig.imageModel]);
  const textModels = useMemo(() => parseModelList(apiConfig.textModel), [apiConfig.textModel]);
  const fallbackImageModel = emptyToFallback(defaultImageModel, imageModels[0] || '');
  const fallbackTextModel = emptyToFallback(defaultTextModel, textModels[0] || '');
  const [schemes, setSchemes] = useState<SmartGenerationScheme[]>(readSmartSchemes);
  const [activeSchemeId, setActiveSchemeId] = useState(() => readActiveSmartSchemeId() || schemes[0]?.id || '');
  const activeScheme = schemes.find(item => item.id === activeSchemeId) || schemes[0] || createEmptySmartScheme();
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [schemeMenuOpen, setSchemeMenuOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsNameDraft, setSaveAsNameDraft] = useState('');
  const hasMigratedLegacyReferencesRef = useRef(false);
  const presets = useMemo(() => buildPresetSmartTemplates(), []);
  const addOptions = useMemo(() => {
    const orderedTypes: SmartTemplateType[] = ['white', 'main', 'detail', 'poster', 'custom'];
    return orderedTypes
      .map(type => presets.find(preset => preset.type === type))
      .filter((preset): preset is SmartTemplatePreset => Boolean(preset));
  }, [presets]);

  const persistActiveScheme = (nextScheme: SmartGenerationScheme) => {
    const stamped = { ...nextScheme, updatedAt: new Date().toISOString() };
    const nextSchemes = updateSchemeList(schemes, stamped);
    setSchemes(nextSchemes);
    setActiveSchemeId(stamped.id);
    writeActiveSmartSchemeId(stamped.id);
  };

  const cleanupOrphanReferences = (nextSchemes: SmartGenerationScheme[]) => {
    if (!isTauri()) return;
    void cleanupSmartTemplateReferenceAssets(getSmartSchemeReferencePaths(nextSchemes)).catch(error => {
      console.warn('[Smart Reference Cleanup] 孤儿参考图清理失败:', error);
    });
  };

  useEffect(() => {
    if (!isTauri() || hasMigratedLegacyReferencesRef.current) return;
    void (async () => {
      let changed = false;
      const nextSchemes: SmartGenerationScheme[] = [];
      let failedCount = 0;
      for (const scheme of schemes) {
        const nextItems: SmartSchemeItem[] = [];
        for (const item of scheme.items) {
          let nextItem = { ...item };
          const personFile = !item.personReferenceImagePath && item.personReferenceImageSrc
            ? dataUrlToFile(item.personReferenceImageSrc, item.personReferenceImageName || `${item.id}-person-reference.jpg`)
            : null;
          if (personFile) {
            try {
              const saved = await saveSmartTemplateReferenceAsset({
                schemeId: scheme.id,
                itemId: item.id,
                kind: 'person',
                fileName: personFile.name,
                bytes: await fileToBytes(personFile),
              });
              nextItem = {
                ...nextItem,
                personReferenceImagePath: saved.filePath,
                personReferenceImageSrc: undefined,
                personReferenceImageName: item.personReferenceImageName || personFile.name,
              };
              changed = true;
            } catch (error) {
              failedCount += 1;
              console.warn('[Smart Reference Migration] 人物参考图迁移失败，保留旧 data URL:', error);
            }
          }
          const backgroundFile = !item.backgroundReferenceImagePath && item.backgroundReferenceImageSrc
            ? dataUrlToFile(item.backgroundReferenceImageSrc, item.backgroundReferenceImageName || `${item.id}-background-reference.jpg`)
            : null;
          if (backgroundFile) {
            try {
              const saved = await saveSmartTemplateReferenceAsset({
                schemeId: scheme.id,
                itemId: item.id,
                kind: 'background',
                fileName: backgroundFile.name,
                bytes: await fileToBytes(backgroundFile),
              });
              nextItem = {
                ...nextItem,
                backgroundReferenceImagePath: saved.filePath,
                backgroundReferenceImageSrc: undefined,
                backgroundReferenceImageName: item.backgroundReferenceImageName || backgroundFile.name,
              };
              changed = true;
            } catch (error) {
              failedCount += 1;
              console.warn('[Smart Reference Migration] 背景参考图迁移失败，保留旧 data URL:', error);
            }
          }
          nextItems.push(nextItem);
        }
        nextSchemes.push({ ...scheme, items: nextItems });
      }
      if (changed) {
        setSchemes(nextSchemes);
        writeSmartSchemes(nextSchemes);
      }
      cleanupOrphanReferences(changed ? nextSchemes : schemes);
      hasMigratedLegacyReferencesRef.current = true;
      if (failedCount > 0) {
        console.warn(`[Smart Reference Migration] ${failedCount} 张旧参考图迁移失败，将在下次启动后重试。`);
      }
    })().catch(error => {
      console.warn('[Smart Reference Migration] 旧参考图迁移失败:', error);
      cleanupOrphanReferences(schemes);
    });
  }, [schemes]);

  const updateItem = (itemId: string, patch: Partial<SmartSchemeItem>) => {
    persistActiveScheme({
      ...activeScheme,
      items: activeScheme.items.map(item => {
        if (item.id !== itemId) return item;
        const nextItem = { ...item, ...patch };
        if (nextItem.type === 'white') return { ...nextItem, promptMode: 'fixed' };
        if (nextItem.type === 'main') return { ...nextItem, promptMode: 'ai_composed' };
        if (nextItem.type === 'detail') return { ...nextItem, promptMode: 'ai_composed' };
        return nextItem;
      }),
    });
  };

  const addPreset = (preset: SmartTemplatePreset) => {
    const item = buildItemFromPreset(preset, fallbackTextModel, fallbackImageModel);
    persistActiveScheme({ ...activeScheme, items: [...activeScheme.items, item] });
    setExpandedItemId(null);
    setAddMenuOpen(false);
    setSchemeMenuOpen(false);
  };

  const deleteItem = (itemId: string) => {
    const nextScheme = { ...activeScheme, items: activeScheme.items.filter(item => item.id !== itemId) };
    const nextSchemes = schemes.map(scheme => scheme.id === nextScheme.id ? nextScheme : scheme);
    persistActiveScheme(nextScheme);
    if (isTauri()) {
      void deleteSmartTemplateReferenceAssets({ schemeId: activeScheme.id, itemId })
        .then(() => cleanupOrphanReferences(nextSchemes))
        .catch(error => console.warn('[Smart Reference Delete] 模板参考图删除失败:', error));
    }
    if (expandedItemId === itemId) setExpandedItemId(null);
  };

  const saveCurrentScheme = () => {
    persistActiveScheme(activeScheme);
    cleanupOrphanReferences(schemes.map(scheme => scheme.id === activeScheme.id ? activeScheme : scheme));
  };

  const openSaveAsDialog = () => {
    setSaveAsNameDraft(`${activeScheme.name || '当前方案'} 副本`);
    setSchemeMenuOpen(false);
    setSaveAsOpen(true);
  };

  const saveAsNewScheme = () => {
    const nextName = saveAsNameDraft.trim() || `${activeScheme.name || '当前方案'} 副本`;
    const nextSchemeId = `scheme_${Date.now().toString(36)}`;
    const rawNextScheme = {
      ...activeScheme,
      id: nextSchemeId,
      name: nextName,
      updatedAt: new Date().toISOString(),
    };
    void (async () => {
      const copied = await copySmartTemplateReferenceSchemeAssets({
        fromSchemeId: activeScheme.id,
        toSchemeId: nextSchemeId,
      });
      const nextScheme = remapCopiedReferencePaths(rawNextScheme, copied);
      const nextSchemes = [nextScheme, ...schemes];
      setSchemes(nextSchemes);
      writeSmartSchemes(nextSchemes);
      setActiveSchemeId(nextScheme.id);
      writeActiveSmartSchemeId(nextScheme.id);
      cleanupOrphanReferences(nextSchemes);
      setSaveAsOpen(false);
      setSaveAsNameDraft('');
    })().catch(error => {
      console.warn('[Smart Reference Copy] 方案参考图复制失败，方案未保存:', error);
      if (isTauri()) {
        void deleteSmartTemplateReferenceAssets({ schemeId: nextSchemeId })
          .catch(cleanupError => console.warn('[Smart Reference Copy] 清理失败方案参考图目录失败:', cleanupError));
      }
      alert('参考图复制失败，方案未保存，请稍后重试。');
    });
  };

  const deleteScheme = () => {
    if (schemes.length <= 1) {
      const empty = createEmptySmartScheme();
      setSchemes([empty]);
      writeSmartSchemes([empty]);
      setActiveSchemeId(empty.id);
      writeActiveSmartSchemeId(empty.id);
      setSchemeMenuOpen(false);
      void deleteSmartTemplateReferenceAssets({ schemeId: activeScheme.id })
        .then(() => cleanupOrphanReferences([empty]))
        .catch(error => console.warn('[Smart Reference Delete] 方案参考图删除失败:', error));
      return;
    }
    const nextSchemes = schemes.filter(item => item.id !== activeScheme.id);
    const nextActive = nextSchemes[0];
    setSchemes(nextSchemes);
    writeSmartSchemes(nextSchemes);
    setActiveSchemeId(nextActive.id);
    writeActiveSmartSchemeId(nextActive.id);
    setSchemeMenuOpen(false);
    setSaveAsOpen(false);
    if (isTauri()) {
      void deleteSmartTemplateReferenceAssets({ schemeId: activeScheme.id })
        .then(() => cleanupOrphanReferences(nextSchemes))
        .catch(error => console.warn('[Smart Reference Delete] 方案参考图删除失败:', error));
    }
  };

  const selectScheme = (id: string) => {
    const next = schemes.find(item => item.id === id);
    if (!next) return;
    setActiveSchemeId(id);
    writeActiveSmartSchemeId(id);
    setExpandedItemId(null);
    setSchemeMenuOpen(false);
  };

  const settingItem = activeScheme.items.find(item => item.id === expandedItemId) || null;
  const settingPreset = settingItem
    ? presets.find(candidate => candidate.source === settingItem.source && candidate.templateId === settingItem.templateId)
    : undefined;
  const settingFixedTemplate = settingPreset?.fixedTemplate;
  const settingPromptPreview = settingItem?.type === 'white'
    ? renderSmartBuiltinPrompt(settingItem, currentPromptText)
    : '';
  const settingSupportedAspectRatios = settingItem
    ? getSupportedAspectRatios(settingItem.imageModel)
    : [];
  const enabledTemplateLabels = activeScheme.items
    .filter(item => item.enabled)
    .map(item => item.title);

  useEffect(() => {
    onEnabledTemplateLabelsChange?.(enabledTemplateLabels);
  }, [enabledTemplateLabels.join('|'), onEnabledTemplateLabelsChange]);

  return (
    <div className="rounded-panel border-line border-primary/15 bg-bg-panel/50 p-4 2xl:p-5 shadow-panel transition-all" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="relative z-40 mb-4 flex flex-nowrap items-end gap-2 pb-1">
        <label className="flex w-[260px] shrink-0 flex-col gap-1.5">
          <span className="text-ui-micro font-bold text-text-main/42">选择方案</span>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAddMenuOpen(false);
                setSchemeMenuOpen(previous => !previous);
              }}
              className={`flex min-h-ui-control-md w-full items-center justify-between gap-3 rounded-ui-md border-line px-3 py-2 text-left transition-all ${schemeMenuOpen ? 'border-primary/38 bg-primary/10 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]' : 'border-border-line/15 bg-bg-input hover:border-primary/24 hover:bg-bg-input/80'}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-ui-caption font-black text-text-main/84">{activeScheme.name}</span>
              </span>
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm border-line border-border-line/12 bg-bg-base/55 text-ui-caption font-black text-text-main/55 transition-transform ${schemeMenuOpen ? 'rotate-180 text-primary' : ''}`}>
                ˅
              </span>
            </button>
            {schemeMenuOpen && (
              <div className="absolute left-0 top-[calc(100%+8px)] z-30 max-h-72 w-full overflow-y-auto rounded-ui-md border-line border-primary/22 bg-bg-panel p-2 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
                {schemes.map(scheme => {
                  const isActive = scheme.id === activeScheme.id;
                  return (
                    <button
                      key={scheme.id}
                      type="button"
                      onClick={() => selectScheme(scheme.id)}
                      className={`flex min-h-ui-control-md w-full items-center justify-between gap-3 rounded-ui-sm px-3 py-2 text-left transition-all ${isActive ? 'border-line border-emerald-400/24 bg-emerald-500/10 text-emerald-100' : 'text-text-main/68 hover:bg-primary/10 hover:text-text-main'}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-ui-caption font-black">{scheme.name}</span>
                      </span>
                      {isActive ? (
                        <span className="shrink-0 rounded-full border-line border-emerald-400/28 bg-emerald-500/12 px-2 py-0.5 text-ui-micro font-black text-emerald-300">当前</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </label>
        <div className="flex shrink-0 items-end gap-2">
          <button onClick={saveCurrentScheme} className="min-h-ui-control-md rounded-ui-md border-line border-emerald-400/25 bg-emerald-500/12 px-3 text-ui-caption font-bold text-emerald-300 hover:bg-emerald-500/18">保存</button>
          <button onClick={openSaveAsDialog} className="min-h-ui-control-md rounded-ui-md border-line border-secondary/25 bg-secondary/12 px-3 text-ui-caption font-bold text-secondary hover:bg-secondary/20">另存为</button>
          <button onClick={deleteScheme} className="min-h-ui-control-md rounded-ui-md border-line border-rose-400/20 bg-rose-500/10 px-3 text-ui-caption font-bold text-rose-300 hover:bg-rose-500/16">删除</button>
          <div className="relative">
            <button
              onClick={() => {
                setSchemeMenuOpen(false);
                setAddMenuOpen(previous => !previous);
              }}
              className="min-h-ui-control-md rounded-ui-md border-line border-primary/30 bg-primary/16 px-4 text-ui-caption 2xl:text-ui-label font-black text-primary hover:bg-primary/24 transition-all"
            >
              添加模板
            </button>
            {addMenuOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-30 w-56 rounded-ui-md border-line border-primary/25 bg-bg-panel p-2 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
                {addOptions.map(preset => (
                  <button
                    key={preset.id}
                    onClick={() => addPreset(preset)}
                    className="flex min-h-ui-control-md w-full items-center gap-3 rounded-ui-sm px-3 text-left text-ui-caption font-black text-text-main/72 transition-all hover:bg-primary/12 hover:text-primary"
                  >
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm border-line text-ui-micro ${typeToneClass[preset.type]}`}>
                      {preset.icon}
                    </span>
                    <span>{getSmartTemplateTypeLabel(preset.type)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {enabledTemplateLabels.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-ui-md border-line border-emerald-400/16 bg-emerald-500/[0.055] px-3 py-2">
          <span className="text-ui-micro font-black text-emerald-200">已启用模板</span>
          {enabledTemplateLabels.map((label, index) => (
            <span key={`${label}-${index}`} className="max-w-[220px] truncate rounded-full border-line border-emerald-300/18 bg-emerald-500/10 px-2.5 py-1 text-ui-micro font-bold text-emerald-100/82">
              {label}
            </span>
          ))}
        </div>
      )}

      {activeScheme.items.length === 0 ? (
        <div className="flex min-h-[180px] flex-col items-center justify-center rounded-ui-lg border-line border-dashed border-border-line/18 bg-bg-input/35 text-center">
          <div className="text-ui-body font-black text-text-main/56">当前方案还没有模板</div>
          <div className="mt-2 text-ui-caption text-text-main/38">添加主图、白底图、海报图、详情页或自定义模板后，可以保存方案并复用。</div>
        </div>
      ) : (
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}
        >
          {activeScheme.items.map(item => {
            const textModelLabel = item.type !== 'white' && (item.promptMode === 'ai_composed' || item.type === 'main' || item.type === 'detail' || item.type === 'poster')
              ? item.textModel || '未设置'
              : '固定内置提示词';
            return (
              <div key={item.id} className={`flex h-full min-h-[164px] flex-col rounded-ui-md border-line p-3 transition-all ${item.enabled ? 'border-emerald-400/22 bg-emerald-500/[0.07] hover:border-emerald-300/38' : 'border-border-line/10 bg-bg-input/26 opacity-72'}`}>
                <div className="flex items-start gap-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-ui-md border-line text-ui-label font-black ${typeToneClass[item.type]}`}>
                    {typeInitial[item.type]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-ui-caption font-black leading-tight text-text-main/88">{item.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full border-line px-2 py-0.5 text-ui-micro font-black ${typeToneClass[item.type]}`}>
                            {getSmartTemplateTypeLabel(item.type)}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => updateItem(item.id, { enabled: !item.enabled })}
                        className={`min-h-ui-control-sm shrink-0 rounded-full border-line px-2.5 text-ui-micro font-black transition-all ${item.enabled ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/22' : 'border-border-line/15 bg-bg-base text-text-main/35 hover:text-text-main/55'}`}
                      >
                        {item.enabled ? '已启用' : '已关闭'}
                      </button>
                    </div>
                    <div className="mt-2 grid min-h-[54px] grid-rows-3 gap-0.5 text-ui-micro font-bold leading-tight text-text-main/42">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0">图片比例</span>
                        <span className="min-w-0 truncate text-text-main/55">{item.aspectRatio || '未设置'}</span>
                        <span className="shrink-0 text-text-main/24">|</span>
                        <span className="shrink-0">图片分辨率</span>
                        <span className="min-w-0 truncate text-text-main/55">{item.resolution || '未设置'}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0">图片模型</span>
                        <span className="min-w-0 truncate text-text-main/48">{item.imageModel || '未设置'}</span>
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0">文字模型</span>
                        <span className="min-w-0 truncate text-text-main/48">{textModelLabel}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-auto flex gap-2 pt-3">
                  <button
                    onClick={() => setExpandedItemId(item.id)}
                    className="min-h-ui-control-sm flex-1 rounded-ui-md border-line border-primary/25 bg-primary/14 px-3 text-ui-caption font-black text-primary hover:bg-primary/22"
                  >
                    设置
                  </button>
                  <button onClick={() => deleteItem(item.id)} className="min-h-ui-control-sm rounded-ui-md border-line border-rose-400/20 bg-rose-500/10 px-3 text-ui-caption font-bold text-rose-300 hover:bg-rose-500/16">
                    删除模板
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {saveAsOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <button
            aria-label="关闭另存为"
            className="absolute inset-0 cursor-default bg-black/55"
            onClick={() => setSaveAsOpen(false)}
            tabIndex={-1}
          />
          <div className="relative z-10 w-full max-w-md rounded-panel border-line border-secondary/24 bg-bg-panel p-5 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
            <div className="text-ui-title-sm font-black text-text-main/88">另存为新方案</div>
            <label className="mt-4 flex flex-col gap-1.5">
              <span className="text-ui-micro font-bold text-text-main/42">方案名字</span>
              <input
                autoFocus
                value={saveAsNameDraft}
                onChange={event => setSaveAsNameDraft(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') saveAsNewScheme();
                  if (event.key === 'Escape') setSaveAsOpen(false);
                }}
                className="min-h-ui-control-md rounded-ui-md border-line border-border-line/15 bg-bg-input px-3 text-ui-caption font-black text-text-main outline-none focus:border-secondary/45"
                placeholder="输入新方案名字"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setSaveAsOpen(false)} className="min-h-ui-control-md rounded-ui-md border-line border-border-line/12 bg-bg-base/70 px-4 text-ui-caption font-bold text-text-main/55 hover:text-text-main">
                取消
              </button>
              <button onClick={saveAsNewScheme} className="min-h-ui-control-md rounded-ui-md border-line border-secondary/28 bg-secondary/14 px-4 text-ui-caption font-black text-secondary hover:bg-secondary/22">
                保存为新方案
              </button>
            </div>
          </div>
        </div>
      )}

      {settingItem && createPortal((
        <div className="fixed inset-0 z-[9999] overflow-y-auto overscroll-contain bg-black/60 px-3 py-6 sm:px-5 sm:py-8">
          <button
            aria-label="关闭模板设置"
            className="fixed inset-0 cursor-default"
            onClick={() => setExpandedItemId(null)}
            tabIndex={-1}
          />
          <div className="relative z-10 mx-auto flex min-h-full w-full max-w-5xl items-start justify-center">
          <div className="flex h-[min(820px,calc(100vh-48px))] min-h-[520px] w-full flex-col overflow-hidden rounded-panel border-line border-primary/22 bg-bg-panel shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
            <div className="shrink-0 border-b border-border-line/10 bg-bg-panel/92 px-4 py-3 sm:px-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-ui-md border-line px-2.5 py-1 text-ui-caption font-black ${typeToneClass[settingItem.type]}`}>
                      {getSmartTemplateTypeLabel(settingItem.type)}
                    </span>
                    <span className="text-ui-label font-bold text-text-main/42">模板设置</span>
                  </div>
                  <div className="mt-1 truncate text-ui-title-sm font-black text-text-main/88">{settingItem.title}</div>
                </div>
                <button onClick={() => setExpandedItemId(null)} className="min-h-ui-control-sm shrink-0 rounded-ui-md border-line border-border-line/12 bg-bg-base/70 px-3 text-ui-label font-bold text-text-main/55 hover:text-text-main">
                  关闭
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
                <div className="flex flex-col gap-3">
                  <div className="rounded-ui-md border-line border-border-line/10 bg-bg-base/28 p-3">
                    <div className="mb-3 text-ui-label font-black text-text-main/68">基础配置</div>
                    <div className="grid grid-cols-1 gap-3">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-caption font-bold text-text-main/42">模板名称</span>
                        <input
                          value={settingItem.title}
                          onChange={event => updateItem(settingItem.id, { title: event.target.value })}
                          className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 text-ui-label font-black text-text-main outline-none focus:border-primary/40"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5">
                        <span className="text-ui-caption font-bold text-text-main/42">图片模型</span>
                        <select
                          value={settingItem.imageModel}
                          onChange={event => {
                            const nextImageModel = event.target.value;
                            const nextAspectRatios = getSupportedAspectRatios(nextImageModel);
                            updateItem(settingItem.id, {
                              imageModel: nextImageModel,
                              aspectRatio: nextAspectRatios.includes(settingItem.aspectRatio)
                                ? settingItem.aspectRatio
                                : nextAspectRatios[0] || settingItem.aspectRatio,
                            });
                          }}
                          className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 text-ui-label text-text-main outline-none focus:border-primary/40"
                        >
                          {[settingItem.imageModel, ...imageModels].filter(Boolean).filter((value, index, array) => array.indexOf(value) === index).map(model => <option key={model} value={model}>{model}</option>)}
                        </select>
                      </label>
                      {settingItem.type !== 'white' && (settingItem.promptMode === 'ai_composed' || settingItem.type === 'main' || settingItem.type === 'detail' || settingItem.type === 'poster') && (
                        <label className="flex flex-col gap-1.5">
                          <span className="text-ui-caption font-bold text-text-main/42">文字模型</span>
                          <select value={settingItem.textModel} onChange={event => updateItem(settingItem.id, { textModel: event.target.value })} className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 text-ui-label text-text-main outline-none focus:border-primary/40">
                            {[settingItem.textModel, ...textModels].filter(Boolean).filter((value, index, array) => array.indexOf(value) === index).map(model => <option key={model} value={model}>{model}</option>)}
                          </select>
                        </label>
                      )}
                      {settingItem.type !== 'white' && settingItem.type !== 'main' && settingItem.type !== 'detail' && settingItem.type !== 'poster' && (
                        <label className="flex flex-col gap-1.5">
                          <span className="text-ui-caption font-bold text-text-main/42">提示词模式</span>
                          <select value={settingItem.promptMode} onChange={event => updateItem(settingItem.id, { promptMode: event.target.value as SmartPromptMode })} className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-3 text-ui-label text-text-main outline-none focus:border-primary/40">
                            <option value="fixed">不使用 AI 模型</option>
                            <option value="ai_composed">使用 AI 模型</option>
                          </select>
                        </label>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1.5">
                          <span className="text-ui-caption font-bold text-text-main/42">比例</span>
                          <select value={settingItem.aspectRatio} onChange={event => updateItem(settingItem.id, { aspectRatio: event.target.value })} className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-2 text-ui-label text-text-main outline-none focus:border-primary/40">
                            {settingSupportedAspectRatios.map(ratio => <option key={ratio} value={ratio}>{ratio}</option>)}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5">
                          <span className="text-ui-caption font-bold text-text-main/42">分辨率</span>
                          <select value={settingItem.resolution} onChange={event => updateItem(settingItem.id, { resolution: event.target.value })} className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-base/65 px-2 text-ui-label text-text-main outline-none focus:border-primary/40">
                            {RESOLUTIONS.map(resolution => <option key={resolution} value={resolution}>{resolution}</option>)}
                          </select>
                        </label>
                      </div>
                    </div>
                  </div>
                  {settingItem.source === 'custom' && (
                    <div className="rounded-ui-md border-line border-emerald-400/15 bg-emerald-500/8 p-3 text-ui-label leading-relaxed text-emerald-100/70">
                      自定义模板会保留自己的模板内容；这里先配置模型、比例、分辨率和提示词模式。
                    </div>
                  )}
                </div>
                <div className="min-w-0 rounded-ui-md border-line border-border-line/10 bg-bg-base/24 p-3">
                  <div className="mb-3 text-ui-label font-black text-text-main/68">参数配置</div>
                  {settingItem.type === 'custom' ? (
                    <>
                      <SmartCommonReferenceFields
                        item={settingItem}
                        onChange={(key, value) => updateItem(settingItem.id, { values: { ...settingItem.values, [key]: value } })}
                      />
                      <CustomParametersControl
                        item={settingItem}
                        onChange={(key, value) => updateItem(settingItem.id, { values: { ...settingItem.values, [key]: value } })}
                      />
                    </>
                  ) : settingFixedTemplate && settingFixedTemplate.fields.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {settingFixedTemplate.fields.map(field => (
                        <TemplateFieldControl
                          key={field.key}
                          field={field}
                          item={settingItem}
                          template={settingFixedTemplate}
                          onChange={(key, value) => updateItem(settingItem.id, { values: { ...settingItem.values, [key]: value } })}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-ui-md border-line border-dashed border-border-line/12 bg-bg-input/28 px-3 py-4 text-ui-label text-text-main/42">
                      当前模板没有额外参数。
                    </div>
                  )}
                  <SmartTemplateReferenceControls
                    schemeId={activeScheme.id}
                    item={settingItem}
                    onChange={(patch) => updateItem(settingItem.id, patch)}
                  />
                  {settingPromptPreview && (
                    <label className="mt-4 flex flex-col gap-1.5">
                      <span className="text-ui-caption font-bold text-text-main/42">
                        固定提示词预览
                      </span>
                      <textarea
                        value={settingPromptPreview}
                        readOnly
                        className="min-h-[180px] resize-none rounded-ui-md border-line border-border-line/12 bg-bg-base/45 px-3 py-2 text-ui-label leading-relaxed text-text-main/62 outline-none"
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            <div className="shrink-0 border-t border-border-line/10 bg-bg-panel/92 px-4 py-3 sm:px-5">
              <div className="flex justify-end">
                <button onClick={() => setExpandedItemId(null)} className="min-h-ui-control-md rounded-ui-md border-line border-primary/25 bg-primary/14 px-5 text-ui-label font-black text-primary hover:bg-primary/22">
                  完成
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      ), document.body)}

      {addMenuOpen && (
        <button
          aria-label="关闭添加模板菜单"
          className="fixed inset-0 z-20 cursor-default bg-transparent"
          onClick={() => setAddMenuOpen(false)}
          tabIndex={-1}
        />
      )}

      {schemeMenuOpen && (
        <button
          aria-label="关闭方案菜单"
          className="fixed inset-0 z-20 cursor-default bg-transparent"
          onClick={() => setSchemeMenuOpen(false)}
          tabIndex={-1}
        />
      )}
    </div>
  );
}
