import { useEffect, useMemo, useRef } from 'react';
import type { AgentMentionCandidate } from './mentions';

interface AgentMentionPickerProps {
  items: AgentMentionCandidate[];
  activeIndex: number;
  loading: boolean;
  error: string;
  skillsLabel: string;
  kmsLabel: string;
  onActiveIndexChange: (index: number) => void;
  onSelect: (candidate: AgentMentionCandidate) => void;
}

export default function AgentMentionPicker({
  items,
  activeIndex,
  loading,
  error,
  skillsLabel,
  kmsLabel,
  onActiveIndexChange,
  onSelect,
}: AgentMentionPickerProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const groups = useMemo(() => ([
    { key: 'builtin-skills', label: '内置 Skills', items: items.filter(item => item.kind === 'skill' && item.source === 'builtin') },
    { key: 'custom-skills', label: '自定义 Skills', items: items.filter(item => item.kind === 'skill' && item.source === 'custom') },
    { key: 'kms', label: kmsLabel, items: items.filter(item => item.kind === 'kms') },
  ]), [items, kmsLabel]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-mention-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  void skillsLabel;
  const badge = (item: AgentMentionCandidate) => {
    if (item.kind === 'kms') return 'KMS';
    return item.source === 'custom' ? '自' : '内';
  };

  return (
    <div id="agent-mention-picker" className="absolute bottom-full left-0 right-0 z-40 mb-2 overflow-hidden rounded-panel border-line border-primary/30 bg-bg-panel/95 shadow-[0_20px_70px_rgba(0,0,0,0.65)] backdrop-blur-2xl">
      <div className="flex items-center justify-between border-b-line border-border-line/15 px-3 py-2 text-[10px] text-text-main/40">
        <span className="font-black text-primary">@</span>
        <span>↑↓ · Enter/Tab · Esc</span>
      </div>
      <div ref={listRef} role="listbox" className="max-h-72 overflow-y-auto p-2 custom-scrollbar">
        {loading && <div className="px-3 py-5 text-center text-xs text-text-main/35">…</div>}
        {!loading && error && <div className="px-3 py-3 text-xs text-red-200/70">{error}</div>}
        {!loading && !error && items.length === 0 && <div className="px-3 py-5 text-center text-xs text-text-main/30">@</div>}
        {!loading && groups.map(group => group.items.length > 0 && (
          <div key={group.key} className="mb-2 last:mb-0">
            <div className="px-2 pb-1 pt-1 text-[9px] font-black uppercase tracking-widest text-text-main/30">{group.label}</div>
            <div className="space-y-1">
              {group.items.map(item => {
                const index = items.findIndex(candidate => candidate.id === item.id);
                const active = index === activeIndex;
                return (
                  <button
                    key={item.id}
                    id={`agent-mention-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-mention-active={active}
                    onMouseEnter={() => onActiveIndexChange(index)}
                    onMouseDown={event => {
                      event.preventDefault();
                      onSelect(item);
                    }}
                    className={`flex w-full items-start gap-3 rounded-btn border-line px-3 py-2 text-left transition-colors ${active ? 'border-primary/35 bg-primary/12' : 'border-transparent hover:bg-bg-input/70'}`}
                  >
                    <span className={`mt-0.5 min-w-8 rounded px-1.5 py-0.5 text-center text-[9px] font-black ${item.kind === 'skill' ? (item.source === 'custom' ? 'bg-amber-300/15 text-amber-100' : 'bg-violet-400/15 text-violet-200') : 'bg-cyan-400/15 text-cyan-200'}`}>{badge(item)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-xs font-bold text-text-main/80">{item.label}</span>
                        {item.kind === 'kms' && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.active ? 'bg-emerald-400' : 'bg-text-main/20'}`} />}
                      </span>
                      {item.description && <span className="mt-1 block truncate text-[10px] text-text-main/35">{item.description}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
