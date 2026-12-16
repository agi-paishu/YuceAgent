import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_RUNTIME_CONFIG } from '../../config/runtime';
import type { ApiConfig } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { callTextViaProxy } from '../../utils/api';
import { buildChaojizhitiEndpoint } from '../../utils/chaojizhiti-endpoint';
import { runBackendTextGeneration } from '../../utils/tauri-bridge';
import {
  AI_PROP_LIBRARY_CHANGED_EVENT,
  AI_PROP_SELECT_ASSET_EVENT,
  AI_PROP_STORAGE_KEY,
  buildAiPropGenerationPrompt,
  createGeneratedPropAssetFromModelText,
  readGeneratedPropsFromStorage,
  requestAddGeneratedPropToScene,
  type AiPropAssetEventPayload,
  type AiPropChatMessage,
  writeGeneratedPropsToStorage,
} from './engine/ai-prop-generator';
import { buildGeneratedPropObject, exportGeneratedPropToGlbBlob } from './engine/procedural-props';
import type { GeneratedReferencePropAsset } from './types';

const API_CONFIG_STORAGE_KEY = 'guanghe_api_config';
const SELECTED_MODELS_STORAGE_KEY = 'guanghe_selected_models';

type DialogMessage = AiPropChatMessage & {
  id: string;
};

