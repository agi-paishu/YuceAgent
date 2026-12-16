import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { ApiConfig, LabelMode } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { callTextViaProxy } from '../../utils/api';
import { runBackendTextGeneration } from '../../utils/tauri-bridge';
import AssetLibraryPanel from './components/AssetLibraryPanel';
import AiPropGeneratorDialog from './components/AiPropGeneratorDialog';
import SceneObjectStrip from './components/SceneObjectStrip';
import SelectionInspector from './components/SelectionInspector';
import StageViewport, { type StageViewportHandle } from './components/StageViewport';
import {
  AI_PROP_ADD_TO_SCENE_EVENT,
  AI_PROP_ADD_TO_SCENE_REQUEST_KEY,
  AI_PROP_LIBRARY_CHANGED_EVENT,
  AI_PROP_STORAGE_KEY,
  buildAiPropGenerationPrompt,
  createGeneratedPropAssetFromModelText,
  readGeneratedPropsFromStorage,
  type AiPropAssetEventPayload,
  writeGeneratedPropsToStorage,
  type AiPropChatMessage,
} from './engine/ai-prop-generator';
import { openReferenceAiModelWindow } from './engine/ai-model-window';
import { loadImportedReferenceAsset } from './engine/asset-loader';
import { createReferenceExportPayload } from './engine/export-reference';
import { exportGeneratedPropToGlbBlob } from './engine/procedural-props';
import {
  clampVectorToJointLimits,
  createActorFromAsset,
  createBackgroundImage,
  createInitialReferenceScene,
  createPropFromAsset,
  createPropFromGeneratedAsset,
  updateTransform,
  updateBackgroundTransform,
  withPromptSummary,
} from './engine/scene-store';
import {
  HUMANOID_JOINT_NAMES,
  type ExportRatio,
  type GeneratedReferencePropAsset,
  type HumanoidJointName,
  type ImportedAssetSummary,
  type LibraryTab,
  type ReferenceActor,
  type ReferenceBackgroundTransform,
  type ReferenceExportPayload,
  type ReferenceScene,
  type ReferenceTransform,
  type Selection,
  type Vector3Value,
} from './types';

interface ReferenceWorkbenchPageProps {
  apiConfig: ApiConfig;
  textModel: string;
  labelMode: LabelMode;
  onExportImage: (payload: ReferenceExportPayload) => void | Promise<string | void>;
}

const cloneJoints = (actor: ReferenceActor): ReferenceActor['joints'] =>
  HUMANOID_JOINT_NAMES.reduce((joints, jointName) => {
    joints[jointName] = {
      ...actor.joints[jointName],
      rotation: { ...actor.joints[jointName].rotation },
      limits: {
        x: [...actor.joints[jointName].limits.x],
        y: [...actor.joints[jointName].limits.y],
        z: [...actor.joints[jointName].limits.z],
      },
    };
    return joints;
  }, {} as ReferenceActor['joints']);

const getNextSelection = (scene: ReferenceScene): Selection | null => {
  const actor = scene.actors.find(item => !item.hidden);
  if (actor) return { type: 'actor', actorId: actor.id };
  const prop = scene.props.find(item => !item.hidden);
  if (prop) return { type: 'prop', propId: prop.id };
  const background = scene.backgroundImages.find(item => !item.hidden);
  if (background) return { type: 'background', backgroundId: background.id };
  return null;
};

const updateSceneWithSummary = (
  setter: Dispatch<SetStateAction<ReferenceScene>>,
  updater: (scene: ReferenceScene) => ReferenceScene,
) => {
  setter(previous => withPromptSummary(updater(previous)));
};

const readImageFile = (file: File) => new Promise<{ dataUrl: string; width: number; height: number }>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== 'string') {
      reject(new Error('读取图片失败。'));
      return;
    }
    const image = new Image();
    image.onload = () => resolve({
      dataUrl: reader.result as string,
      width: image.naturalWidth || 1920,
      height: image.naturalHeight || 1080,
    });
    image.onerror = () => reject(new Error('图片解析失败。'));
    image.src = reader.result;
  };
  reader.onerror = () => reject(reader.error || new Error('读取图片失败。'));
  reader.readAsDataURL(file);
});

const parseTextModelOptions = (models: string) =>
  models
    .split(',')
    .map(model => model.trim())
    .filter(Boolean);

