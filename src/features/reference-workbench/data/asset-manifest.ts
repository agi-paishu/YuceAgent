import type { ReferenceActorAsset, ReferencePropAsset } from '../types';
import vroidFemaleModelUrl from '../../../assets/reference-workbench/models/vroid/female/model.vrm?url';
import vroidMaleModelUrl from '../../../assets/reference-workbench/models/vroid/male/model.vrm?url';

export const ACTOR_ASSETS: ReferenceActorAsset[] = [
  {
    id: 'vroid-fem',
    label: '女模型',
    group: '标准骨骼 VRM',
    color: '#c084fc',
    description: 'VRM 女性样例，腿、脚、脚尖为连续骨骼链。',
    source: 'madjin/vrm-samples',
    sourceUrl: 'https://github.com/madjin/vrm-samples',
    license: 'Sample license',
    format: 'vrm',
    status: 'loadable',
    modelUrl: vroidFemaleModelUrl,
  },
  {
    id: 'vroid-masc',
    label: '男模型',
    group: '标准骨骼 VRM',
    color: '#06b6d4',
    description: 'VRM 男性样例，脸部、眼睛和人体骨骼映射完整。',
    source: 'madjin/vrm-samples',
    sourceUrl: 'https://github.com/madjin/vrm-samples',
    license: 'Sample license',
    format: 'vrm',
    status: 'loadable',
    modelUrl: vroidMaleModelUrl,
  },
];

export const PROP_ASSETS: ReferencePropAsset[] = [
  { id: 'table', label: '桌子', group: '家具', description: '方桌，可用于人与产品空间关系', defaultScale: 1 },
  { id: 'chair', label: '椅子', group: '家具', description: '靠背椅，适合坐姿参考', defaultScale: 1 },
  { id: 'sofa', label: '沙发', group: '家具', description: '双人沙发，占位和坐姿参考', defaultScale: 1 },
  { id: 'bed', label: '床', group: '家具', description: '床面和卧姿空间参考', defaultScale: 1 },
  { id: 'window', label: '窗户', group: '空间', description: '墙面窗框，帮助表达室内关系', defaultScale: 1 },
  { id: 'door', label: '门', group: '空间', description: '门洞比例和空间方向参考', defaultScale: 1 },
  { id: 'cabinet', label: '柜子', group: '家具', description: '立柜，用于背景体块关系', defaultScale: 1 },
  { id: 'lamp', label: '台灯', group: '道具', description: '小型道具和桌面关系参考', defaultScale: 1 },
  { id: 'phone', label: '手机', group: '道具', description: '手持或桌面电子产品占位', defaultScale: 1 },
  { id: 'book', label: '书本', group: '道具', description: '书本、册子和薄物体占位', defaultScale: 1 },
  { id: 'platform', label: '地台', group: '几何辅助体', description: '产品或人物站位层级', defaultScale: 1 },
  { id: 'box', label: '几何盒', group: '几何辅助体', description: '通用体块、墙体或产品占位', defaultScale: 1 },
];
