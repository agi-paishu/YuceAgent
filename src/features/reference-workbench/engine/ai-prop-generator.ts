import type { GeneratedPropPart, GeneratedPropPrimitiveKind, GeneratedReferencePropAsset, Vector3Value } from '../types';
import { BRAND } from '../../../config/brand';

export type AiPropChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

type RawGeneratedProp = {
  name?: unknown;
  description?: unknown;
  defaultScale?: unknown;
  parts?: unknown;
};

type RawGeneratedPart = {
  kind?: unknown;
  label?: unknown;
  color?: unknown;
  position?: unknown;
  rotation?: unknown;
  size?: unknown;
  radius?: unknown;
  radiusTop?: unknown;
  radiusBottom?: unknown;
  tube?: unknown;
  height?: unknown;
};

export const AI_PROP_STORAGE_KEY = 'guanghe_reference_workbench_generated_props';
export const AI_PROP_LIBRARY_CHANGED_EVENT = 'guanghe-reference-ai-props-changed';
export const AI_PROP_ADD_TO_SCENE_EVENT = 'guanghe-reference-ai-prop-add-to-scene';
export const AI_PROP_SELECT_ASSET_EVENT = 'guanghe-reference-ai-prop-select-asset';
export const AI_PROP_ADD_TO_SCENE_REQUEST_KEY = 'guanghe_reference_workbench_add_generated_prop_request';
export const REFERENCE_BUILTIN_MODEL_DIR = 'src/assets/reference-workbench/models/';
export const REFERENCE_USER_ASSET_ROOT = 'user-data/reference-workbench-assets/';
export const REFERENCE_GENERATED_PROP_DIR = `${REFERENCE_USER_ASSET_ROOT}props/generated/`;
export const REFERENCE_UPLOADED_PROP_DIR = `${REFERENCE_USER_ASSET_ROOT}props/uploaded/`;

const allowedKinds: GeneratedPropPrimitiveKind[] = ['box', 'cylinder', 'sphere', 'cone', 'torus'];
const maxPromptHistory = 6;

export type AiPropAssetEventPayload = {
  assetId: string;
  requestId: string;
};

