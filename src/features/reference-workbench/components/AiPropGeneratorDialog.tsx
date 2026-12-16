import { useState, type FormEvent } from 'react';
import {
  type AiPropChatMessage,
} from '../engine/ai-prop-generator';
import type { GeneratedReferencePropAsset } from '../types';

type DialogMessage = AiPropChatMessage & {
  id: string;
};

interface AiPropGeneratorDialogProps {
  open: boolean;
  textModel: string;
  textModelOptions: string[];
  generatedProps: GeneratedReferencePropAsset[];
  onClose: () => void;
  onGenerate: (prompt: string, history: AiPropChatMessage[]) => Promise<GeneratedReferencePropAsset>;
  onTextModelChange: (model: string) => void;
  onAddGeneratedProp: (asset: GeneratedReferencePropAsset) => void;
  onDeleteGeneratedProp: (assetId: string) => void;
  onDownloadGeneratedProp: (asset: GeneratedReferencePropAsset) => void;
}

const createMessageId = () => `ai-prop-message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const createInitialMessages = (): DialogMessage[] => [
  {
    id: createMessageId(),
    role: 'assistant',
    content: '描述想生成的 3D 参考模型，例如“一辆复古小汽车”“一棵枝叶饱满的大树”“一匹站立的马”。我会生成可控的程序化 3D 模型规格。',
  },
];

export default function AiPropGeneratorDialog({
  open,
  textModel,
  textModelOptions,
  generatedProps,
  onClose,
  onGenerate,
  onTextModelChange,
  onAddGeneratedProp,
  onDeleteGeneratedProp,
  onDownloadGeneratedProp,
}: AiPropGeneratorDialogProps) {
  const [messages, setMessages] = useState<DialogMessage[]>(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const modelOptions = Array.from(new Set([
    ...(textModel ? [textModel] : []),
    ...textModelOptions,
  ]));

  if (!open) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const prompt = inputText.trim();
    if (!prompt || isGenerating) return;

    const history = messages.map(({ role, content }) => ({ role, content }));
    const userMessage: DialogMessage = { id: createMessageId(), role: 'user', content: prompt };
    setMessages(previous => [...previous, userMessage]);
    setInputText('');
    setIsGenerating(true);

    try {
      const asset = await onGenerate(prompt, history);
      setMessages(previous => [...previous, {
        id: createMessageId(),
        role: 'assistant',
        content: `已生成「${asset.label}」，包含 ${asset.parts.length} 个几何部件。已放入用户模型 / AI 生成，可加入场景或下载 GLB。`,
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

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
      <div className="flex max-h-[86vh] w-[min(920px,94vw)] overflow-hidden rounded-panel border-line border-primary/25 bg-bg-panel shadow-panel" style={{ backdropFilter: 'var(--panel-blur)' }}>
        <section className="flex min-w-0 flex-1 flex-col border-r-line border-border-line/15">
          <div className="border-b-line border-border-line/15 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-title-sm font-black text-text-main/90">AI 生成模型</div>
                <div className="mt-3 max-w-[380px]">
                  <label className="mb-1.5 block text-ui-micro font-mono uppercase text-text-main/40">
                    生成模型
                  </label>
                  <select
                    value={textModel}
                    onChange={event => onTextModelChange(event.currentTarget.value)}
                    disabled={isGenerating || modelOptions.length === 0}
                    className="h-9 w-full rounded-ui-md border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/78 outline-none transition-colors focus:border-primary/45 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {modelOptions.length === 0 ? (
                      <option value="">未设置文字模型</option>
                    ) : (
                      modelOptions.map(model => (
                        <option key={model} value={model}>{model}</option>
                      ))
                    )}
                  </select>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMessages(createInitialMessages())}
                  disabled={isGenerating}
                  className="h-8 rounded-ui-sm border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/60 hover:border-primary/35 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
                >
                  清空
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded-ui-sm border-line border-border-line/20 bg-bg-input px-3 text-ui-caption font-bold text-text-main/60 hover:border-primary/35 hover:text-primary"
                >
                  关闭
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
            <div className="flex flex-col gap-3">
              {messages.map(message => (
                <div
                  key={message.id}
                  className={`max-w-[86%] rounded-ui-md border-line px-3 py-2 text-ui-caption leading-relaxed ${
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
                  正在生成规格...
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="border-t-line border-border-line/15 p-4">
            <textarea
              value={inputText}
              onChange={event => setInputText(event.currentTarget.value)}
              placeholder="例如：生成一辆复古小汽车，车身圆润，有四个轮子、车窗和车灯。"
              className="h-24 w-full resize-none rounded-ui-md border-line border-border-line/20 bg-bg-input px-3 py-2 text-ui-caption text-text-main/85 outline-none transition-colors placeholder:text-text-main/28 focus:border-primary/45"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <div className="text-ui-micro text-text-main/40">使用几何部件组合生成参考模型，不生成文字贴图、品牌标识或可执行代码。</div>
              <button
                type="submit"
                disabled={isGenerating || !inputText.trim()}
                className="h-9 rounded-ui-md border-line border-primary/35 bg-primary/15 px-4 text-ui-caption font-black text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                生成
              </button>
            </div>
          </form>
        </section>

        <aside className="flex w-[300px] shrink-0 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-ui-caption font-black text-text-main/80">用户模型 / AI 生成</div>
              <div className="font-mono text-ui-micro text-text-main/35">{generatedProps.length}</div>
            </div>
            {generatedProps.length === 0 ? (
              <div className="rounded-ui-md border-line border-border-line/15 bg-bg-input/45 p-3 text-ui-caption text-text-main/45">
                还没有生成的模型。
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {generatedProps.map(asset => (
                  <div key={asset.id} className="rounded-ui-md border-line border-border-line/15 bg-bg-input/55 p-3">
                    <div className="truncate text-ui-caption font-black text-text-main/85">{asset.label}</div>
                    <div className="mt-1 line-clamp-2 text-ui-micro text-text-main/42">{asset.description}</div>
                    <div className="mt-2 grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAddGeneratedProp(asset)}
                        className="h-7 rounded-ui-sm border-line border-secondary/30 bg-secondary/10 text-ui-micro font-bold text-secondary hover:bg-secondary/15"
                      >
                        加入
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadGeneratedProp(asset)}
                        className="h-7 rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 text-ui-micro font-bold text-text-main/55 hover:text-primary"
                      >
                        GLB
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGeneratedProp(asset.id)}
                        className="h-7 rounded-ui-sm border-line border-red-500/20 bg-red-500/5 text-ui-micro font-bold text-red-300 hover:bg-red-500/10"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
