// SettingsModal: independent text/image/video connections

import { useMemo, useState } from 'react';
import { DEFAULT_VIDEO_MATERIAL_MODEL } from '../../config/runtime';
import type { ApiConfig } from '../../types';
import { buildChaojizhitiEndpoint } from '../../utils/chaojizhiti-endpoint';
import { filterModelsForField, normalizeModelsForField } from '../../utils/model-routing';
import ArkSeedanceSettingsSection from './ArkSeedanceSettingsSection';

export type ModelSettingsTab = 'image' | 'video';

interface SettingsModalProps {
  isOpen: boolean;
  apiConfig: ApiConfig;
  isWebDemo?: boolean;
  initialTab?: ModelSettingsTab;
  onClose: () => void;
  onConfigChange: (config: ApiConfig) => void;
}

const MODEL_FIELDS = [
  { key: 'textModel' as const, title: '文字模型', color: 'text-primary', bg: 'bg-primary', border: 'focus:border-primary', shadow: 'focus:shadow-[0_0_10px_rgba(var(--color-primary)/0.3)]', placeholder: 'gpt-4o, claude-4-sonnet' },
  { key: 'imageModel' as const, title: '图片模型', color: 'text-secondary', bg: 'bg-secondary', border: 'focus:border-secondary', shadow: 'focus:shadow-[0_0_10px_rgba(var(--color-secondary)/0.3)]', placeholder: 'gpt-image-1, dall-e-3' },
  { key: 'videoModel' as const, title: '视频模型', color: 'text-tertiary', bg: 'bg-tertiary', border: 'focus:border-tertiary', shadow: 'focus:shadow-[0_0_10px_rgba(var(--color-tertiary)/0.3)]', placeholder: 'sora, runway-gen3' },
];

const asRecord = (value: unknown): Record<string, unknown> | null => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
);

type ModelFieldKey = (typeof MODEL_FIELDS)[number]['key'];

const parseModelCsv = (value: string) =>
  value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

const buildModelsEndpointCandidates = (endpoint: string) => {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  if (!trimmed) return [] as string[];

  const candidates = new Set<string>();

  if (trimmed.endsWith('/models')) {
    candidates.add(trimmed);
  }

  if (trimmed.endsWith('/chat/completions')) {
    const base = trimmed.slice(0, -'/chat/completions'.length);
    candidates.add(`${base}/models`);
    if (!base.endsWith('/v1')) {
      candidates.add(`${base}/v1/models`);
    }
  } else {
    candidates.add(`${trimmed}/models`);
    if (!trimmed.endsWith('/v1')) {
      candidates.add(`${trimmed}/v1/models`);
    }
  }

  return Array.from(candidates);
};

