// FullscreenLightbox: Overlay for viewing generated images at full size

import { useI18n } from '../../i18n';

interface LightboxProps {
  imageUrl: string | null;
  onClose: () => void;
}

export default function FullscreenLightbox({ imageUrl, onClose }: LightboxProps) {
  const { t } = useI18n();
  if (!imageUrl) return null;
  const isUnsafeLocalImageSrc = /^file:\/\//i.test(imageUrl) || /^[a-z]:[\\/]/i.test(imageUrl);

  return (
    <div 
      className="fixed inset-0 z-[100] bg-bg-base/95 backdrop-blur-[50px] flex items-center justify-center p-4 md:p-10 transition-all cursor-zoom-out" 
      onClick={onClose}
      style={{ padding: '40px' }}
    >
      <div 
        className="relative w-full h-full max-w-[90vw] max-h-[90vh] rounded-panel overflow-hidden border-line border-border-line/20 shadow-[0_30px_100px_rgba(0,0,0,0.8)] flex items-center justify-center cursor-default bg-bg-panel/50" 
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute top-4 md:top-6 left-4 md:left-6 px-3 py-1.5 bg-black/60 rounded-btn border border-white/10 text-white/70 font-mono tracking-widest text-[9px] 2xl:text-[10px] uppercase backdrop-blur-md z-10 select-none shadow-btn">
          {t('preview.closeHint')}
        </div>
        
        {isUnsafeLocalImageSrc ? (
          <div className="rounded-panel border border-white/10 bg-white/5 px-6 py-4 text-sm text-white/70">
            {t('preview.localPreviewNotReady')}
          </div>
        ) : (
          <img src={imageUrl} className="max-w-full max-h-full object-contain drop-shadow-[0_0_30px_rgba(0,0,0,0.5)]" />
        )}
        
        <button 
          onClick={onClose}
          className="absolute top-4 md:top-6 right-4 md:right-6 w-10 h-10 2xl:w-12 2xl:h-12 bg-black/50 hover:bg-primary text-white rounded-full flex items-center justify-center backdrop-blur-[20px] transition-all hover:scale-110 active:scale-90 border border-white/20 shadow-btn z-10 group"
        >
          <svg className="w-5 h-5 group-hover:text-white transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
