import type { CSSProperties } from 'react';
import type { FixedTemplateDefinition } from '../../data/fixed-templates';

const THUMBNAIL_TONE_CLASS = {
  light: {
    panel: 'from-white/90 via-slate-100/90 to-slate-200/90',
    accent: 'bg-slate-900/65',
    text: 'text-slate-900',
    muted: 'text-slate-700',
  },
  blue: {
    panel: 'from-sky-400/80 via-cyan-200/80 to-white/85',
    accent: 'bg-sky-900/65',
    text: 'text-sky-950',
    muted: 'text-sky-900/75',
  },
  warm: {
    panel: 'from-amber-300/85 via-orange-200/80 to-rose-100/85',
    accent: 'bg-orange-900/65',
    text: 'text-orange-950',
    muted: 'text-orange-900/75',
  },
  green: {
    panel: 'from-emerald-300/80 via-lime-200/75 to-white/85',
    accent: 'bg-emerald-900/65',
    text: 'text-emerald-950',
    muted: 'text-emerald-900/75',
  },
  purple: {
    panel: 'from-violet-400/80 via-fuchsia-200/75 to-white/85',
    accent: 'bg-violet-950/65',
    text: 'text-violet-950',
    muted: 'text-violet-900/75',
  },
  dark: {
    panel: 'from-zinc-950/95 via-slate-800/90 to-zinc-700/85',
    accent: 'bg-white/70',
    text: 'text-white',
    muted: 'text-white/70',
  },
} as const;

export function FixedThumbnailPreview({
  template,
  variant = 'card',
}: {
  template: FixedTemplateDefinition;
  variant?: 'card' | 'preview';
}) {
  const thumbnail = template.thumbnail ?? {
    title: template.name,
    subtitle: template.category,
    tone: 'light' as const,
    layout: 'product' as const,
  };
  const tone = THUMBNAIL_TONE_CLASS[thumbnail.tone];
  const imageSrc = variant === 'preview'
    ? thumbnail.previewImageSrc || thumbnail.imageSrc
    : thumbnail.imageSrc || thumbnail.previewImageSrc;
  const cardThumbnailStyle: CSSProperties | undefined = variant === 'card'
    ? { aspectRatio: '3 / 4' }
    : undefined;

  if (imageSrc) {
    return (
      <div className={`relative overflow-hidden rounded-ui-md border border-white/15 bg-bg-input shadow-inner ${
        variant === 'preview' ? 'max-h-[72vh]' : 'min-h-[180px]'
      }`} style={cardThumbnailStyle}>
        <img
          src={imageSrc}
          alt={template.name}
          className={`block h-full w-full ${variant === 'preview' ? 'max-h-[72vh] object-contain' : 'object-cover'}`}
          draggable={false}
        />
        {variant === 'card' && (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/18 via-transparent to-white/8" />
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative min-h-[180px] overflow-hidden rounded-ui-md bg-gradient-to-br ${tone.panel} border border-white/30 shadow-inner`}
      style={cardThumbnailStyle}
    >
      <div className="absolute inset-0 opacity-25 bg-[radial-gradient(circle_at_24%_22%,rgba(255,255,255,0.9),transparent_28%),linear-gradient(135deg,rgba(255,255,255,0.2),transparent)]" />
      <div className="absolute inset-3 flex flex-col justify-between">
        <div className="flex items-start justify-between gap-2">
          <div className={`text-[13px] 2xl:text-ui-label font-black tracking-normal ${tone.text} truncate`}>
            {thumbnail.title}
          </div>
          <div className={`h-7 w-7 rounded-full ${tone.accent} shadow-sm`} />
        </div>

        {thumbnail.layout === 'grid' ? (
          <div className="grid grid-cols-3 gap-1.5 w-full max-w-[116px]">
            {Array.from({ length: 9 }).map((_, index) => (
              <div key={index} className={`aspect-square rounded-sm ${tone.accent} ${index % 2 === 0 ? 'opacity-80' : 'opacity-45'}`} />
            ))}
          </div>
        ) : thumbnail.layout === 'detail' ? (
          <div className="flex items-end gap-2">
            <div className={`w-16 h-20 rounded-ui-md ${tone.accent} opacity-75`} />
            <div className="flex-1 flex flex-col gap-1.5 pb-1">
              <div className={`h-2.5 rounded-full ${tone.accent} opacity-65`} />
              <div className={`h-2.5 w-3/4 rounded-full ${tone.accent} opacity-45`} />
              <div className={`h-8 rounded-ui-sm ${tone.accent} opacity-35`} />
            </div>
          </div>
        ) : thumbnail.layout === 'poster' ? (
          <div className="flex items-end justify-between gap-3">
            <div className="flex-1 flex flex-col gap-1.5 pb-1">
              <div className={`h-3 rounded-full ${tone.accent} opacity-70`} />
              <div className={`h-2.5 w-2/3 rounded-full ${tone.accent} opacity-45`} />
            </div>
            <div className={`w-14 h-16 rounded-t-full rounded-b-ui-md ${tone.accent} opacity-80`} />
          </div>
        ) : (
          <div className="flex justify-center">
            <div className={`w-20 h-16 rounded-[42%] ${tone.accent} opacity-75 shadow-sm`} />
          </div>
        )}

        <div className={`text-[10px] 2xl:text-ui-caption font-bold ${tone.muted} truncate`}>
          {thumbnail.subtitle}
        </div>
      </div>
    </div>
  );
}
