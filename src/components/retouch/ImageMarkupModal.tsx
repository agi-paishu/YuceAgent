import { useEffect, useRef, useState } from 'react';
import type { ImageItem } from '../../types';
import { ALL_IMAGE_RATIOS, IMAGE_RESOLUTIONS, getSupportedAspectRatios } from '../../utils/gpt-image-size';

/* eslint-disable react-hooks/set-state-in-effect -- This modal intentionally syncs local draft state when the selected source image/result changes. */

type BrushColor = '#facc15' | '#ef4444' | '#3b82f6';
type PaintTool = 'brush' | 'eraser';

export interface MarkupGeneratedImage {
  id: string;
  url: string;
  filePath?: string;
  fileName?: string;
}

interface ImageMarkupModalProps {
  image: ImageItem | null;
  isOpen: boolean;
  isGenerating?: boolean;
  generatedImages?: MarkupGeneratedImage[];
  imageModels?: string[];
  defaultImageModel?: string;
  defaultAspectRatio?: string;
  defaultResolution?: string;
  onGenerate?: (payload: {
    prompt: string;
    markedImageDataUrl: string;
    referenceFiles: File[];
    imageModel: string;
    aspectRatio: string;
    resolution: string;
  }) => Promise<void>;
  onStopGenerate?: () => void;
  onClose: () => void;
  onSave: (dataUrl: string, selectedResult?: MarkupGeneratedImage, dirty?: boolean) => void;
}

const BRUSH_COLORS: { label: string; value: BrushColor; className: string }[] = [
  { label: '黄色', value: '#facc15', className: 'bg-yellow-400' },
  { label: '红色', value: '#ef4444', className: 'bg-red-500' },
  { label: '蓝色', value: '#3b82f6', className: 'bg-blue-500' },
];

const getCanvasPoint = (canvas: HTMLCanvasElement, event: React.PointerEvent<HTMLCanvasElement>) => {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (canvas.width / rect.width),
    y: (event.clientY - rect.top) * (canvas.height / rect.height),
  };
};

const mergeCanvasToDataUrl = (baseCanvas: HTMLCanvasElement, drawCanvas: HTMLCanvasElement) => {
  const merged = document.createElement('canvas');
  merged.width = baseCanvas.width;
  merged.height = baseCanvas.height;
  const ctx = merged.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(baseCanvas, 0, 0);
  ctx.drawImage(drawCanvas, 0, 0);
  return merged.toDataURL('image/png');
};

