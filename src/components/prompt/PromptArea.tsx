// PromptArea: Prompt input + generate button

import { useI18n } from '../../i18n';

interface PromptAreaProps {
  promptText: string;
  isGenerating: boolean;
  isGenerateDisabled?: boolean;
  isStopMode?: boolean;
  activeSkillId: string | null;
  aiAnalysisStatus: 'idle' | 'analyzing' | 'done';
  onPromptChange: (text: string) => void;
  onGenerate: () => void;
}

export default function PromptArea({
  promptText, isGenerating, activeSkillId,
  isGenerateDisabled = false,
  isStopMode = false,
  aiAnalysisStatus,
  onPromptChange,
  onGenerate,
}: PromptAreaProps) {
  const { t } = useI18n();
  
  const hasSkill = !!activeSkillId;
  void aiAnalysisStatus;
  const generateDisabled = isGenerateDisabled;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      {/* Prompt textarea */}
      <div className="flex-1 min-h-[140px] rounded-panel border-line border-secondary/30 bg-bg-input p-4 2xl:p-5 focus-within:border-primary/70 transition-all shadow-panel relative flex flex-col">
        <div className="absolute -top-3 left-4 px-2.5 py-1 bg-bg-panel text-ui-caption 2xl:text-ui-label text-primary font-black tracking-normal border-line border-primary/30 rounded-ui-sm transition-colors">
          {t('prompt.title')}
          {hasSkill && <span className="ml-2 text-secondary">{t('prompt.skillHint')}</span>}
        </div>
        <textarea 
          value={promptText}
          onChange={(e) => onPromptChange(e.target.value)}
          className="w-full flex-1 min-h-0 bg-transparent resize-none outline-none text-text-main/92 placeholder:text-text-main/48 text-ui-body 2xl:text-ui-body-lg leading-relaxed font-sans mt-2 custom-scrollbar"
          placeholder={
            hasSkill ? t('prompt.placeholderWithSkill') :
            t('prompt.placeholderFree')
          }
        />
      </div>
      
      {/* Generate button */}
      <button 
        onClick={onGenerate} 
        disabled={generateDisabled}
        className={`w-full py-3.5 2xl:py-4 rounded-btn font-black tracking-widest text-sm 2xl:text-base text-white hover:opacity-90 transition-all transform hover:scale-[1.01] active:scale-[0.99] shadow-btn relative overflow-hidden border-line border-white/20 ${
          generateDisabled
            ? 'bg-gradient-to-r from-slate-600 to-slate-700 opacity-60 cursor-not-allowed'
            : isStopMode
              ? 'bg-gradient-to-r from-red-600 via-red-500 to-orange-500 shadow-[0_0_30px_rgba(248,113,113,0.35)]'
            : 'bg-gradient-to-r from-primary via-tertiary to-secondary shadow-[0_0_30px_rgba(var(--color-primary)/0.4)]'
        }`}
      >
        {!generateDisabled && (
          <span className="absolute inset-0 bg-[linear-gradient(45deg,transparent_25%,rgba(255,255,255,0.2)_50%,transparent_75%,transparent_100%)] bg-[length:250%_250%,100%_100%] animate-[shimmer_2s_infinite] pointer-events-none"></span>
        )}
        <span className="relative z-10 block font-mono">
          {generateDisabled ? t('prompt.wait') : isStopMode ? t('prompt.stopGenerating') : isGenerating ? t('prompt.continueGenerating') : t('prompt.generate')}
        </span>
      </button>
    </div>
  );
}