export default function SettingsModal({ isOpen, apiConfig, isWebDemo = false, initialTab = 'image', onClose, onConfigChange }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<ModelSettingsTab>(initialTab);
  const [pickerField, setPickerField] = useState<ModelFieldKey | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [modelSearch, setModelSearch] = useState('');
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelFetchError, setModelFetchError] = useState('');

  const filteredModels = useMemo(() => {
    const keyword = modelSearch.trim().toLowerCase();
    if (!keyword) return availableModels;
    return availableModels.filter(model => model.toLowerCase().includes(keyword));
  }, [availableModels, modelSearch]);

  if (!isOpen) return null;

  const update = (field: keyof ApiConfig, value: string) => {
    onConfigChange({ ...apiConfig, [field]: value });
  };

  const isVideoMaterialConfigured = Boolean(
    apiConfig.videoMaterialApiKey.trim()
      && apiConfig.videoMaterialModel.trim()
  );

  const closePicker = () => {
    setPickerField(null);
    setModelSearch('');
    setModelFetchError('');
  };

  const toggleModelSelection = (model: string) => {
    setSelectedModels(prev =>
      prev.includes(model)
        ? prev.filter(item => item !== model)
        : [...prev, model]
    );
  };

  const handleFetchModels = async (field: ModelFieldKey) => {
    const isVideoField = field === 'videoModel';
    const isImageField = field === 'imageModel';
    const endpoint = isVideoField
      ? apiConfig.videoEndpoint
      : isImageField
        ? apiConfig.imageEndpoint
        : apiConfig.endpoint;
    const apiKey = isVideoField
      ? apiConfig.videoApiKey
      : isImageField
        ? apiConfig.imageApiKey
        : apiConfig.apiKey;
    const endpointCandidates = buildModelsEndpointCandidates(buildChaojizhitiEndpoint(endpoint));
    if (endpointCandidates.length === 0 || !apiKey.trim()) {
      setModelFetchError(`请先填写有效的${isVideoField ? '视频' : isImageField ? '图片' : '文字'} API 地址和 Key。`);
      setAvailableModels([]);
      setSelectedModels(normalizeModelsForField(parseModelCsv(apiConfig[field]), field));
      setPickerField(field);
      return;
    }

    setPickerField(field);
    setSelectedModels(normalizeModelsForField(parseModelCsv(apiConfig[field]), field));
    setModelSearch('');
    setModelFetchError('');
    setIsLoadingModels(true);

    try {
      let resolvedModels: string[] = [];
      let lastError = '';

      for (const modelsEndpoint of endpointCandidates) {
        try {
          const res = await fetch(modelsEndpoint, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
          });

          const responseText = await res.text();

          if (!res.ok) {
            lastError = `获取模型失败 ${res.status}: ${responseText || res.statusText}`;
            continue;
          }

          const trimmedText = responseText.trim();
          if (trimmedText.startsWith('<!doctype') || trimmedText.startsWith('<html')) {
            lastError = `模型接口 ${modelsEndpoint} 返回了 HTML 页面，不是 JSON 模型列表。`;
            continue;
          }

          let data: unknown;
          try {
            data = JSON.parse(trimmedText);
          } catch {
            lastError = `模型接口 ${modelsEndpoint} 返回的不是有效 JSON。`;
            continue;
          }

          const payload = asRecord(data);
          const rawModels = Array.isArray(payload?.data)
            ? payload.data
            : Array.isArray(payload?.models)
              ? payload.models
              : [];

          const modelNames: string[] = rawModels
            .map((item: unknown) => {
              if (typeof item === 'string') return item;
              const record = asRecord(item);
              return record?.id || record?.name || record?.model || '';
            })
            .map((item: unknown) => typeof item === 'string' ? item.trim() : '')
            .filter((item: string): item is string => Boolean(item));

          resolvedModels = filterModelsForField(
            Array.from(new Set<string>(modelNames)).sort((a, b) => a.localeCompare(b)),
            field,
          );
          if (resolvedModels.length > 0) {
            break;
          }

          lastError = `接口 ${modelsEndpoint} 已返回响应，但没有解析到可用模型列表。`;
        } catch (error) {
          lastError = error instanceof Error ? error.message : `请求 ${modelsEndpoint} 失败。`;
        }
      }

      setAvailableModels(resolvedModels);
      if (resolvedModels.length === 0) {
        setModelFetchError(lastError || '未能从任何候选模型接口获取到模型列表。');
      }
    } catch (error) {
      setAvailableModels([]);
      setModelFetchError(error instanceof Error ? error.message : '获取模型失败，请检查接口配置。');
    } finally {
      setIsLoadingModels(false);
    }
  };

  const handleSaveSelectedModels = () => {
    if (!pickerField) return;
    if (selectedModels.length === 0) {
      setModelFetchError('至少保留 1 个模型，否则生成时没有可用模型。');
      return;
    }
    update(pickerField, selectedModels.join(', '));
    closePicker();
  };

  return (
    <div className="fixed inset-0 z-[200] bg-bg-base/80 backdrop-blur-md flex items-center justify-center overflow-y-auto p-2 sm:p-4 transition-all">
      <div role="dialog" aria-modal="true" aria-labelledby="model-settings-title" className="relative flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-full max-w-4xl min-w-0 flex-col overflow-hidden rounded-panel border-line border-border-line/30 bg-bg-panel font-sans shadow-[0_30px_100px_rgba(0,0,0,0.8)] transition-all transform animate-[pop_0.3s_ease-out] sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)]">
        {/* Header */}
        <div className="relative flex shrink-0 items-center justify-between overflow-hidden border-b-line border-border-line/10 bg-bg-input/50 px-4 py-3 sm:px-5">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary via-tertiary to-secondary"></div>
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <h3 id="model-settings-title" className="text-base font-black tracking-widest text-text-main sm:text-lg">模型配置</h3>
          </div>
          <button type="button" aria-label="关闭模型配置" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border-line border-transparent bg-border-line/10 text-text-main/50 transition-colors hover:border-red-400 hover:bg-red-500 hover:text-white">
            ✕
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 border-b-line border-border-line/10 bg-bg-input/30 px-3 py-2 sm:px-4" role="tablist" aria-label="模型配置分类">
          {([
            { id: 'image' as const, label: '图片生成', desc: '文字分析与图片模型' },
            { id: 'video' as const, label: '视频生成', desc: '视频模型与云端素材' },
          ]).map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-0 rounded-btn border-line px-3 py-2 text-left transition-colors ${activeTab === tab.id ? 'border-primary/35 bg-primary/10 text-primary' : 'border-border-line/15 bg-bg-panel/40 text-text-main/45 hover:text-text-main/70'}`}
            >
              <span className="block text-xs font-black tracking-widest">{tab.label}</span>
              <span className="mt-0.5 block truncate text-[9px] text-current opacity-65 sm:text-[10px]">{tab.desc}</span>
            </button>
          ))}
        </div>
        
        {/* Content */}
        <div
          key={activeTab}
          role="tabpanel"
          aria-label={`${activeTab === 'video' ? '视频生成' : '图片生成'}设置`}
          tabIndex={0}
          className="custom-scrollbar min-h-0 flex-1 touch-pan-y overflow-x-hidden overflow-y-scroll overscroll-contain p-3 pr-2 focus:outline-none sm:p-4 sm:pr-3"
          style={{ scrollbarGutter: 'stable' }}
        >
          <div className="min-h-max space-y-3 pb-1">
          {isWebDemo && (
            <div className="flex flex-col gap-2 rounded-panel border-line border-secondary/20 bg-secondary/5 p-3 text-secondary/80 shadow-btn">
              <div className="text-[10px] 2xl:text-xs font-mono tracking-widest uppercase">Web 演示预设</div>
              <div className="text-[9px] 2xl:text-[10px] leading-relaxed text-text-main/55">
                当前 Web 构建已预置默认端点、模型和 Key。内部测试可直接使用；如果要更换配置，仍可在这里修改，修改结果会保存在当前浏览器本地。
              </div>
            </div>
          )}

          {/* Independent text API connection */}
          <div className={`${activeTab === 'image' ? 'flex' : 'hidden'} relative min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-border-line/10 bg-bg-panel/50 p-3 shadow-btn transition-colors sm:p-4`}>
            <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary opacity-80 z-10"></div>
            <h4 className="mb-1 flex items-center gap-2 text-xs font-bold tracking-widest text-text-main/80">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse shadow-btn"></span> 文字模型 · 独立连接
            </h4>
            <div className="grid min-w-0 grid-cols-1 gap-3 pl-2 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor="text-api-endpoint" className="text-[9px] 2xl:text-[10px] font-bold text-text-main/60 tracking-widest uppercase">文字 API 地址</label>
                <input 
                  type="text" 
                  id="text-api-endpoint"
                  value={apiConfig.endpoint}
                  onChange={e => update('endpoint', e.target.value)}
                  aria-invalid={Boolean(apiConfig.endpoint.trim() && !buildChaojizhitiEndpoint(apiConfig.endpoint))}
                  className="w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-primary focus:shadow-[0_0_10px_rgba(var(--color-primary)/0.3)] transition-all"
                  placeholder="https://api.example.com/v1"
                />
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-[9px] 2xl:text-[10px] font-bold text-text-main/60 tracking-widest uppercase">文字 API Key</label>
                <input 
                  type="password" 
                  value={apiConfig.apiKey}
                  onChange={e => update('apiKey', e.target.value)}
                  className="w-full bg-bg-input/40 border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-primary focus:shadow-[0_0_10px_rgba(var(--color-primary)/0.3)] transition-all"
                  placeholder="sk-xxxxxxxxxxxxxxxx"
                  autoComplete="new-password"
                />
              </div>
            </div>
          </div>

          {/* Independent image API connection */}
          <div className={`${activeTab === 'image' ? 'flex' : 'hidden'} relative min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-secondary/20 bg-secondary/5 p-3 shadow-btn transition-colors sm:p-4`}>
            <div className="absolute bottom-0 left-0 top-0 z-10 w-1.5 bg-secondary opacity-90"></div>
            <div className="pl-2">
              <h4 className="flex items-center gap-2 text-xs font-bold tracking-widest text-secondary">
                <span className="h-2 w-2 rounded-full bg-secondary"></span> 图片模型 · 独立连接
              </h4>
              <p className="mt-1 text-[9px] leading-4 text-text-main/45 sm:text-[10px]">
                选择图片模型后，所有图片生成只使用这里的站点和 Key，不再误用文字模型端点。
              </p>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 pl-2 md:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-text-main/60 2xl:text-[10px]">图片 API 地址</span>
                <input
                  type="text"
                  value={apiConfig.imageEndpoint}
                  onChange={event => update('imageEndpoint', event.target.value)}
                  aria-invalid={Boolean(apiConfig.imageEndpoint.trim() && !buildChaojizhitiEndpoint(apiConfig.imageEndpoint))}
                  className="w-full rounded-btn border-line border-border-line/30 bg-bg-input p-2.5 font-mono text-[10px] text-text-main outline-none transition-all focus:border-secondary 2xl:p-3 2xl:text-xs"
                  placeholder="https://api.example.com/v1"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-text-main/60 2xl:text-[10px]">图片 API Key</span>
                <input
                  type="password"
                  value={apiConfig.imageApiKey}
                  onChange={event => update('imageApiKey', event.target.value)}
                  className="w-full rounded-btn border-line border-border-line/30 bg-bg-input p-2.5 font-mono text-[10px] text-text-main outline-none transition-all focus:border-secondary 2xl:p-3 2xl:text-xs"
                  placeholder="输入图片服务专用 Key"
                  autoComplete="new-password"
                />
              </label>
            </div>
          </div>

          {/* Text/image model names */}
          <div className={`${activeTab === 'image' ? 'grid' : 'hidden'} min-w-0 grid-cols-1 gap-3 md:grid-cols-2`}>
          {MODEL_FIELDS.filter(field => field.key !== 'videoModel').map((field) => (
            <div key={field.key} className="group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-border-line/10 bg-bg-panel/50 p-3 shadow-btn transition-colors sm:p-4">
              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${field.bg} opacity-80 z-10`}></div>
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h4 className={`${field.color} flex min-w-0 items-center gap-2 text-xs font-bold tracking-widest`}>
                  <span className={`w-2 h-2 rounded-full ${field.bg} animate-pulse`}></span> {field.title}
                </h4>
                <button
                  type="button"
                  onClick={() => void handleFetchModels(field.key)}
                  className={`shrink-0 rounded-btn border-line border-border-line/20 bg-bg-input px-2.5 py-1.5 text-[10px] font-bold tracking-widest text-text-main/65 hover:text-white ${field.border.replace('focus:', 'hover:')} transition-colors`}
                >
                  获取模型
                </button>
              </div>
              <div className="pl-2">
                <input 
                  type="text" 
                  value={apiConfig[field.key]}
                  onChange={e => update(field.key, e.target.value)}
                  className={`w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none ${field.border} ${field.shadow} transition-all`}
                  placeholder={field.placeholder}
                />
              </div>
            </div>
          ))}
          </div>

          {/* Independent video provider */}
          <div className={`${activeTab === 'video' ? 'flex' : 'hidden'} relative min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-tertiary/25 bg-tertiary/5 p-3 shadow-btn transition-colors sm:p-4`}>
            <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-tertiary opacity-90 z-10"></div>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pl-2">
              <div className="min-w-0 flex-1">
                <h4 className="flex items-center gap-2 text-xs font-bold tracking-widest text-tertiary">
                  <span className="w-2 h-2 rounded-full bg-tertiary"></span> 视频模型 · 独立连接
                </h4>
              </div>
              <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-bold ${apiConfig.videoEndpoint.trim() && apiConfig.videoApiKey.trim() && apiConfig.videoModel.trim() ? 'border-green-400/25 bg-green-500/10 text-green-300' : 'border-yellow-400/25 bg-yellow-400/10 text-yellow-300'}`}>
                {apiConfig.videoEndpoint.trim() && apiConfig.videoApiKey.trim() && apiConfig.videoModel.trim() ? '已配置' : '待配置'}
              </span>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 pl-2 md:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] 2xl:text-[10px] font-bold text-text-main/60 tracking-widest uppercase">视频 API 端点</span>
                <input
                  type="url"
                  value={apiConfig.videoEndpoint}
                  onChange={event => update('videoEndpoint', event.target.value)}
                  className="w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-tertiary transition-all"
                  placeholder="https://example.com/video/tasks"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] 2xl:text-[10px] font-bold text-text-main/60 tracking-widest uppercase">视频 API Key</span>
                <input
                  type="password"
                  value={apiConfig.videoApiKey}
                  onChange={event => update('videoApiKey', event.target.value)}
                  className="w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-tertiary transition-all"
                  placeholder="输入视频服务专用 Key"
                  autoComplete="new-password"
                />
              </label>
              <div className="flex min-w-0 flex-col gap-2 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[9px] 2xl:text-[10px] font-bold text-text-main/60 tracking-widest uppercase">视频模型名</span>
                  <button
                    type="button"
                    onClick={() => void handleFetchModels('videoModel')}
                    className="shrink-0 px-3 py-1.5 rounded-btn border-line border-tertiary/25 bg-bg-input text-[10px] font-bold text-tertiary hover:bg-tertiary/10 transition-colors"
                  >
                    获取模型
                  </button>
                </div>
                <input
                  type="text"
                  value={apiConfig.videoModel}
                  onChange={event => update('videoModel', event.target.value)}
                  className="w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 2xl:p-3 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-tertiary transition-all"
                  placeholder="cinema-generate-2.0"
                />
              </div>
            </div>
          </div>

          {/* Independent HappyHorse video-material provider */}
          <div className={`${activeTab === 'video' ? 'flex' : 'hidden'} relative min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-yellow-400/25 bg-yellow-400/5 p-3 shadow-btn transition-colors sm:p-4`}>
            <div className="absolute bottom-0 left-0 top-0 z-10 w-1.5 bg-yellow-400 opacity-90"></div>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pl-2">
              <div className="min-w-0 flex-1">
                <h4 className="flex items-center gap-2 text-xs font-bold tracking-widest text-yellow-300">
                  <span className="h-2 w-2 rounded-full bg-yellow-400"></span> 视频素材生成配置
                </h4>
                <p className="mt-1 text-[9px] leading-4 text-text-main/45 sm:text-[10px]">
                  HappyHorse 配置素材生成 API Key 和模型名。
                </p>
              </div>
              <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-bold ${isVideoMaterialConfigured ? 'border-green-400/25 bg-green-500/10 text-green-300' : 'border-yellow-400/25 bg-yellow-400/10 text-yellow-300'}`}>
                {isVideoMaterialConfigured ? '已配置' : '待配置'}
              </span>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 pl-2 md:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-text-main/60 2xl:text-[10px]">素材生成 API Key</span>
                <input
                  type="password"
                  value={apiConfig.videoMaterialApiKey}
                  onChange={event => update('videoMaterialApiKey', event.target.value)}
                  className="w-full rounded-btn border-line border-border-line/30 bg-bg-input p-2.5 font-mono text-[10px] text-text-main outline-none transition-all focus:border-yellow-400 2xl:p-3 2xl:text-xs"
                  placeholder="输入 HappyHorse 服务专用 Key"
                  autoComplete="new-password"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-text-main/60 2xl:text-[10px]">素材生成模型名</span>
                <input
                  type="text"
                  value={apiConfig.videoMaterialModel}
                  onChange={event => update('videoMaterialModel', event.target.value)}
                  className="w-full rounded-btn border-line border-border-line/30 bg-bg-input p-2.5 font-mono text-[10px] text-text-main outline-none transition-all focus:border-yellow-400 2xl:p-3 2xl:text-xs"
                  placeholder={DEFAULT_VIDEO_MATERIAL_MODEL}
                />
              </label>
            </div>
          </div>

          {activeTab === 'video' && <ArkSeedanceSettingsSection />}
          </div>
        </div>

        {pickerField && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-bg-base/80 p-2 backdrop-blur-sm sm:p-4">
            <div className="flex max-h-full w-full max-w-2xl min-w-0 flex-col overflow-hidden rounded-panel border-line border-border-line/20 bg-bg-panel shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
              <div className="flex shrink-0 items-center justify-between border-b-line border-border-line/10 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 flex-col gap-1 pr-3">
                  <div className="text-sm 2xl:text-base font-black tracking-widest text-text-main">
                    选择{MODEL_FIELDS.find(field => field.key === pickerField)?.title}
                  </div>
                  <div className="text-[10px] 2xl:text-xs text-text-main/45 font-mono">
                    从当前 API 端点拉取模型列表，多选后保存回填到输入框。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePicker}
                  className="w-8 h-8 rounded-btn bg-border-line/10 text-text-main/50 hover:bg-red-500 hover:text-white transition-colors"
                >
                  ✕
                </button>
              </div>

              <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
                <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <label className="text-[10px] font-bold text-text-main/60 tracking-widest uppercase">模型接口</label>
                    <input
                      type="text"
                      value={pickerField === 'videoModel'
                        ? (apiConfig.videoEndpoint || '未填写视频 API 端点')
                        : pickerField === 'imageModel'
                          ? (apiConfig.imageEndpoint || '未填写图片 API 地址')
                          : (apiConfig.endpoint || '未填写文字 API 地址')}
                      readOnly
                      className="w-full bg-bg-input/60 border-line border-border-line/20 rounded-btn p-2.5 text-text-main/60 font-mono text-[10px] 2xl:text-xs outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label className="text-[10px] font-bold text-text-main/60 tracking-widest uppercase">搜索模型</label>
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="输入模型名筛选..."
                      className="w-full bg-bg-input border-line border-border-line/30 rounded-btn p-2.5 text-text-main font-mono text-[10px] 2xl:text-xs outline-none focus:border-primary transition-all"
                    />
                  </div>
                </div>

                {isLoadingModels && (
                  <div className="rounded-btn border-line border-secondary/20 bg-secondary/5 px-3 py-3 text-[11px] font-mono text-secondary">
                    正在获取模型列表...
                  </div>
                )}

                {modelFetchError && (
                  <div className="rounded-btn border-line border-red-500/20 bg-red-500/10 px-3 py-3 text-[11px] font-mono text-red-400">
                    {modelFetchError}
                  </div>
                )}

                <div className="rounded-panel border-line border-border-line/10 bg-bg-input/30 overflow-hidden">
                  <div className="px-4 py-3 border-b-line border-border-line/10 flex items-center justify-between text-[10px] 2xl:text-xs font-mono text-text-main/50">
                    <span>可选模型 {filteredModels.length} 个</span>
                    <span>已选 {selectedModels.length} 个</span>
                  </div>
                  <div className="max-h-[320px] overflow-y-auto custom-scrollbar p-2 flex flex-col gap-1">
                    {!isLoadingModels && filteredModels.length === 0 && (
                      <div className="px-3 py-8 text-center text-[11px] font-mono text-text-main/35">
                        没有可选模型
                      </div>
                    )}
                    {filteredModels.map((model) => {
                      const checked = selectedModels.includes(model);
                      return (
                        <label
                          key={model}
                          className={`flex items-center gap-3 px-3 py-2 rounded-btn cursor-pointer transition-colors ${checked ? 'bg-primary/10 border-line border-primary/20' : 'hover:bg-white/5 border-line border-transparent'}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleModelSelection(model)}
                            className="accent-[var(--color-primary)]"
                          />
                          <span className="text-[11px] 2xl:text-xs font-mono text-text-main break-all">
                            {model}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t-line border-border-line/10 bg-bg-input/60 px-4 py-3 sm:px-5">
                <button
                  type="button"
                  onClick={closePicker}
                  className="px-6 py-2.5 rounded-btn text-text-main/70 hover:text-text-main hover:bg-white/10 transition-colors text-xs font-bold tracking-widest"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveSelectedModels}
                  className="px-8 py-2.5 rounded-btn bg-primary text-white shadow-[0_0_20px_rgba(var(--color-primary)/0.35)] hover:opacity-90 transition-all text-xs font-bold tracking-widest"
                >
                  保存已选模型
                </button>
              </div>
            </div>
          </div>
        )}
        
        {/* Footer */}
        <div className="flex shrink-0 justify-end gap-2 border-t-line border-border-line/10 bg-bg-input/80 px-4 py-3 sm:px-5">
          <button type="button" onClick={onClose} className="rounded-btn border border-transparent px-5 py-2 text-xs font-bold tracking-widest text-text-main/70 transition-colors hover:bg-white/10 hover:text-text-main">取消</button>
          <button type="button" onClick={onClose} className="rounded-btn bg-primary px-7 py-2 text-xs font-bold tracking-widest text-white shadow-[0_0_20px_rgba(var(--color-primary)/0.6)] transition-all hover:opacity-90">保存</button>
        </div>
      </div>
    </div>
  );
}
