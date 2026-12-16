/**
 * 6 种电商视觉风格定义 + 品类自动路由
 * 数据源：ecommerce-img-gen/references/styles_and_routing.md
 */
export interface VisualStyle {
  id: string;
  name: string;
  prompt: string;
  bgDesc: string;
  whitespace: string;
  bestPlatforms: string[];
  bestCategories: string[];
}

export const STYLES: VisualStyle[] = [
  {
    id: 'clean-white',
    name: '极简白底',
    prompt: 'background: #FFFFFF pure white, no gradient, no shadow. Product centered, fills 85% frame. Lighting: soft box, 45° left upper. Style: clean, minimal, professional.',
    bgDesc: '#FFFFFF 纯白',
    whitespace: '30-40%',
    bestPlatforms: ['amazon', 'aliexpress', 'temu', 'lazada'],
    bestCategories: ['数码', '工具', '家居', '工业品'],
  },
  {
    id: 'lifestyle',
    name: '生活场景',
    prompt: 'Background: authentic real-life setting, warm natural lighting. Product integrated into scene, natural placement. Style: authentic, relatable, aspirational.',
    bgDesc: '真实使用场景',
    whitespace: '10-20%',
    bestPlatforms: ['shopee', 'tiktok', 'shein'],
    bestCategories: ['家居', '美妆', '服饰', '母婴'],
  },
  {
    id: 'premium',
    name: '轻奢简约',
    prompt: 'Background: light gray #F0F0F0 or warm beige #F5F0EB. Premium materials visible, elegant styling. Lighting: soft directional, subtle shadow. Style: editorial luxury, sophisticated.',
    bgDesc: '浅灰/米白/莫兰迪',
    whitespace: '40-50%',
    bestPlatforms: ['amazon', 'aliexpress'],
    bestCategories: ['珠宝', '手表', '高客单礼品'],
  },
  {
    id: 'bold',
    name: '活力色彩',
    prompt: 'Background: bold gradient or saturated color block. Product floating with drop shadow, high contrast. Text: large bold fonts, sale tags, discount badges. Style: high energy, impulse-buy, mobile thumb-stopping.',
    bgDesc: '渐变/高饱和色块',
    whitespace: '5-15%',
    bestPlatforms: ['shopee', 'temu', 'tiktok'],
    bestCategories: ['快消', '促销', '节日', '配件'],
  },
  {
    id: 'illustrated',
    name: '手绘插画',
    prompt: 'Style: hand-drawn illustration, flat cartoon. Colors: pastel or vibrant, cohesive palette. Elements: doodles, decorative frames, handwritten text. Mood: cute, fun, approachable, family-friendly.',
    bgDesc: '白底或彩色',
    whitespace: '视风格而定',
    bestPlatforms: ['shopee', 'tiktok'],
    bestCategories: ['儿童', '文具', '礼品', '创意产品'],
  },
  {
    id: 'ugc',
    name: 'UGC快节奏',
    prompt: 'Background: real-life setting, slightly messy, authentic. Product: in-use shot or holding product. Mood: excited, genuine reaction. Style: unpolished, relatable, social proof feel.',
    bgDesc: '随手拍感',
    whitespace: '0-10%',
    bestPlatforms: ['tiktok'],
    bestCategories: ['冲动消费品', '快消'],
  },
];

/**
 * 品类 → 推荐风格路由
 */
export const STYLE_ROUTING: Record<string, string[]> = {
  '消费电子': ['clean-white'],
  '工具数码': ['clean-white'],
  '美妆个护': ['lifestyle'],
  '母婴': ['lifestyle'],
  '服饰时尚': ['lifestyle', 'ugc'],
  '儿童文具': ['illustrated'],
  '礼品珠宝': ['premium'],
  '促销快消': ['bold'],
  '配件': ['bold'],
};