export default function ReferenceWorkbenchPage({
  apiConfig,
  textModel,
  onExportImage,
}: ReferenceWorkbenchPageProps) {
  const [scene, setScene] = useState(createInitialReferenceScene);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('actors');
  const [generatedProps, setGeneratedProps] = useState(readGeneratedPropsFromStorage);
  const [aiPropDialogOpen, setAiPropDialogOpen] = useState(false);
  const [aiPropTextModel, setAiPropTextModel] = useState(textModel);
  const [importedSummaries, setImportedSummaries] = useState<ImportedAssetSummary[]>([]);
  const [exportStatus, setExportStatus] = useState('');
  const stageApiRef = useRef<StageViewportHandle | null>(null);
  const textModelOptions = useMemo(() => parseTextModelOptions(apiConfig.textModel), [apiConfig.textModel]);
  const defaultAiPropTextModel = textModel || textModelOptions[0] || '';
  const effectiveAiPropTextModel = aiPropTextModel || defaultAiPropTextModel;

  useEffect(() => {
    setAiPropTextModel(current => {
      if (current && textModelOptions.includes(current)) return current;
      return defaultAiPropTextModel;
    });
  }, [defaultAiPropTextModel, textModelOptions]);

  const updateGeneratedProps = (updater: (assets: GeneratedReferencePropAsset[]) => GeneratedReferencePropAsset[]) => {
    setGeneratedProps(previous => {
      const next = updater(previous);
      writeGeneratedPropsToStorage(next);
      return next;
    });
  };

  const handleSelectionChange = (selection: Selection) => {
    updateSceneWithSummary(setScene, current => ({ ...current, selection }));
  };

  const handleAddActor = (assetId: string) => {
    updateSceneWithSummary(setScene, current => {
      const actor = createActorFromAsset(assetId, current.actors.length, {
        x: -1 + current.actors.length * 0.55,
        z: current.actors.length % 2 === 0 ? 0 : 0.45,
      });
      return {
        ...current,
        actors: [...current.actors, actor],
        selection: { type: 'actor', actorId: actor.id },
      };
    });
  };

  const handleAddProp = (assetId: string) => {
    updateSceneWithSummary(setScene, current => {
      const prop = createPropFromAsset(assetId, current.props.length);
      return {
        ...current,
        props: [...current.props, prop],
        selection: { type: 'prop', propId: prop.id },
      };
    });
  };

  const handleAddGeneratedProp = useCallback((asset: GeneratedReferencePropAsset) => {
    updateSceneWithSummary(setScene, current => {
      const prop = createPropFromGeneratedAsset(asset, current.props.length);
      return {
        ...current,
        props: [...current.props, prop],
        selection: { type: 'prop', propId: prop.id },
      };
    });
    setLibraryTab('props');
    setExportStatus(`已加入 AI 生成模型：${asset.label}`);
    window.setTimeout(() => setExportStatus(''), 2200);
  }, []);

  useEffect(() => {
    const syncGeneratedProps = () => setGeneratedProps(readGeneratedPropsFromStorage());
    const addGeneratedPropById = (assetId: string) => {
      const latest = readGeneratedPropsFromStorage();
      setGeneratedProps(latest);
      const asset = latest.find(item => item.id === assetId);
      if (asset) handleAddGeneratedProp(asset);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === AI_PROP_STORAGE_KEY) {
        syncGeneratedProps();
        return;
      }
      if (event.key === AI_PROP_ADD_TO_SCENE_REQUEST_KEY && event.newValue) {
        try {
          const payload = JSON.parse(event.newValue) as AiPropAssetEventPayload;
          if (payload.assetId) addGeneratedPropById(payload.assetId);
        } catch {
          // Ignore malformed cross-window add requests.
        }
      }
    };
    const handleAddToScene = (event: Event) => {
      const payload = (event as CustomEvent<AiPropAssetEventPayload>).detail;
      if (payload?.assetId) addGeneratedPropById(payload.assetId);
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
    window.addEventListener(AI_PROP_ADD_TO_SCENE_EVENT, handleAddToScene as EventListener);

    let disposed = false;
    let unlistenLibrary: (() => void) | undefined;
    let unlistenAdd: (() => void) | undefined;
    if (isTauri()) {
      void import('@tauri-apps/api/event').then(async ({ listen }) => {
        unlistenLibrary = await listen(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
        unlistenAdd = await listen<AiPropAssetEventPayload>(AI_PROP_ADD_TO_SCENE_EVENT, event => {
          if (event.payload?.assetId) addGeneratedPropById(event.payload.assetId);
        });
        if (disposed) {
          unlistenLibrary?.();
          unlistenAdd?.();
        }
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(AI_PROP_LIBRARY_CHANGED_EVENT, syncGeneratedProps);
      window.removeEventListener(AI_PROP_ADD_TO_SCENE_EVENT, handleAddToScene as EventListener);
      unlistenLibrary?.();
      unlistenAdd?.();
    };
  }, [handleAddGeneratedProp]);

  const handleActorRootChange = (actorId: string, patch: Partial<ReferenceTransform & { height: number }>) => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      actors: current.actors.map(actor => (
        actor.id === actorId
          ? {
              ...actor,
              root: {
                ...actor.root,
                position: patch.position ? { ...actor.root.position, ...patch.position } : actor.root.position,
                rotation: patch.rotation ? { ...actor.root.rotation, ...patch.rotation } : actor.root.rotation,
                scale: patch.scale ?? actor.root.scale,
                height: patch.height ?? actor.root.height,
              },
            }
          : actor
      )),
    }));
  };

  const handleJointRotationChange = (actorId: string, jointName: HumanoidJointName, rotation: Vector3Value) => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      selection: { type: 'joint', actorId, jointName },
      actors: current.actors.map(actor => {
        if (actor.id !== actorId) return actor;
        const joint = actor.joints[jointName];
        return {
          ...actor,
          joints: {
            ...actor.joints,
            [jointName]: {
              ...joint,
              rotation: clampVectorToJointLimits(rotation, joint),
            },
          },
        };
      }),
    }));
  };

  const handlePropTransformChange = (propId: string, patch: Partial<ReferenceTransform>) => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      props: current.props.map(prop => (
        prop.id === propId
          ? { ...prop, transform: updateTransform(prop.transform, patch) }
          : prop
      )),
    }));
  };

  const handleBackgroundTransformChange = (backgroundId: string, patch: Partial<ReferenceBackgroundTransform>) => {
    updateSceneWithSummary(setScene, current => {
      return {
        ...current,
        backgroundImages: current.backgroundImages.map(background => (
          background.id === backgroundId
            ? {
                ...background,
                transform: updateBackgroundTransform(background.transform, patch),
              }
            : background
        )),
      };
    });
  };

  const handleDuplicateActor = (actorId: string) => {
    updateSceneWithSummary(setScene, current => {
      const source = current.actors.find(actor => actor.id === actorId);
      if (!source) return current;
      const actor = createActorFromAsset(source.assetId, current.actors.length, {
        x: source.root.position.x + 0.45,
        y: source.root.position.y,
        z: source.root.position.z + 0.35,
      });
      actor.label = `${source.label} 副本`;
      actor.color = source.color;
      actor.showJoints = source.showJoints;
      actor.root = {
        ...source.root,
        position: {
          ...source.root.position,
          x: source.root.position.x + 0.45,
          z: source.root.position.z + 0.35,
        },
      };
      actor.joints = cloneJoints(source);
      return {
        ...current,
        actors: [...current.actors, actor],
        selection: { type: 'actor', actorId: actor.id },
      };
    });
  };

  const handleDuplicateProp = (propId: string) => {
    updateSceneWithSummary(setScene, current => {
      const source = current.props.find(prop => prop.id === propId);
      if (!source) return current;
      const prop = source.generatedAsset
        ? createPropFromGeneratedAsset(source.generatedAsset, current.props.length, {
            x: source.transform.position.x + 0.45,
            y: source.transform.position.y,
            z: source.transform.position.z + 0.35,
          })
        : createPropFromAsset(source.assetId, current.props.length, {
        x: source.transform.position.x + 0.45,
        y: source.transform.position.y,
        z: source.transform.position.z + 0.35,
      });
      prop.label = `${source.label} 副本`;
      prop.transform = {
        ...source.transform,
        position: {
          ...source.transform.position,
          x: source.transform.position.x + 0.45,
          z: source.transform.position.z + 0.35,
        },
      };
      return {
        ...current,
        props: [...current.props, prop],
        selection: { type: 'prop', propId: prop.id },
      };
    });
  };

  const handleRemoveActor = (actorId: string) => {
    updateSceneWithSummary(setScene, current => {
      const next = {
        ...current,
        actors: current.actors.filter(actor => actor.id !== actorId),
      };
      return {
        ...next,
        selection: current.selection && 'actorId' in current.selection && current.selection.actorId === actorId
          ? getNextSelection(next)
          : current.selection,
      };
    });
  };

  const handleRemoveProp = (propId: string) => {
    updateSceneWithSummary(setScene, current => {
      const next = {
        ...current,
        props: current.props.filter(prop => prop.id !== propId),
      };
      return {
        ...next,
        selection: current.selection?.type === 'prop' && current.selection.propId === propId
          ? getNextSelection(next)
          : current.selection,
      };
    });
  };

  const toggleActorFlag = (actorId: string, flag: 'hidden' | 'locked') => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      actors: current.actors.map(actor => (
        actor.id === actorId ? { ...actor, [flag]: !actor[flag] } : actor
      )),
    }));
  };

  const handleGenerateAiProp = async (userPrompt: string, history: AiPropChatMessage[]) => {
    const selectedTextModel = effectiveAiPropTextModel.trim();
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !selectedTextModel) {
      throw new Error('文字模型配置不完整，请先在全局参数中设置接口、Key 和文字模型。');
    }

    const requestId = `reference-ai-prop-${Date.now().toString(36)}`;
    const prompt = buildAiPropGenerationPrompt(userPrompt, history);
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
    updateGeneratedProps(previous => [asset, ...previous.filter(item => item.id !== asset.id)].slice(0, 40));
    return asset;
  };

  const handleDeleteGeneratedProp = (assetId: string) => {
    updateGeneratedProps(previous => previous.filter(asset => asset.id !== assetId));
    setExportStatus('AI 生成模型已从用户模型库删除。');
    window.setTimeout(() => setExportStatus(''), 2200);
  };

  const handleDownloadGeneratedProp = async (asset: GeneratedReferencePropAsset) => {
    try {
      const blob = await exportGeneratedPropToGlbBlob(asset);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = asset.glbFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportStatus(`GLB 已导出：${asset.glbFileName}`);
    } catch (error) {
      setExportStatus(`GLB 导出失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      window.setTimeout(() => setExportStatus(''), 2600);
    }
  };

  const toggleActorJoints = (actorId: string) => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      actors: current.actors.map(actor => (
        actor.id === actorId ? { ...actor, showJoints: !actor.showJoints } : actor
      )),
    }));
  };

  const togglePropFlag = (propId: string, flag: 'hidden' | 'locked') => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      props: current.props.map(prop => (
        prop.id === propId ? { ...prop, [flag]: !prop[flag] } : prop
      )),
    }));
  };

  const handleExportRatioChange = (ratio: ExportRatio) => {
    updateSceneWithSummary(setScene, current => ({ ...current, exportRatio: ratio }));
  };

  const handleExportFrameScaleChange = (exportFrameScale: number) => {
    updateSceneWithSummary(setScene, current => ({ ...current, exportFrameScale }));
  };

  const createCurrentReferencePayload = () => {
    const dataUrl = stageApiRef.current?.exportPng(scene.exportRatio, scene.exportFrameScale);
    if (!dataUrl) {
      setExportStatus('导出失败：3D 舞台尚未就绪。');
      window.setTimeout(() => setExportStatus(''), 2600);
      return null;
    }
    try {
      return createReferenceExportPayload(dataUrl, scene.promptSummary);
    } catch (error) {
      setExportStatus(error instanceof Error ? `导出失败：${error.message}` : '导出失败。');
      window.setTimeout(() => setExportStatus(''), 2600);
      return null;
    }
  };

  const handleExportImage = async () => {
    const payload = createCurrentReferencePayload();
    if (!payload) {
      return;
    }

    try {
      const savedPath = await onExportImage(payload);
      setExportStatus(savedPath ? `图片已导出并加入预览大盘：${savedPath}` : '图片已导出并加入预览大盘。');
    } catch (error) {
      setExportStatus(error instanceof Error ? `导出失败：${error.message}` : '导出失败。');
    }
    window.setTimeout(() => setExportStatus(''), 3600);
  };

  const handleImportAsset = async (file: File) => {
    try {
      const { summary } = await loadImportedReferenceAsset(file);
      setImportedSummaries(previous => [summary, ...previous].slice(0, 4));
      if (summary.kind === 'actor') {
        setExportStatus('本地人物已完成骨骼扫描；当前先使用人物库候选源验证真实资产。');
        window.setTimeout(() => setExportStatus(''), 2600);
      } else {
        updateSceneWithSummary(setScene, current => {
          const prop = createPropFromAsset('box', current.props.length);
          prop.label = file.name.replace(/\.(glb|gltf|vrm)$/i, '') || '导入物品';
          return {
            ...current,
            props: [...current.props, prop],
            selection: { type: 'prop', propId: prop.id },
          };
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '导入失败';
      setImportedSummaries(previous => [{
        name: file.name,
        kind: 'prop' as const,
        mappedJoints: [],
        missingJoints: [message],
      }, ...previous].slice(0, 4));
    }
  };

  const handleBackgroundImagesChange = async (files: File[]) => {
    try {
      const imageFiles = files.filter(file => file.type.startsWith('image/'));
      if (imageFiles.length === 0) {
        setExportStatus('背景图上传失败：请选择图片文件。');
        window.setTimeout(() => setExportStatus(''), 2600);
        return;
      }

      const loadedImages = await Promise.all(imageFiles.map(async file => {
        const { dataUrl, width, height } = await readImageFile(file);
        return { dataUrl, file, height, width };
      }));

      updateSceneWithSummary(setScene, current => {
        const backgrounds = loadedImages.map((item, index) => createBackgroundImage(
          item.file.name || '背景图',
          item.dataUrl,
          item.width,
          item.height,
          current.backgroundImages.length + index,
        ));
        const lastBackground = backgrounds[backgrounds.length - 1];
        return {
          ...current,
          backgroundImages: [...current.backgroundImages, ...backgrounds],
          selection: lastBackground ? { type: 'background', backgroundId: lastBackground.id } : current.selection,
        };
      });
      setExportStatus(`${loadedImages.length} 张背景图已加入参考工作台。`);
      window.setTimeout(() => setExportStatus(''), 2600);
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取图片失败。';
      setExportStatus(`背景图上传失败：${message}`);
      window.setTimeout(() => setExportStatus(''), 2600);
    }
  };

  const handleClearBackgroundImages = () => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      backgroundImages: [],
      selection: current.selection?.type === 'background' ? getNextSelection({ ...current, backgroundImages: [] }) : current.selection,
    }));
  };

  const handleRemoveBackgroundImage = (backgroundId: string) => {
    updateSceneWithSummary(setScene, current => {
      const next = {
        ...current,
        backgroundImages: current.backgroundImages.filter(background => background.id !== backgroundId),
      };
      return {
        ...next,
        selection: current.selection?.type === 'background' && current.selection.backgroundId === backgroundId
          ? getNextSelection(next)
          : current.selection,
      };
    });
  };

  const toggleBackgroundFlag = (backgroundId: string, flag: 'hidden' | 'locked') => {
    updateSceneWithSummary(setScene, current => ({
      ...current,
      backgroundImages: current.backgroundImages.map(background => (
        background.id === backgroundId ? { ...background, [flag]: !background[flag] } : background
      )),
    }));
  };

  const handleOpenAiGenerate = async (assetId?: string) => {
    const opened = await openReferenceAiModelWindow(assetId);
    if (!opened) setAiPropDialogOpen(true);
  };

  return (
    <section className="relative flex-1 min-w-0 min-h-0 rounded-panel border-line border-secondary/25 bg-bg-panel/60 shadow-panel overflow-hidden flex flex-col" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="grid flex-1 min-h-0 grid-cols-[auto_minmax(0,1fr)_auto] gap-2 p-2">
        <AssetLibraryPanel
          activeTab={libraryTab}
          onTabChange={setLibraryTab}
          onAddActor={handleAddActor}
          onAddProp={handleAddProp}
          onAddGeneratedProp={handleAddGeneratedProp}
          onDeleteGeneratedProp={handleDeleteGeneratedProp}
          onDownloadGeneratedProp={(asset) => { void handleDownloadGeneratedProp(asset); }}
          onImportAsset={(file) => { void handleImportAsset(file); }}
          onBackgroundImagesChange={(files) => { void handleBackgroundImagesChange(files); }}
          onClearBackgroundImages={handleClearBackgroundImages}
          onOpenAiGenerate={() => { void handleOpenAiGenerate(); }}
          onOptimizeGeneratedProp={(assetId) => { void handleOpenAiGenerate(assetId); }}
          generatedProps={generatedProps}
          backgroundImageCount={scene.backgroundImages.length}
        />

        <div className="flex min-w-0 min-h-0 flex-col gap-2">
          <StageViewport
            sceneState={scene}
            apiRef={stageApiRef}
            onSelectionChange={handleSelectionChange}
            onActorRootChange={handleActorRootChange}
            onJointRotationChange={handleJointRotationChange}
            onPropTransformChange={handlePropTransformChange}
            onBackgroundTransformChange={handleBackgroundTransformChange}
          />
          <SceneObjectStrip
            actors={scene.actors}
            props={scene.props}
            backgrounds={scene.backgroundImages}
            selection={scene.selection}
            onSelect={handleSelectionChange}
            onDuplicateActor={handleDuplicateActor}
            onDuplicateProp={handleDuplicateProp}
            onRemoveActor={handleRemoveActor}
            onRemoveProp={handleRemoveProp}
            onRemoveBackground={handleRemoveBackgroundImage}
            onToggleActorHidden={(actorId) => toggleActorFlag(actorId, 'hidden')}
            onToggleActorLocked={(actorId) => toggleActorFlag(actorId, 'locked')}
            onToggleActorJoints={toggleActorJoints}
            onTogglePropHidden={(propId) => togglePropFlag(propId, 'hidden')}
            onTogglePropLocked={(propId) => togglePropFlag(propId, 'locked')}
            onToggleBackgroundHidden={(backgroundId) => toggleBackgroundFlag(backgroundId, 'hidden')}
            onToggleBackgroundLocked={(backgroundId) => toggleBackgroundFlag(backgroundId, 'locked')}
          />
        </div>

        <SelectionInspector
          scene={scene}
          selection={scene.selection}
          onActorRootChange={handleActorRootChange}
          onJointRotationChange={handleJointRotationChange}
          onPropTransformChange={handlePropTransformChange}
          onBackgroundTransformChange={handleBackgroundTransformChange}
          onSelectionChange={handleSelectionChange}
          onExportRatioChange={handleExportRatioChange}
          onExportFrameScaleChange={handleExportFrameScaleChange}
          onExportImage={handleExportImage}
        />
      </div>

      {exportStatus && (
        <div className="pointer-events-none absolute right-4 top-4 z-30 rounded-ui-md border-line border-secondary/25 bg-bg-panel/85 px-3 py-2 text-ui-caption font-bold text-secondary shadow-panel">
          {exportStatus}
        </div>
      )}

      <AiPropGeneratorDialog
        open={aiPropDialogOpen}
        textModel={effectiveAiPropTextModel}
        textModelOptions={textModelOptions}
        generatedProps={generatedProps}
        onClose={() => setAiPropDialogOpen(false)}
        onGenerate={handleGenerateAiProp}
        onTextModelChange={setAiPropTextModel}
        onAddGeneratedProp={handleAddGeneratedProp}
        onDeleteGeneratedProp={handleDeleteGeneratedProp}
        onDownloadGeneratedProp={(asset) => { void handleDownloadGeneratedProp(asset); }}
      />

      {importedSummaries.length > 0 && (
        <div className="shrink-0 border-t-line border-border-line/15 px-4 py-2.5">
          <div className="flex gap-2 overflow-x-auto custom-scrollbar">
            {importedSummaries.map(summary => (
              <div key={`${summary.name}-${summary.mappedJoints.join('-')}-${summary.missingJoints.length}`} className="min-w-[260px] rounded-ui-md border-line border-border-line/15 bg-bg-input/55 px-3 py-2 text-ui-caption">
                <div className="font-black text-text-main/80">{summary.name}</div>
                <div className="mt-1 text-text-main/45">
                  {summary.kind === 'actor' ? `骨骼可映射 ${summary.mappedJoints.length} 个关节` : '作为普通物品导入'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
