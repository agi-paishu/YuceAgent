import { ACTOR_ASSETS, PROP_ASSETS } from '../data/asset-manifest';
import type { GeneratedReferencePropAsset, LibraryTab } from '../types';

interface AssetLibraryPanelProps {
  activeTab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  onAddActor: (assetId: string) => void;
  onAddProp: (assetId: string) => void;
  onAddGeneratedProp: (asset: GeneratedReferencePropAsset) => void;
  onDeleteGeneratedProp: (assetId: string) => void;
  onDownloadGeneratedProp: (asset: GeneratedReferencePropAsset) => void;
  onImportAsset: (file: File) => void;
  onBackgroundImagesChange: (files: File[]) => void;
  onClearBackgroundImages: () => void;
  onOpenAiGenerate: () => void;
  onOptimizeGeneratedProp: (assetId: string) => void;
  generatedProps: GeneratedReferencePropAsset[];
  backgroundImageCount: number;
}

const groupBy = <T extends { group: string }>(items: T[]) =>
  items.reduce((groups, item) => {
    const current = groups.get(item.group) || [];
    current.push(item);
    groups.set(item.group, current);
    return groups;
  }, new Map<string, T[]>());

export default function AssetLibraryPanel({
  activeTab,
  onTabChange,
  onAddActor,
  onAddProp,
  onAddGeneratedProp,
  onDeleteGeneratedProp,
  onDownloadGeneratedProp,
  onImportAsset,
  onBackgroundImagesChange,
  onClearBackgroundImages,
  onOpenAiGenerate,
  onOptimizeGeneratedProp,
  generatedProps,
  backgroundImageCount,
}: AssetLibraryPanelProps) {
  const actorGroups = groupBy(ACTOR_ASSETS);
  const propGroups = groupBy(PROP_ASSETS);
  const isActors = activeTab === 'actors';

  return (
    <aside className="w-[196px] 2xl:w-[216px] shrink-0 rounded-panel border-line border-primary/20 bg-bg-panel/75 shadow-panel min-h-0 overflow-hidden flex flex-col" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="border-b-line border-border-line/15 p-3">
        <div className="grid grid-cols-2 gap-2 rounded-ui-md border-line border-border-line/15 bg-bg-input/70 p-1">
          <button
            type="button"
            onClick={() => onTabChange('actors')}
            className={`min-h-ui-control-sm rounded-ui-sm text-ui-caption font-black transition-colors ${isActors ? 'bg-primary/20 text-primary border-line border-primary/35' : 'text-text-main/55 hover:bg-white/5'}`}
          >
            人物库
          </button>
          <button
            type="button"
            onClick={() => onTabChange('props')}
            className={`min-h-ui-control-sm rounded-ui-sm text-ui-caption font-black transition-colors ${!isActors ? 'bg-secondary/20 text-secondary border-line border-secondary/35' : 'text-text-main/55 hover:bg-white/5'}`}
          >
            物品库
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenAiGenerate}
          className="mt-3 flex min-h-ui-control-md w-full items-center justify-center gap-2 rounded-ui-md border-line border-primary/35 bg-primary/12 px-3 py-2 text-ui-caption font-black text-primary shadow-btn transition-colors hover:bg-primary/18"
        >
          AI 生成模型
        </button>
        <label className="mt-3 flex min-h-ui-control-md cursor-pointer items-center justify-center gap-2 rounded-ui-md border-line border-dashed border-border-line/25 bg-bg-input/45 px-3 py-2 text-ui-caption font-bold text-text-main/65 hover:border-primary/45 hover:bg-primary/8 hover:text-primary">
          <span>本地导入 GLB/GLTF/VRM</span>
          <input
            type="file"
            accept=".glb,.gltf,.vrm,model/gltf-binary,model/gltf+json"
            className="hidden"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              if (file) onImportAsset(file);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <label className="mt-2 flex min-h-ui-control-md cursor-pointer items-center justify-center gap-2 rounded-ui-md border-line border-dashed border-secondary/30 bg-secondary/8 px-3 py-2 text-ui-caption font-bold text-secondary hover:border-secondary/55 hover:bg-secondary/12">
          <span>上传背景图</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/*"
            multiple
            className="hidden"
            onChange={event => {
              const files = Array.from(event.currentTarget.files || []);
              if (files.length > 0) onBackgroundImagesChange(files);
              event.currentTarget.value = '';
            }}
          />
        </label>
        {backgroundImageCount > 0 && (
          <div className="mt-2 rounded-ui-md border-line border-secondary/20 bg-secondary/8 p-2">
            <div className="truncate text-ui-micro font-bold text-text-main/65">已上传 {backgroundImageCount} 张背景图</div>
            <button
              type="button"
              onClick={onClearBackgroundImages}
              className="mt-1.5 h-7 w-full rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 text-ui-micro font-bold text-text-main/55 hover:border-red-400/30 hover:text-red-300"
            >
              清空背景
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3">
        {isActors ? (
          <div className="flex flex-col gap-2">
            <div className="text-ui-micro font-mono uppercase tracking-wide text-primary/70">内置人物</div>
            {Array.from(actorGroups.entries()).map(([group, assets]) => (
              <section key={group} className="flex flex-col gap-2">
                <div className="mt-1 text-ui-micro font-mono uppercase tracking-wide text-text-main/38">{group}</div>
                {assets.map(asset => (
                  <button
                    key={asset.id}
                    type="button"
                    disabled={!asset.modelUrl}
                    onClick={() => onAddActor(asset.id)}
                    className="group min-h-ui-control-md rounded-ui-md border-line border-border-line/15 bg-bg-input/50 px-3 py-2.5 text-left transition-colors hover:border-primary/35 hover:bg-primary/8 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="block truncate text-ui-label font-black text-text-main/85 group-hover:text-primary">{asset.label}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {generatedProps.length > 0 && (
              <section className="flex flex-col gap-2">
                <div className="text-ui-micro font-mono uppercase tracking-wide text-primary/70">用户模型 / AI 生成</div>
                {generatedProps.map(asset => (
                  <div key={asset.id} className="rounded-ui-md border-line border-primary/20 bg-primary/8 p-2.5">
                    <button
                      type="button"
                      onClick={() => onAddGeneratedProp(asset)}
                      className="group w-full text-left"
                    >
                      <span className="block truncate text-ui-label font-black text-text-main/85 group-hover:text-primary">{asset.label}</span>
                      <span className="block truncate text-ui-caption text-text-main/45">{asset.description}</span>
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDownloadGeneratedProp(asset)}
                        className="h-7 rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 text-ui-micro font-bold text-text-main/55 hover:text-primary"
                      >
                        下载 GLB
                      </button>
                      <button
                        type="button"
                        onClick={() => onOptimizeGeneratedProp(asset.id)}
                        className="h-7 rounded-ui-sm border-line border-primary/25 bg-primary/10 text-ui-micro font-bold text-primary hover:bg-primary/15"
                      >
                        优化
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGeneratedProp(asset.id)}
                        className="col-span-2 h-7 rounded-ui-sm border-line border-red-500/20 bg-red-500/5 text-ui-micro font-bold text-red-300 hover:bg-red-500/10"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            <section className="flex flex-col gap-2">
              <div className="text-ui-micro font-mono uppercase tracking-wide text-secondary/70">内置物品</div>
            </section>
            {Array.from(propGroups.entries()).map(([group, assets]) => (
              <section key={group} className="flex flex-col gap-2">
                <div className="text-ui-micro font-mono uppercase tracking-wide text-secondary/70">{group}</div>
                {assets.map(asset => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => onAddProp(asset.id)}
                    className="group rounded-ui-md border-line border-border-line/15 bg-bg-input/50 px-3 py-2.5 text-left transition-colors hover:border-secondary/35 hover:bg-secondary/8"
                  >
                    <span className="block truncate text-ui-label font-black text-text-main/85 group-hover:text-secondary">{asset.label}</span>
                    <span className="block truncate text-ui-caption text-text-main/45">{asset.description}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