const createId = () => `ai-prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const sanitizeName = (value: unknown, fallback: string) => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return fallback;
  return text.slice(0, 24);
};

const sanitizeDescription = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text.slice(0, 120) : 'AI 生成的程序化 3D 参考模型。';
};

const sanitizeFileToken = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'generated-prop';

const clamp = (value: number, min: number, max: number, fallback: number) => {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
};

const readNumber = (value: unknown, min: number, max: number, fallback: number) =>
  clamp(typeof value === 'number' ? value : Number(value), min, max, fallback);

const readVector = (
  value: unknown,
  fallback: Vector3Value,
  min: number,
  max: number,
): Vector3Value => {
  if (Array.isArray(value)) {
    return {
      x: readNumber(value[0], min, max, fallback.x),
      y: readNumber(value[1], min, max, fallback.y),
      z: readNumber(value[2], min, max, fallback.z),
    };
  }

  if (value && typeof value === 'object') {
    const source = value as Partial<Vector3Value>;
    return {
      x: readNumber(source.x, min, max, fallback.x),
      y: readNumber(source.y, min, max, fallback.y),
      z: readNumber(source.z, min, max, fallback.z),
    };
  }

  return fallback;
};

const sanitizeColor = (value: unknown, fallback: string) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback;
};

const stripJsonFences = (text: string) => text
  .replace(/^\uFEFF/, '')
  .replace(/```(?:json)?/gi, '')
  .replace(/```/g, '')
  .trim();

const normalizeJsonLike = (text: string) => stripJsonFences(text)
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/,\s*([}\]])/g, '$1')
  .replace(/([{,]\s*)([A-Za-z_][\w$-]*)(\s*:)/g, '$1"$2"$3')
  .replace(/:\s*(undefined|NaN|Infinity|-Infinity)(\s*[,}\]])/g, ': null$2');

const extractBalancedJsonBlocks = (text: string) => {
  const blocks: string[] = [];
  let start = -1;
  let stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      if (stack.length === 0) start = index;
      stack.push('}');
      continue;
    }

    if (char === '}' && stack.length > 0) {
      stack.pop();
      if (stack.length === 0 && start >= 0) {
        blocks.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return blocks.sort((a, b) => b.length - a.length);
};

const parseJsonCandidate = (candidate: string) => {
  try {
    return JSON.parse(candidate) as RawGeneratedProp;
  } catch {
    return JSON.parse(normalizeJsonLike(candidate)) as RawGeneratedProp;
  }
};

const isTauriRuntime = () => Boolean((window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const emitTauriEvent = (eventName: string, payload?: unknown) => {
  if (!isTauriRuntime()) return;
  void import('@tauri-apps/api/event')
    .then(({ emit }) => emit(eventName, payload))
    .catch(() => {
      // Cross-window sync is best-effort; localStorage remains the source of truth.
    });
};

const dispatchWindowEvent = (eventName: string, payload?: unknown) => {
  window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
  emitTauriEvent(eventName, payload);
};

export const notifyGeneratedPropsChanged = () => {
  dispatchWindowEvent(AI_PROP_LIBRARY_CHANGED_EVENT);
};

export const requestAddGeneratedPropToScene = (assetId: string) => {
  const payload: AiPropAssetEventPayload = {
    assetId,
    requestId: `add-ai-prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  };
  window.localStorage.setItem(AI_PROP_ADD_TO_SCENE_REQUEST_KEY, JSON.stringify(payload));
  dispatchWindowEvent(AI_PROP_ADD_TO_SCENE_EVENT, payload);
};