export default function ImageMarkupModal({
  image,
  isOpen,
  isGenerating = false,
  generatedImages = [],
  imageModels = [],
  defaultImageModel = '',
  defaultAspectRatio = '1:1',
  defaultResolution = '2K',
  onGenerate,
  onStopGenerate,
  onClose,
  onSave,
}: ImageMarkupModalProps) {
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPaintingRef = useRef(false);
  const historyRef = useRef<ImageData[]>([]);
  const [brushColor, setBrushColor] = useState<BrushColor>('#facc15');
  const [brushSize, setBrushSize] = useState(24);
  const [tool, setTool] = useState<PaintTool>('brush');
  const [canvasSize, setCanvasSize] = useState({ width: 1, height: 1 });
  const [cursorPreview, setCursorPreview] = useState({ visible: false, x: 0, y: 0, size: 24 });
  const [prompt, setPrompt] = useState('');
  const [referenceFiles, setReferenceFiles] = useState<File[]>([]);
  const [referencePreviews, setReferencePreviews] = useState<string[]>([]);
  const [selectedImageUrl, setSelectedImageUrl] = useState('');
  const [selectedResultId, setSelectedResultId] = useState('original');
  const [localImageModel, setLocalImageModel] = useState(defaultImageModel);
  const [localAspectRatio, setLocalAspectRatio] = useState(defaultAspectRatio);
  const [localResolution, setLocalResolution] = useState(defaultResolution);
  const [isCanvasDirty, setIsCanvasDirty] = useState(false);

  const pushHistory = () => {
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    historyRef.current = [...historyRef.current.slice(-30), ctx.getImageData(0, 0, canvas.width, canvas.height)];
  };

  useEffect(() => {
    if (!isOpen || !image) return;
    setSelectedImageUrl(image.url);
    setSelectedResultId('original');
    setLocalImageModel(defaultImageModel);
    setLocalAspectRatio(defaultAspectRatio);
    setLocalResolution(defaultResolution);
  }, [defaultAspectRatio, defaultImageModel, defaultResolution, image, isOpen]);

  useEffect(() => {
    if (!isOpen || !image || !selectedImageUrl) return;
    const img = new Image();
    img.onload = () => {
      const width = Math.max(1, img.naturalWidth);
      const height = Math.max(1, img.naturalHeight);
      setCanvasSize({ width, height });

      requestAnimationFrame(() => {
        const baseCanvas = baseCanvasRef.current;
        const drawCanvas = drawCanvasRef.current;
        const baseCtx = baseCanvas?.getContext('2d');
        const drawCtx = drawCanvas?.getContext('2d');
        if (!baseCanvas || !drawCanvas || !baseCtx || !drawCtx) return;
        baseCanvas.width = width;
        baseCanvas.height = height;
        drawCanvas.width = width;
        drawCanvas.height = height;
        baseCtx.clearRect(0, 0, width, height);
        drawCtx.clearRect(0, 0, width, height);
        baseCtx.drawImage(img, 0, 0);
        historyRef.current = [];
        pushHistory();
        setIsCanvasDirty(false);
      });
    };
    img.src = selectedImageUrl;
  }, [image, isOpen, selectedImageUrl]);

  useEffect(() => {
    if (!isOpen || generatedImages.length === 0) return;
    const latest = generatedImages[0];
    setSelectedImageUrl(latest.url);
    setSelectedResultId(latest.id);
  }, [generatedImages, isOpen]);

  useEffect(() => {
    const supportedRatios = getSupportedAspectRatios(localImageModel);
    if (supportedRatios.length > 0 && !supportedRatios.includes(localAspectRatio)) {
      setLocalAspectRatio(supportedRatios[0]);
    }
  }, [localAspectRatio, localImageModel]);

  useEffect(() => {
    return () => {
      referencePreviews.forEach(url => URL.revokeObjectURL(url));
    };
  }, [referencePreviews]);

  useEffect(() => {
    if (!isOpen) {
      setPrompt('');
      setReferenceFiles([]);
      setReferencePreviews([]);
    }
  }, [isOpen]);

  const startPaint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const point = getCanvasPoint(canvas, event);
    updateCursorPreview(event);
    isPaintingRef.current = true;
    canvas.setPointerCapture(event.pointerId);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    ctx.strokeStyle = brushColor;
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    setIsCanvasDirty(true);
  };

  const updateCursorPreview = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const displayScale = rect.width / canvas.width;
    setCursorPreview({
      visible: true,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      size: Math.max(4, brushSize * displayScale),
    });
  };

  const paint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    updateCursorPreview(event);
    if (!isPaintingRef.current) return;
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const point = getCanvasPoint(canvas, event);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  };

  const endPaint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas || !isPaintingRef.current) return;
    isPaintingRef.current = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    pushHistory();
  };

  const undo = () => {
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || historyRef.current.length <= 1) return;
    historyRef.current.pop();
    const previous = historyRef.current[historyRef.current.length - 1];
    ctx.putImageData(previous, 0, 0);
    setIsCanvasDirty(true);
  };

  const save = () => {
    const baseCanvas = baseCanvasRef.current;
    const drawCanvas = drawCanvasRef.current;
    if (!baseCanvas || !drawCanvas) return;
    const dataUrl = mergeCanvasToDataUrl(baseCanvas, drawCanvas);
    const selectedResult = generatedImages.find(item => item.id === selectedResultId);
    if (dataUrl) onSave(dataUrl, selectedResult, isCanvasDirty);
  };

  const handleReferenceUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).filter(file => file.type.startsWith('image/')).slice(0, 5);
    event.target.value = '';
    referencePreviews.forEach(url => URL.revokeObjectURL(url));
    setReferenceFiles(files);
    setReferencePreviews(files.map(file => URL.createObjectURL(file)));
  };

  const removeReference = (index: number) => {
    setReferenceFiles(prev => prev.filter((_, current) => current !== index));
    setReferencePreviews(prev => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed);
      return prev.filter((_, current) => current !== index);
    });
  };

  const handleGenerate = () => {
    if (isGenerating) {
      onStopGenerate?.();
      return;
    }
    const baseCanvas = baseCanvasRef.current;
    const drawCanvas = drawCanvasRef.current;
    if (!baseCanvas || !drawCanvas || !onGenerate) return;
    const dataUrl = mergeCanvasToDataUrl(baseCanvas, drawCanvas);
    if (!dataUrl) return;
    void onGenerate({
      prompt,
      markedImageDataUrl: dataUrl,
      referenceFiles,
      imageModel: localImageModel || defaultImageModel,
      aspectRatio: localAspectRatio,
      resolution: localResolution,
    });
  };

  if (!isOpen || !image) return null;

  const resultThumbnails: MarkupGeneratedImage[] = [
    { id: 'original', url: image.url, fileName: '原图' },
    ...generatedImages,
  ];
  const supportedRatios = getSupportedAspectRatios(localImageModel);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl flex items-center justify-center p-6">
      <div className="w-full max-w-6xl max-h-[92vh] rounded-panel border-line border-primary/30 bg-bg-panel shadow-panel flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b-line border-border-line/20">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-black text-primary tracking-widest">图片精修</span>
            <span className="text-xs text-text-main/40 truncate">{image.file.name}</span>
            <span className="shrink-0 text-[10px] font-mono text-secondary/80 border-line border-secondary/25 bg-secondary/10 px-2 py-1 rounded-btn">
              {canvasSize.width} × {canvasSize.height}
            </span>
          </div>
          <button onClick={onClose} className="px-3 py-1.5 rounded-btn border-line border-border-line/30 text-xs text-text-main/60 hover:text-primary hover:border-primary/40">关闭</button>
        </div>

        <div className="shrink-0 px-4 py-3 border-b-line border-border-line/10 bg-bg-input/35">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-secondary tracking-widest">生成结果</span>
            <span className="text-[10px] text-text-main/40">点击缩略图直接载入画布，替换当前图时使用当前选中图片</span>
          </div>
          <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
            {resultThumbnails.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedImageUrl(item.url);
                  setSelectedResultId(item.id);
                  setIsCanvasDirty(false);
                }}
                className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-btn border-line bg-bg-input ${
                  selectedResultId === item.id ? 'border-secondary shadow-[0_0_18px_rgba(var(--color-secondary)/0.35)]' : 'border-secondary/25 hover:border-secondary/70'
                }`}
                title={item.fileName || '选择生成结果'}
              >
                <img src={item.url} className="h-full w-full object-cover" />
                <span className="absolute left-1 top-1 rounded-btn bg-black/70 px-1 py-0.5 text-[9px] text-white">
                  {index === 0 ? '原图' : index}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-3 border-b-line border-border-line/10 bg-bg-input/40">
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-main/50">颜色</span>
            {BRUSH_COLORS.map(color => (
              <button
                key={color.value}
                onClick={() => { setBrushColor(color.value); setTool('brush'); }}
                className={`w-8 h-8 rounded-full border-2 ${color.className} ${brushColor === color.value && tool === 'brush' ? 'border-white scale-110' : 'border-transparent'} transition-all`}
                title={color.label}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-text-main/50">
            画笔大小
            <input
              type="range"
              min={4}
              max={80}
              value={brushSize}
              onChange={(event) => setBrushSize(Number(event.target.value))}
              className="w-32 accent-primary"
            />
            <span className="w-8 text-primary font-mono">{brushSize}</span>
          </label>
          <button onClick={() => setTool('brush')} className={`px-3 py-2 rounded-btn border-line text-xs ${tool === 'brush' ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border-line/20 text-text-main/50 hover:text-primary'}`}>画笔</button>
          <button onClick={() => setTool('eraser')} className={`px-3 py-2 rounded-btn border-line text-xs ${tool === 'eraser' ? 'border-secondary/50 bg-secondary/15 text-secondary' : 'border-border-line/20 text-text-main/50 hover:text-secondary'}`}>橡皮擦</button>
          <button onClick={undo} className="px-3 py-2 rounded-btn border-line border-border-line/20 text-xs text-text-main/60 hover:text-primary hover:border-primary/40">撤回</button>
          <button onClick={save} className="ml-auto px-5 py-2 rounded-btn bg-primary/20 border-line border-primary/40 text-xs font-bold text-primary hover:bg-primary/30">替换当前图</button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar p-4 bg-black/20">
          <div
            className="relative mx-auto rounded-btn overflow-hidden border-line border-border-line/20 bg-bg-input"
            style={{
              width: `min(100%, ${Math.min(canvasSize.width, 1100)}px)`,
              aspectRatio: `${canvasSize.width} / ${canvasSize.height}`,
            }}
          >
            <canvas ref={baseCanvasRef} className="absolute inset-0 w-full h-full" />
            <canvas
              ref={drawCanvasRef}
              className="absolute inset-0 w-full h-full touch-none cursor-none"
              onPointerDown={startPaint}
              onPointerEnter={updateCursorPreview}
              onPointerMove={paint}
              onPointerLeave={() => setCursorPreview(previous => ({ ...previous, visible: false }))}
              onPointerUp={endPaint}
              onPointerCancel={endPaint}
            />
            {cursorPreview.visible && (
              <div
                className={`pointer-events-none absolute z-10 rounded-full ${
                  tool === 'eraser'
                    ? 'border-2 border-dashed border-white bg-black/10'
                    : 'border border-white/80'
                }`}
                style={{
                  width: cursorPreview.size,
                  height: cursorPreview.size,
                  left: cursorPreview.x - cursorPreview.size / 2,
                  top: cursorPreview.y - cursorPreview.size / 2,
                  backgroundColor: tool === 'brush' ? `${brushColor}44` : undefined,
                  boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
                }}
              />
            )}
          </div>
        </div>

        <div className="shrink-0 border-t-line border-border-line/10 bg-bg-input/45 p-4">
          <div className="mb-3 grid grid-cols-3 gap-2">
            <select
              value={localImageModel}
              onChange={(event) => setLocalImageModel(event.target.value)}
              className="rounded-btn border-line border-border-line/20 bg-bg-panel/80 px-3 py-2 text-xs text-text-main/80 outline-none focus:border-primary/50"
            >
              {(imageModels.length > 0 ? imageModels : [defaultImageModel]).filter(Boolean).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
            <select
              value={localAspectRatio}
              onChange={(event) => setLocalAspectRatio(event.target.value)}
              className="rounded-btn border-line border-border-line/20 bg-bg-panel/80 px-3 py-2 text-xs text-text-main/80 outline-none focus:border-secondary/50"
            >
              {ALL_IMAGE_RATIOS.map(ratio => (
                <option key={ratio} value={ratio} disabled={!supportedRatios.includes(ratio)}>
                  {ratio}{supportedRatios.includes(ratio) ? '' : '（不支持）'}
                </option>
              ))}
            </select>
            <select
              value={localResolution}
              onChange={(event) => setLocalResolution(event.target.value)}
              className="rounded-btn border-line border-border-line/20 bg-bg-panel/80 px-3 py-2 text-xs text-text-main/80 outline-none focus:border-secondary/50"
            >
              {IMAGE_RESOLUTIONS.map(res => (
                <option key={res} value={res}>{res}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-[1fr_220px] gap-3">
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              className="h-24 resize-none rounded-btn border-line border-secondary/25 bg-bg-panel/80 px-3 py-2 text-xs text-text-main/85 outline-none focus:border-secondary/60 custom-scrollbar"
              placeholder="输入精修要求，例如：将黄色涂抹区域改成红色丝绸质感，其他区域保持不变..."
            />
            <div className="flex flex-col gap-2 min-w-0">
              <label className="rounded-btn border-line border-dashed border-primary/30 bg-primary/5 px-3 py-2 text-center text-[11px] font-bold text-primary hover:bg-primary/10 cursor-pointer">
                导入辅助参考图
                <input type="file" multiple accept="image/*" className="hidden" onChange={handleReferenceUpload} />
              </label>
              <div className="flex gap-1.5 overflow-x-auto custom-scrollbar min-h-10">
                {referencePreviews.length === 0 ? (
                  <span className="text-[10px] text-text-main/35">可选，最多 5 张</span>
                ) : referencePreviews.map((url, index) => (
                  <div key={url} className="relative h-10 w-10 shrink-0 overflow-hidden rounded-btn border-line border-border-line/20 bg-bg-input">
                    <img src={url} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeReference(index)}
                      className="absolute right-0 top-0 h-4 w-4 rounded-bl-btn bg-black/80 text-[9px] text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={!onGenerate}
                className={`rounded-btn border-line px-4 py-2 text-xs font-black tracking-widest text-white disabled:opacity-40 ${
                  isGenerating
                    ? 'border-orange-300/40 bg-gradient-to-r from-amber-500 to-red-500'
                    : 'border-secondary/35 bg-gradient-to-r from-primary to-secondary hover:opacity-90'
                }`}
              >
                {isGenerating ? '正在生成-点击停止' : '生成精修图'}
              </button>
            </div>
          </div>
          <div className="mt-2 text-[10px] text-text-main/40">
            生成时会把当前画布作为主参考图；涂抹区域表示需要重点修改，未涂抹区域要求保持不变。
          </div>
        </div>
      </div>
    </div>
  );
}