const createMessageId = () => `ai-prop-window-message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const createInitialMessages = (): DialogMessage[] => [
  {
    id: createMessageId(),
    role: 'assistant',
    content: '描述要生成的 3D 模型。生成后可以在右侧选择模型，点“优化”继续对话修改。',
  },
];

const firstModel = (models: string, fallback: string) =>
  models.split(',').map(item => item.trim()).filter(Boolean)[0] || fallback;

const parseModelOptions = (models: string) =>
  models.split(',').map(item => item.trim()).filter(Boolean);

const loadApiConfig = (): ApiConfig => {
  try {
    const raw = window.localStorage.getItem(API_CONFIG_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_RUNTIME_CONFIG,
        endpoint: buildChaojizhitiEndpoint(DEFAULT_RUNTIME_CONFIG.endpoint),
      };
    }
    const saved = JSON.parse(raw) as Partial<ApiConfig>;
    const merged = {
      ...DEFAULT_RUNTIME_CONFIG,
      ...Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'string')),
    };
    return {
      ...merged,
      endpoint: buildChaojizhitiEndpoint(merged.endpoint),
    };
  } catch {
    return {
      ...DEFAULT_RUNTIME_CONFIG,
      endpoint: buildChaojizhitiEndpoint(DEFAULT_RUNTIME_CONFIG.endpoint),
    };
  }
};

const loadSelectedTextModel = (config: ApiConfig) => {
  const fallbackTextModel = firstModel(config.textModel, DEFAULT_RUNTIME_CONFIG.textModel);
  try {
    const raw = window.localStorage.getItem(SELECTED_MODELS_STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) : {};
    return typeof saved.textModel === 'string' ? saved.textModel : fallbackTextModel;
  } catch {
    return fallbackTextModel;
  }
};

const disposeObject = (object: THREE.Object3D) => {
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      material.forEach(item => item.dispose());
    } else {
      material?.dispose();
    }
  });
};

function GeneratedPropPreview({ asset }: { asset: GeneratedReferencePropAsset | null }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !asset) return undefined;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050b18');
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight('#ffffff', 2.1);
    const keyLight = new THREE.DirectionalLight('#e0f2fe', 2.2);
    keyLight.position.set(3, 4, 5);
    scene.add(ambient, keyLight);

    const grid = new THREE.GridHelper(4, 24, '#0ea5e9', '#12324c');
    grid.position.y = -0.01;
    scene.add(grid);

    const object = buildGeneratedPropObject(asset);
    object.scale.setScalar(asset.defaultScale);
    scene.add(object);

    const bounds = new THREE.Box3().setFromObject(object);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    object.position.sub(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.6) * asset.defaultScale;
    camera.position.set(maxDim * 1.35, maxDim * 0.9, maxDim * 1.65);
    camera.near = Math.max(0.01, maxDim / 100);
    camera.far = Math.max(50, maxDim * 20);
    camera.updateProjectionMatrix();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, Math.max(size.y * asset.defaultScale * 0.15, 0.1), 0);
    controls.update();

    const resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    let frameId = 0;
    const render = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(render);
    };
    render();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeObject(object);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [asset]);

  return (
    <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden rounded-ui-md border-line border-secondary/20 bg-bg-base">
      {!asset && (
        <div className="absolute inset-0 flex items-center justify-center px-8 text-center text-ui-caption font-bold text-text-main/45">
          生成或选择一个模型后，这里会显示可旋转的 3D 预览。
        </div>
      )}
    </div>
  );
}

export default function AiModelGeneratorWindowPage() {
  const [apiConfig] = useState(loadApiConfig);
  const [textModel, setTextModel] = useState(() => loadSelectedTextModel(loadApiConfig()));
  const [generatedProps, setGeneratedProps] = useState(readGeneratedPropsFromStorage);
  const [messages, setMessages] = useState<DialogMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeAssetId, setActiveAssetId] = useState(() => new URLSearchParams(window.location.search).get('assetId') || '');
  const [optimizingAssetId, setOptimizingAssetId] = useState(() => new URLSearchParams(window.location.search).get('assetId') || '');
  const [statusText, setStatusText] = useState('');
  const modelOptions = useMemo(() => Array.from(new Set([
    ...(textModel ? [textModel] : []),
    ...parseModelOptions(apiConfig.textModel),
  ])), [apiConfig.textModel, textModel]);

  const activeAsset = generatedProps.find(asset => asset.id === activeAssetId) || null;
  const optimizingAsset = generatedProps.find(asset => asset.id === optimizingAssetId) || null;

  useEffect(() => {
    const syncGeneratedProps = () => setGeneratedProps(readGeneratedPropsFromStorage());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === AI_PROP_STORAGE_KEY) syncGeneratedProps();
    };
    const handleSelect = (event: Event) => {
      const payload = (event as CustomEvent<AiPropAssetEventPayload>).detail;
      if (!payload?.assetId) return;
      syncGeneratedProps();
      setActiveAssetId(payload.assetId);
      setOptimizingAssetId(payload.assetId);
      setStatusText('已切换优化对象。');
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
    window.addEventListener(AI_PROP_SELECT_ASSET_EVENT, handleSelect as EventListener);

    let disposed = false;
    let unlistenLibrary: (() => void) | undefined;
    let unlistenSelect: (() => void) | undefined;
    if (isTauri()) {
      void import('@tauri-apps/api/event').then(async ({ listen }) => {
        unlistenLibrary = await listen(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
        unlistenSelect = await listen<AiPropAssetEventPayload>(AI_PROP_SELECT_ASSET_EVENT, event => {
          if (!event.payload?.assetId) return;
          syncGeneratedProps();
          setActiveAssetId(event.payload.assetId);
          setOptimizingAssetId(event.payload.assetId);
          setStatusText('已切换优化对象。');
        });
        if (disposed) {
          unlistenLibrary?.();
          unlistenSelect?.();
        }
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
      window.removeEventListener(AI_PROP_SELECT_ASSET_EVENT, handleSelect as EventListener);
      unlistenLibrary?.();
      unlistenSelect?.();
    };
  }, []);

  const saveGeneratedProps = (updater: (assets: GeneratedReferencePropAsset[]) => GeneratedReferencePropAsset[]) => {
    const stored = readGeneratedPropsFromStorage();
    const next = updater(stored.length > 0 ? stored : generatedProps);
    writeGeneratedPropsToStorage(next);
    setGeneratedProps(next);
    return next;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const userPrompt = inputText.trim();
    const selectedTextModel = textModel.trim();
    if (!userPrompt || isGenerating) return;
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !selectedTextModel) {
      setStatusText('文字模型配置不完整，请先在主窗口全局参数中设置接口、Key 和文字模型。');
      return;
    }

    const history = messages.map(({ role, content }) => ({ role, content }));
    const userMessage: DialogMessage = { id: createMessageId(), role: 'user', content: userPrompt };
    setMessages(previous => [...previous, userMessage]);
    setInputText('');
    setIsGenerating(true);
    setStatusText('');

    try {
      const prompt = buildAiPropGenerationPrompt(userPrompt, history, optimizingAsset);
      const requestId = `reference-ai-model-window-${Date.now().toString(36)}`;
      const text = isTauri()
        ? (await runBackendTextGeneration({
            requestId,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            textModel: selectedTextModel,
            prompt,
            productImages: [],
            referenceImages: [],
            productImagePaths: [],
            referenceImagePaths: [],
            maxTokens: 6000,
            temperature: 0.2,
            labelMode: 'fixed',
          })).text
        : await callTextViaProxy({
            requestId,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            model: selectedTextModel,
            prompt,
            productImages: [],
            referenceImages: [],
            maxTokens: 6000,
            temperature: 0.2,
            labelMode: 'fixed',
          });

      const asset = createGeneratedPropAssetFromModelText(text, userPrompt);
      saveGeneratedProps(previous => [asset, ...previous.filter(item => item.id !== asset.id)]);
      setActiveAssetId(asset.id);
      setOptimizingAssetId(asset.id);
      setMessages(previous => [...previous, {
        id: createMessageId(),
        role: 'assistant',
        content: optimizingAsset
          ? `已基于「${optimizingAsset.label}」生成优化版本「${asset.label}」，包含 ${asset.parts.length} 个几何部件。`
          : `已生成「${asset.label}」，包含 ${asset.parts.length} 个几何部件。`,
      }]);
    } catch (error) {
      setMessages(previous => [...previous, {
        id: createMessageId(),
        role: 'assistant',
        content: `生成失败：${error instanceof Error ? error.message : '未知错误'}`,
      }]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDelete = (assetId: string) => {
    const next = saveGeneratedProps(previous => previous.filter(asset => asset.id !== assetId));
    if (activeAssetId === assetId) setActiveAssetId(next[0]?.id || '');
    if (optimizingAssetId === assetId) setOptimizingAssetId('');
  };

  const handleDownload = async (asset: GeneratedReferencePropAsset) => {
    const blob = await exportGeneratedPropToGlbBlob(asset);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = asset.glbFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleClose = async () => {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
      return;
    }
    window.close();
  };

  const handleAddToMain = (asset: GeneratedReferencePropAsset) => {
    requestAddGeneratedPropToScene(asset.id);
    setStatusText(`已发送到主窗口：${asset.label}`);
  };

  return (
    <main className="flex h-screen min-h-0 bg-bg-base p-3 text-text-main">
      <div className="grid min-h-0 flex-1 grid-cols-[360px_minmax(360px,1fr)_310px] gap-3">
        <section className="flex min-h-0 flex-col rounded-panel border-line border-primary/25 bg-bg-panel shadow-panel" style={{ backdropFilter: 'var(--panel-blur)' }}>
          <div className="border-b-line border-border-line/15 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-title-sm font-black text-text-main/90">AI 生成模型</div>
                <div className="mt-1 truncate text-ui-caption text-text-main/45">独立窗口，可持续对话和优化模型</div>
              </div>
              <button
                type="button"
                onClick={() => { void handleClose(); }}
                className="h-8 rounded-ui-sm border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/60 hover:border-primary/35 hover:text-primary"
              >
                关闭
              </button>
            </div>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-ui-micro font-mono uppercase text-text-main/40">生成模型</span>
              <select
                value={textModel}
                onChange={event => setTextModel(event.currentTarget.value)}
                disabled={isGenerating || modelOptions.length === 0}
                className="h-9 w-full rounded-ui-md border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/78 outline-none focus:border-primary/45 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {modelOptions.length === 0 ? (
                  <option value="">未设置文字模型</option>
                ) : (
                  modelOptions.map(model => <option key={model} value={model}>{model}</option>)
                )}
              </select>
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-4">
            <div className="flex flex-col gap-3">
              {messages.map(message => (
                <div
                  key={message.id}
                  className={`max-w-[88%] rounded-ui-md border-line px-3 py-2 text-ui-caption leading-relaxed ${
                    message.role === 'user'
                      ? 'ml-auto border-primary/25 bg-primary/12 text-text-main/85'
                      : 'border-border-line/15 bg-bg-input/65 text-text-main/70'
                  }`}
                >
                  {message.content}
                </div>
              ))}
              {isGenerating && (
                <div className="w-fit rounded-ui-md border-line border-secondary/25 bg-secondary/10 px-3 py-2 text-ui-caption font-bold text-secondary">
                  正在生成模型规格...
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="border-t-line border-border-line/15 p-4">
            {optimizingAsset && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-ui-md border-line border-primary/25 bg-primary/10 px-3 py-2">
                <div className="min-w-0 truncate text-ui-caption font-bold text-primary">正在优化：{optimizingAsset.label}</div>
                <button
                  type="button"
                  onClick={() => setOptimizingAssetId('')}
                  className="shrink-0 text-ui-micro font-bold text-text-main/45 hover:text-primary"
                >
                  新建模型
                </button>
              </div>
            )}
            <textarea
              value={inputText}
              onChange={event => setInputText(event.currentTarget.value)}
              placeholder={optimizingAsset ? '例如：把腿加粗，增加马鞍，头部更像真实马。' : '例如：生成一辆复古小汽车，车身圆润，有四个轮子、车窗和车灯。'}
              className="h-24 w-full resize-none rounded-ui-md border-line border-border-line/20 bg-bg-input px-3 py-2 text-ui-caption text-text-main/85 outline-none placeholder:text-text-main/28 focus:border-primary/45"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setMessages(createInitialMessages())}
                disabled={isGenerating}
                className="h-9 rounded-ui-md border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/55 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
              >
                清空对话
              </button>
              <button
                type="submit"
                disabled={isGenerating || !inputText.trim()}
                className="h-9 rounded-ui-md border-line border-primary/35 bg-primary/15 px-4 text-ui-caption font-black text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {optimizingAsset ? '生成优化版' : '生成模型'}
              </button>
            </div>
          </form>
        </section>

        <section className="flex min-h-0 flex-col rounded-panel border-line border-secondary/25 bg-bg-panel/80 p-3 shadow-panel" style={{ backdropFilter: 'var(--panel-blur)' }}>
          <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-ui-label font-black text-text-main/85">{activeAsset?.label || '模型预览'}</div>
              <div className="truncate text-ui-micro text-text-main/40">{activeAsset ? `${activeAsset.parts.length} 个几何部件` : '拖动画布旋转，滚轮缩放'}</div>
            </div>
            {statusText && <div className="shrink-0 rounded-ui-sm border-line border-secondary/20 bg-secondary/10 px-2 py-1 text-ui-micro font-bold text-secondary">{statusText}</div>}
          </div>
          <GeneratedPropPreview asset={activeAsset} />
        </section>

        <aside className="flex min-h-0 flex-col rounded-panel border-line border-primary/20 bg-bg-panel shadow-panel" style={{ backdropFilter: 'var(--panel-blur)' }}>
          <div className="border-b-line border-border-line/15 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-ui-caption font-black text-text-main/80">用户模型 / AI 生成</div>
              <div className="font-mono text-ui-micro text-text-main/35">{generatedProps.length}</div>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-3">
            {generatedProps.length === 0 ? (
              <div className="rounded-ui-md border-line border-border-line/15 bg-bg-input/45 p-3 text-ui-caption text-text-main/45">
                还没有生成的模型。
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {generatedProps.map(asset => {
                  const selected = activeAssetId === asset.id;
                  const optimizing = optimizingAssetId === asset.id;
                  return (
                    <div key={asset.id} className={`rounded-ui-md border-line p-3 ${selected ? 'border-primary/45 bg-primary/12' : 'border-border-line/15 bg-bg-input/55'}`}>
                      <button type="button" onClick={() => setActiveAssetId(asset.id)} className="w-full text-left">
                        <span className="block truncate text-ui-caption font-black text-text-main/85">{asset.label}</span>
                        <span className="mt-1 block truncate text-ui-micro text-text-main/42">{asset.description}</span>
                      </button>
                      <div className="mt-2 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAddToMain(asset)}
                          className="h-7 rounded-ui-sm border-line border-secondary/30 bg-secondary/10 text-ui-micro font-bold text-secondary hover:bg-secondary/15"
                        >
                          加入主窗口
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAssetId(asset.id);
                            setOptimizingAssetId(asset.id);
                            setInputText('');
                          }}
                          className={`h-7 rounded-ui-sm border-line text-ui-micro font-bold ${optimizing ? 'border-primary/35 bg-primary/15 text-primary' : 'border-border-line/15 bg-bg-panel/70 text-text-main/55 hover:text-primary'}`}
                        >
                          优化
                        </button>
                        <button
                          type="button"
                          onClick={() => { void handleDownload(asset); }}
                          className="h-7 rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 text-ui-micro font-bold text-text-main/55 hover:text-primary"
                        >
                          GLB
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(asset.id)}
                          className="h-7 rounded-ui-sm border-line border-red-500/20 bg-red-500/5 text-ui-micro font-bold text-red-300 hover:bg-red-500/10"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