export const requestSelectGeneratedPropAsset = (assetId: string) => {
  const payload: AiPropAssetEventPayload = {
    assetId,
    requestId: `select-ai-prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  };
  dispatchWindowEvent(AI_PROP_SELECT_ASSET_EVENT, payload);
};

const createFallbackRawProp = (sourcePrompt: string): RawGeneratedProp => {
  const prompt = sourcePrompt.toLowerCase();
  const name = sanitizeName(sourcePrompt, 'AI 生成模型');
  const make = (parts: RawGeneratedPart[], description: string): RawGeneratedProp => ({
    name,
    description,
    defaultScale: 1,
    parts,
  });

  if (/车|汽车|car|vehicle/.test(prompt)) {
    return make([
      { kind: 'box', label: '车身主体', color: '#ef4444', position: [0, 0.42, 0], size: [1.35, 0.38, 0.58] },
      { kind: 'box', label: '车顶座舱', color: '#f87171', position: [-0.05, 0.72, 0], size: [0.62, 0.34, 0.5] },
      { kind: 'box', label: '前挡风玻璃', color: '#7dd3fc', position: [-0.42, 0.76, 0.01], rotation: [0, 0, -12], size: [0.08, 0.22, 0.46] },
      { kind: 'box', label: '后挡风玻璃', color: '#7dd3fc', position: [0.36, 0.76, 0.01], rotation: [0, 0, 12], size: [0.08, 0.2, 0.46] },
      { kind: 'box', label: '左侧车窗', color: '#38bdf8', position: [-0.04, 0.76, 0.26], size: [0.46, 0.18, 0.035] },
      { kind: 'box', label: '右侧车窗', color: '#38bdf8', position: [-0.04, 0.76, -0.26], size: [0.46, 0.18, 0.035] },
      { kind: 'cylinder', label: '左前轮', color: '#111827', position: [-0.48, 0.22, 0.34], rotation: [90, 0, 0], radius: 0.16, height: 0.08 },
      { kind: 'cylinder', label: '右前轮', color: '#111827', position: [-0.48, 0.22, -0.34], rotation: [90, 0, 0], radius: 0.16, height: 0.08 },
      { kind: 'cylinder', label: '左后轮', color: '#111827', position: [0.48, 0.22, 0.34], rotation: [90, 0, 0], radius: 0.16, height: 0.08 },
      { kind: 'cylinder', label: '右后轮', color: '#111827', position: [0.48, 0.22, -0.34], rotation: [90, 0, 0], radius: 0.16, height: 0.08 },
      { kind: 'sphere', label: '左前灯', color: '#fde68a', position: [-0.7, 0.43, 0.18], radius: 0.055 },
      { kind: 'sphere', label: '右前灯', color: '#fde68a', position: [-0.7, 0.43, -0.18], radius: 0.055 },
      { kind: 'box', label: '后保险杠', color: '#991b1b', position: [0.72, 0.35, 0], size: [0.08, 0.12, 0.56] },
      { kind: 'box', label: '前保险杠', color: '#991b1b', position: [-0.72, 0.35, 0], size: [0.08, 0.12, 0.56] },
    ], '模型未返回 JSON，已按汽车结构生成本地几何参考模型。');
  }

  if (/树|大树|tree|plant/.test(prompt)) {
    return make([
      { kind: 'cylinder', label: '树干', color: '#7c3f12', position: [0, 0.55, 0], radius: 0.13, height: 1.1 },
      { kind: 'cylinder', label: '树干底部', color: '#5c2e10', position: [0, 0.16, 0], radius: 0.18, height: 0.32 },
      { kind: 'sphere', label: '主树冠', color: '#16a34a', position: [0, 1.28, 0], radius: 0.48 },
      { kind: 'sphere', label: '左树冠', color: '#22c55e', position: [-0.36, 1.15, 0.04], radius: 0.34 },
      { kind: 'sphere', label: '右树冠', color: '#15803d', position: [0.36, 1.12, -0.03], radius: 0.34 },
      { kind: 'sphere', label: '上树冠', color: '#4ade80', position: [0.02, 1.62, 0], radius: 0.32 },
      { kind: 'sphere', label: '前树冠', color: '#22c55e', position: [-0.02, 1.17, 0.32], radius: 0.3 },
      { kind: 'sphere', label: '后树冠', color: '#166534', position: [0.02, 1.16, -0.32], radius: 0.3 },
      { kind: 'cylinder', label: '左树枝', color: '#7c3f12', position: [-0.26, 0.9, 0], rotation: [0, 0, 58], radius: 0.04, height: 0.56 },
      { kind: 'cylinder', label: '右树枝', color: '#7c3f12', position: [0.26, 0.9, 0], rotation: [0, 0, -58], radius: 0.04, height: 0.56 },
      { kind: 'cylinder', label: '前树枝', color: '#7c3f12', position: [0, 0.92, 0.22], rotation: [58, 0, 0], radius: 0.035, height: 0.44 },
    ], '模型未返回 JSON，已按大树结构生成本地几何参考模型。');
  }

  if (/马|horse/.test(prompt)) {
    return make([
      { kind: 'box', label: '躯干', color: '#a16207', position: [0, 0.72, 0], size: [0.9, 0.36, 0.42] },
      { kind: 'sphere', label: '胸部', color: '#b7791f', position: [-0.44, 0.76, 0], radius: 0.25 },
      { kind: 'sphere', label: '臀部', color: '#92400e', position: [0.44, 0.75, 0], radius: 0.26 },
      { kind: 'cylinder', label: '脖颈', color: '#a16207', position: [-0.68, 0.98, 0], rotation: [0, 0, -35], radius: 0.09, height: 0.48 },
      { kind: 'sphere', label: '头部', color: '#b7791f', position: [-0.92, 1.15, 0], radius: 0.18 },
      { kind: 'cone', label: '马嘴', color: '#92400e', position: [-1.08, 1.12, 0], rotation: [0, 0, 90], radius: 0.09, height: 0.18 },
      { kind: 'cone', label: '左耳', color: '#7c2d12', position: [-0.9, 1.32, 0.08], rotation: [0, 0, -16], radius: 0.04, height: 0.13 },
      { kind: 'cone', label: '右耳', color: '#7c2d12', position: [-0.9, 1.32, -0.08], rotation: [0, 0, -16], radius: 0.04, height: 0.13 },
      { kind: 'cylinder', label: '左前腿上段', color: '#8b5a2b', position: [-0.36, 0.42, 0.16], radius: 0.06, height: 0.48 },
      { kind: 'cylinder', label: '左前腿下段', color: '#7c2d12', position: [-0.36, 0.18, 0.16], radius: 0.045, height: 0.36 },
      { kind: 'cylinder', label: '右前腿上段', color: '#8b5a2b', position: [-0.36, 0.42, -0.16], radius: 0.06, height: 0.48 },
      { kind: 'cylinder', label: '右前腿下段', color: '#7c2d12', position: [-0.36, 0.18, -0.16], radius: 0.045, height: 0.36 },
      { kind: 'cylinder', label: '左后腿上段', color: '#8b5a2b', position: [0.36, 0.42, 0.16], radius: 0.065, height: 0.48 },
      { kind: 'cylinder', label: '左后腿下段', color: '#7c2d12', position: [0.36, 0.18, 0.16], radius: 0.045, height: 0.36 },
      { kind: 'cylinder', label: '右后腿上段', color: '#8b5a2b', position: [0.36, 0.42, -0.16], radius: 0.065, height: 0.48 },
      { kind: 'cylinder', label: '右后腿下段', color: '#7c2d12', position: [0.36, 0.18, -0.16], radius: 0.045, height: 0.36 },
      { kind: 'cone', label: '尾巴', color: '#3f2a16', position: [0.84, 0.82, 0], rotation: [0, 0, -78], radius: 0.06, height: 0.42 },
      { kind: 'box', label: '鬃毛', color: '#3f2a16', position: [-0.68, 1.08, 0], rotation: [0, 0, -35], size: [0.38, 0.05, 0.08] },
    ], '模型未返回 JSON，已按马的站立结构生成本地几何参考模型。');
  }

  if (/灯|lamp|light/.test(prompt)) {
    return make([
      { kind: 'cylinder', label: '圆形底座', color: '#14b8a6', position: [0, 0.04, 0], radius: 0.22, height: 0.08 },
      { kind: 'cylinder', label: '细灯杆', color: '#0f766e', position: [0, 0.34, 0], radius: 0.035, height: 0.6 },
      { kind: 'cone', label: '灯罩', color: '#facc15', position: [0, 0.72, 0], radius: 0.24, height: 0.24, rotation: [180, 0, 0] },
      { kind: 'sphere', label: '灯泡', color: '#fde68a', position: [0, 0.58, 0], radius: 0.08 },
    ], '模型未返回 JSON，已按台灯结构生成本地几何参考模型。');
  }

  if (/杯|cup|mug/.test(prompt)) {
    return make([
      { kind: 'cylinder', label: '杯身', color: '#38bdf8', position: [0, 0.22, 0], radius: 0.18, height: 0.42 },
      { kind: 'torus', label: '杯口', color: '#7dd3fc', position: [0, 0.44, 0], radius: 0.18, tube: 0.018 },
      { kind: 'torus', label: '杯柄', color: '#0ea5e9', position: [0.19, 0.25, 0], rotation: [90, 0, 0], radius: 0.12, tube: 0.025 },
    ], '模型未返回 JSON，已按杯子结构生成本地几何参考模型。');
  }

  if (/书|book/.test(prompt)) {
    return make([
      { kind: 'box', label: '书本主体', color: '#f97316', position: [0, 0.05, 0], size: [0.56, 0.1, 0.38] },
      { kind: 'box', label: '封面', color: '#fb7185', position: [0, 0.11, 0], size: [0.58, 0.025, 0.4] },
      { kind: 'box', label: '书脊', color: '#7c2d12', position: [-0.3, 0.08, 0], size: [0.035, 0.13, 0.4] },
    ], '模型未返回 JSON，已按书本结构生成本地几何参考模型。');
  }

  if (/架|shelf|rack/.test(prompt)) {
    return make([
      { kind: 'box', label: '上层板', color: '#a855f7', position: [0, 0.72, 0], size: [0.78, 0.08, 0.32] },
      { kind: 'box', label: '中层板', color: '#9333ea', position: [0, 0.42, 0], size: [0.78, 0.08, 0.32] },
      { kind: 'box', label: '下层板', color: '#7e22ce', position: [0, 0.12, 0], size: [0.78, 0.08, 0.32] },
      { kind: 'cylinder', label: '左前立柱', color: '#c084fc', position: [-0.34, 0.38, 0.13], radius: 0.025, height: 0.78 },
      { kind: 'cylinder', label: '右前立柱', color: '#c084fc', position: [0.34, 0.38, 0.13], radius: 0.025, height: 0.78 },
      { kind: 'cylinder', label: '左后立柱', color: '#c084fc', position: [-0.34, 0.38, -0.13], radius: 0.025, height: 0.78 },
      { kind: 'cylinder', label: '右后立柱', color: '#c084fc', position: [0.34, 0.38, -0.13], radius: 0.025, height: 0.78 },
    ], '模型未返回 JSON，已按货架结构生成本地几何参考模型。');
  }

  if (/椅|chair/.test(prompt)) {
    return make([
      { kind: 'box', label: '坐面', color: '#f59e0b', position: [0, 0.42, 0], size: [0.5, 0.08, 0.48] },
      { kind: 'box', label: '靠背', color: '#d97706', position: [0, 0.78, -0.22], size: [0.5, 0.62, 0.08] },
      { kind: 'cylinder', label: '左前椅腿', color: '#92400e', position: [-0.2, 0.2, 0.18], radius: 0.035, height: 0.4 },
      { kind: 'cylinder', label: '右前椅腿', color: '#92400e', position: [0.2, 0.2, 0.18], radius: 0.035, height: 0.4 },
      { kind: 'cylinder', label: '左后椅腿', color: '#92400e', position: [-0.2, 0.2, -0.18], radius: 0.035, height: 0.4 },
      { kind: 'cylinder', label: '右后椅腿', color: '#92400e', position: [0.2, 0.2, -0.18], radius: 0.035, height: 0.4 },
    ], '模型未返回 JSON，已按椅子结构生成本地几何参考模型。');
  }

  if (/桌|table|desk/.test(prompt)) {
    return make([
      { kind: 'box', label: '桌面', color: '#14b8a6', position: [0, 0.68, 0], size: [0.9, 0.08, 0.55] },
      { kind: 'cylinder', label: '左前桌腿', color: '#0f766e', position: [-0.36, 0.34, 0.2], radius: 0.035, height: 0.68 },
      { kind: 'cylinder', label: '右前桌腿', color: '#0f766e', position: [0.36, 0.34, 0.2], radius: 0.035, height: 0.68 },
      { kind: 'cylinder', label: '左后桌腿', color: '#0f766e', position: [-0.36, 0.34, -0.2], radius: 0.035, height: 0.68 },
      { kind: 'cylinder', label: '右后桌腿', color: '#0f766e', position: [0.36, 0.34, -0.2], radius: 0.035, height: 0.68 },
    ], '模型未返回 JSON，已按桌子结构生成本地几何参考模型。');
  }

  return make([
    { kind: 'box', label: '主体盒', color: '#14b8a6', position: [0, 0.22, 0], size: [0.46, 0.42, 0.38] },
    { kind: 'cylinder', label: '圆形底座', color: '#0ea5e9', position: [0, 0.04, 0], radius: 0.32, height: 0.08 },
    { kind: 'sphere', label: '顶部标记', color: '#f97316', position: [0, 0.5, 0], radius: 0.11 },
  ], '模型未返回 JSON，已按通用占位结构生成本地几何参考模型。');
};

const normalizePart = (rawValue: unknown, index: number): GeneratedPropPart | null => {
  if (!rawValue || typeof rawValue !== 'object') return null;
  const raw = rawValue as RawGeneratedPart;
  const kind = typeof raw.kind === 'string' && allowedKinds.includes(raw.kind as GeneratedPropPrimitiveKind)
    ? raw.kind as GeneratedPropPrimitiveKind
    : null;
  if (!kind) return null;

  const label = sanitizeName(raw.label, `部件${index + 1}`);
  const color = sanitizeColor(raw.color, ['#14b8a6', '#f97316', '#38bdf8', '#a855f7'][index % 4] || '#14b8a6');
  const part: GeneratedPropPart = {
    kind,
    label,
    color,
    position: readVector(raw.position, { x: 0, y: 0.25, z: 0 }, -3, 3),
    rotation: readVector(raw.rotation, { x: 0, y: 0, z: 0 }, -360, 360),
  };

  if (kind === 'box') {
    part.size = readVector(raw.size, { x: 0.4, y: 0.4, z: 0.4 }, 0.02, 3);
  }
  if (kind === 'cylinder' || kind === 'sphere' || kind === 'cone' || kind === 'torus') {
    part.radius = readNumber(raw.radius, 0.02, 1.5, 0.16);
  }
  if (kind === 'cylinder' || kind === 'cone') {
    part.height = readNumber(raw.height, 0.02, 3, 0.4);
  }
  if (kind === 'torus') {
    part.tube = readNumber(raw.tube, 0.005, 0.35, 0.025);
  }

  return part;
};

const extractJson = (text: string) => {
  const candidate = stripJsonFences(text);
  try {
    return parseJsonCandidate(candidate);
  } catch {
    // Continue with balanced object extraction below.
  }

  const blocks = extractBalancedJsonBlocks(candidate);
  for (const block of blocks) {
    try {
      return parseJsonCandidate(block);
    } catch {
      // Try next block.
    }
  }

  throw new Error('AI 没有返回可解析的 JSON 对象。');
};

const serializeAssetForPrompt = (asset: GeneratedReferencePropAsset) => JSON.stringify({
  name: asset.label,
  description: asset.description,
  defaultScale: asset.defaultScale,
  parts: asset.parts,
}, null, 2);

export const buildAiPropGenerationPrompt = (
  userInput: string,
  history: AiPropChatMessage[],
  baseAsset?: GeneratedReferencePropAsset | null,
) => {
  const recentHistory = history.slice(-maxPromptHistory)
    .map(message => `${message.role === 'user' ? '用户' : '助手'}：${message.content}`)
    .join('\n');
  const baseModel = baseAsset ? serializeAssetForPrompt(baseAsset) : '';

  return `你是 ${BRAND.appName} 参考工作台的 AI 3D 参考模型规划器。请根据用户描述，生成一个可控的程序化 3D 模型 JSON，不要输出解释。

用途：生成图片参考图里的空间参考模型，如汽车、大树、马、桌椅、箱子、相框、台灯、书本、杯子、支架、展示台、窗框、货架和其他场景物体。

严格规则：
1. 只能使用这些 primitive: box, cylinder, sphere, cone, torus。
2. 根据模型复杂度使用足够数量的 parts；复杂模型应拆出关键结构和细节，不要为了减少部件而合并成大块。
3. 可以用多部件组合表达较复杂模型，例如车身/车窗/车轮/车灯、树干/树枝/树冠、动物躯干/头部/腿/尾巴、蹄子/耳朵/鬃毛/尾端等细节。
4. 不生成真人、文字贴图、品牌 Logo、材质贴图、透明玻璃材质或任意代码。
5. 所有尺寸单位为米，整体应适合作为参考工作台里的可移动模型，默认不要超过 3 米。
6. color 必须是 #RRGGBB。
7. position/rotation/size 使用三元数组 [x,y,z]，rotation 单位是度。
8. 尽量让模型从正面或 3/4 视角可识别，关键结构要拆成清晰部件，避免只返回一个大盒子。
9. 只返回 JSON，不要 markdown，不要注释，不要解释，不要道歉；第一个字符必须是 {，最后一个字符必须是 }。
${baseAsset ? '10. 本次是二次优化任务：必须基于下方“当前模型 JSON”修改，保留用户没有要求修改的部件，并返回优化后的完整 JSON，不要只返回 patch。' : ''}

JSON schema:
{
  "name": "中文短名称",
  "description": "一句话说明",
  "defaultScale": 1,
  "parts": [
    {
      "kind": "box",
      "label": "部件名称",
      "color": "#14b8a6",
      "position": [0, 0.3, 0],
      "rotation": [0, 0, 0],
      "size": [0.4, 0.2, 0.4]
    }
  ]
}

shape 字段说明：
- box 必须有 size。
- cylinder 必须有 radius 和 height。
- sphere 必须有 radius。
- cone 必须有 radius 和 height。
- torus 必须有 radius 和 tube。

最近对话：
${recentHistory || '无'}

${baseAsset ? `当前模型 JSON：\n${baseModel}\n` : ''}

用户本次需求：
${userInput.trim()}`;
};

export const createGeneratedPropAssetFromModelText = (
  modelText: string,
  sourcePrompt: string,
): GeneratedReferencePropAsset => {
  let raw: RawGeneratedProp;
  let fromFallback = false;
  try {
    raw = extractJson(modelText);
  } catch {
    raw = createFallbackRawProp(sourcePrompt);
    fromFallback = true;
  }
  const id = createId();
  const label = sanitizeName(raw.name, 'AI 生成模型');
  let parts = Array.isArray(raw.parts)
    ? raw.parts.map(normalizePart).filter((part): part is GeneratedPropPart => Boolean(part))
    : [];

  if (parts.length === 0 && !fromFallback) {
    raw = createFallbackRawProp(sourcePrompt);
    parts = Array.isArray(raw.parts)
      ? raw.parts.map(normalizePart).filter((part): part is GeneratedPropPart => Boolean(part))
      : [];
  }

  if (parts.length === 0) {
    throw new Error('AI 返回的模型规格没有可用部件。');
  }

  const fileToken = `${sanitizeFileToken(label)}-${id.slice(-6)}`;
  return {
    id,
    label,
    group: 'AI 生成',
    description: sanitizeDescription(raw.description),
    sourcePrompt: sourcePrompt.trim(),
    createdAt: Date.now(),
    storagePath: `${REFERENCE_GENERATED_PROP_DIR}${fileToken}.json`,
    glbFileName: `${fileToken}.glb`,
    defaultScale: readNumber(raw.defaultScale, 0.2, 3, 1),
    parts,
  };
};

export const readGeneratedPropsFromStorage = (): GeneratedReferencePropAsset[] => {
  try {
    const raw = window.localStorage.getItem(AI_PROP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => (
      item
      && typeof item.id === 'string'
      && typeof item.label === 'string'
      && Array.isArray(item.parts)
    )) as GeneratedReferencePropAsset[];
  } catch {
    return [];
  }
};

export const writeGeneratedPropsToStorage = (assets: GeneratedReferencePropAsset[]) => {
  window.localStorage.setItem(AI_PROP_STORAGE_KEY, JSON.stringify(assets));
  notifyGeneratedPropsChanged();
};
