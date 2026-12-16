import { readLocalImageAsDataUrl, saveImageToFile } from '../../utils/tauri-bridge';

export const MONOCULAR_DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';
export const MONOCULAR_DEPTH_VERSION = 'depth-anything-v2-small-q8-bundled-v4';

type DepthOutput = {
  depth: {
    toBlob: (type?: string, quality?: number) => Promise<Blob>;
  };
};

type DepthEstimator = (image: string) => Promise<DepthOutput>;
type DepthEstimatorRuntime = DepthEstimator & {
  processor?: unknown;
};
type DepthProgress = {
  status?: string;
  progress?: number;
  file?: string;
};

let depthEstimatorPromise: Promise<DepthEstimator> | null = null;

const asProgress = (value: unknown): DepthProgress => (
  value && typeof value === 'object' ? value as DepthProgress : {}
);

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string'
    ? resolve(reader.result)
    : reject(new Error('空间深度图编码失败'));
  reader.onerror = () => reject(reader.error || new Error('空间深度图编码失败'));
  reader.readAsDataURL(blob);
});

const bundledAssetUrl = (relativePath: string) => new URL(relativePath, `${window.location.origin}/`).href;

const getDepthEstimator = (onProgress?: (message: string) => void) => {
  if (!depthEstimatorPromise) {
    depthEstimatorPromise = (async () => {
      const { AutoProcessor, env, pipeline } = await import('@huggingface/transformers');
      env.allowLocalModels = true;
      env.allowRemoteModels = false;
      env.localModelPath = bundledAssetUrl('models/');
      env.useBrowserCache = false;
      // Preload the packaged MJS/WASM pair and hand ORT an in-memory factory.
      // This avoids WebView2 importing the .mjs URL directly while still using
      // only application resources. Tauri CSP explicitly allows this local blob.
      env.useWasmCache = true;
      if (env.backends.onnx.wasm) {
        // Transformers.js 4.x selects the asyncify runtime for this WebView
        // execution path. Pin both files so ORT cannot infer a filename that
        // was not packaged or fall back to a CDN.
        env.backends.onnx.wasm.wasmPaths = {
          mjs: bundledAssetUrl('runtime/onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs'),
          wasm: bundledAssetUrl('runtime/onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm'),
        };
        env.backends.onnx.wasm.numThreads = 1;
        env.backends.onnx.wasm.proxy = false;
      }
      const estimator = await pipeline('depth-estimation', MONOCULAR_DEPTH_MODEL, {
        device: 'wasm',
        dtype: 'q8',
        local_files_only: true,
        progress_callback: (event: unknown) => {
          const progress = asProgress(event);
          if (progress.status === 'progress' && Number.isFinite(progress.progress)) {
            onProgress?.(`正在加载内置空间深度模型 ${Math.round(progress.progress || 0)}%`);
          }
        },
      }) as unknown as DepthEstimatorRuntime;
      // Transformers.js 4.2 metadata discovery skips local models served from
      // an http(s) app origin when remote access is disabled, so the pipeline
      // can be created without its required preprocessor. Load it explicitly
      // from the same packaged model directory.
      if (typeof estimator.processor !== 'function') {
        estimator.processor = await AutoProcessor.from_pretrained(MONOCULAR_DEPTH_MODEL, {
          local_files_only: true,
        });
      }
      if (typeof estimator.processor !== 'function') {
        throw new Error('内置空间深度模型图像处理器初始化失败');
      }
      return estimator;
    })();
    depthEstimatorPromise.catch(() => {
      depthEstimatorPromise = null;
    });
  }
  return depthEstimatorPromise;
};

export const generateMonocularDepthMap = async (input: {
  sourcePath: string;
  targetPath: string;
  onProgress?: (message: string) => void;
}) => {
  input.onProgress?.('正在加载软件内置空间深度模型…');
  const estimator = await getDepthEstimator(input.onProgress);
  const sourceDataUrl = await readLocalImageAsDataUrl(input.sourcePath);
  input.onProgress?.('正在预测近景、中景和远景的相对距离…');
  const result = await estimator(sourceDataUrl);
  const depthDataUrl = await blobToDataUrl(await result.depth.toBlob('image/png'));
  const saved = await saveImageToFile(depthDataUrl, input.targetPath);
  if (!saved) throw new Error(`空间深度图保存失败：${input.targetPath}`);
  return {
    filePath: input.targetPath,
    model: MONOCULAR_DEPTH_VERSION,
  };
};
