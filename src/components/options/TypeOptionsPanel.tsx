// TypeOptionsPanel: Conditional options shown based on generate type (T1/T2/T3)
// - T2 (详情页): Template selector + section preview
// - T3 (海报): Poster copy input fields

import type { GenerateType } from '../../types';
import { DETAIL_TEMPLATES } from '../../data/templates';

interface TypeOptionsPanelProps {
  generateType: GenerateType;
  selectedTemplate: string;
  posterTitle: string;
  posterSubtitle: string;
  posterCta: string;
  onTemplateChange: (id: string) => void;
  onPosterTitleChange: (text: string) => void;
  onPosterSubtitleChange: (text: string) => void;
  onPosterCtaChange: (text: string) => void;
}

export default function TypeOptionsPanel({
  generateType, selectedTemplate,
  posterTitle, posterSubtitle, posterCta,
  onTemplateChange,
  onPosterTitleChange, onPosterSubtitleChange, onPosterCtaChange,
}: TypeOptionsPanelProps) {
  
  // T1 主图: No extra options needed
  if (generateType === 100) return null;

  // T2 详情页: Template selector
  if (generateType === 200) {
    const template = DETAIL_TEMPLATES.find(t => t.id === selectedTemplate) || DETAIL_TEMPLATES[0];
    
    return (
      <div className="flex flex-col gap-2.5 rounded-panel border-line border-secondary/20 bg-bg-panel/60 p-3 2xl:p-4 shadow-panel transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
        {/* Header */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] 2xl:text-xs font-bold text-secondary tracking-widest uppercase">📄 详情页模板</span>
        </div>

        {/* Template selector */}
        <div className="flex gap-1.5 flex-wrap">
          {DETAIL_TEMPLATES.map(t => (
            <button
              key={t.id}
              onClick={() => onTemplateChange(t.id)}
              className={`px-2.5 py-1.5 rounded-btn text-[9px] 2xl:text-[10px] font-bold tracking-wider transition-all ${
                selectedTemplate === t.id
                  ? 'bg-secondary/20 text-secondary border-line border-secondary/30'
                  : 'bg-bg-input text-text-main/40 border-line border-border-line/10 hover:text-text-main/70'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        {/* Section preview */}
        <div className="text-[9px] text-text-main/40 font-mono">{template.description}</div>
        <div className="flex flex-col gap-1">
          {template.sections.map((section, i) => (
            <div key={i} className="flex items-center gap-2 text-[9px] 2xl:text-[10px]">
              <span className="w-4 h-4 rounded-btn bg-secondary/10 text-secondary flex items-center justify-center text-[8px] font-bold shrink-0">{i + 1}</span>
              <span className="text-text-main/60 flex-1 truncate">{section.name}</span>
              <span className="text-text-main/30 font-mono shrink-0">{section.ratio}</span>
            </div>
          ))}
        </div>
        <div className="text-[8px] text-text-main/30 font-mono mt-1">
          共 {template.sections.length} 个区块，将按顺序依次生成
        </div>
      </div>
    );
  }

  // T3 海报: Copy input
  if (generateType === 300) {
    return (
      <div className="flex flex-col gap-2.5 rounded-panel border-line border-tertiary/20 bg-bg-panel/60 p-3 2xl:p-4 shadow-panel transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
        <span className="text-[10px] 2xl:text-xs font-bold text-tertiary tracking-widest uppercase">🎯 海报文案</span>
        
        <div className="flex flex-col gap-2">
          <input
            type="text"
            value={posterTitle}
            onChange={(e) => onPosterTitleChange(e.target.value)}
            className="bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2 text-text-main text-xs outline-none focus:border-tertiary/50 transition-colors placeholder:text-text-main/25"
            placeholder="主标题：例如 618 狂欢大促"
          />
          <input
            type="text"
            value={posterSubtitle}
            onChange={(e) => onPosterSubtitleChange(e.target.value)}
            className="bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2 text-text-main text-[11px] outline-none focus:border-tertiary/50 transition-colors placeholder:text-text-main/25"
            placeholder="副标题：例如 全场低至 3 折"
          />
          <input
            type="text"
            value={posterCta}
            onChange={(e) => onPosterCtaChange(e.target.value)}
            className="bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2 text-text-main text-[11px] outline-none focus:border-tertiary/50 transition-colors placeholder:text-text-main/25"
            placeholder="行动号召：例如 立即抢购"
          />
        </div>
        
        <div className="text-[8px] text-text-main/30 font-mono">
          文案将作为海报生成的 Prompt 一部分
        </div>
      </div>
    );
  }

  return null;
}
