/**
 * 7 大跨境电商平台规格常量
 * 数据源：ecommerce-img-gen/references/platform_specs.md
 */
export interface Platform {
  id: string;
  name: string;
  size: string;
  ratio: string;
  bg: string;
  textAllowed: boolean;
  textMaxRatio: string;
  forbidden: string;
}

export const PLATFORMS: Platform[] = [
  { id: 'amazon', name: 'Amazon', size: '2000×2000', ratio: '1:1', bg: '纯白', textAllowed: false, textMaxRatio: '0%', forbidden: '任何文字/LOGO/人物' },
  { id: 'shopee', name: 'Shopee', size: '1024×1024', ratio: '1:1', bg: '白/场景', textAllowed: true, textMaxRatio: '≤20%', forbidden: '误导性定价' },
  { id: 'tiktok', name: 'TikTok Shop', size: '1080×1440', ratio: '3:4', bg: '场景', textAllowed: true, textMaxRatio: '≤15%', forbidden: '过度PS' },
  { id: 'lazada', name: 'Lazada', size: '800×800', ratio: '1:1', bg: '白色', textAllowed: true, textMaxRatio: '≤15%', forbidden: '竞品LOGO' },
  { id: 'aliexpress', name: 'AliExpress', size: '800×800', ratio: '1:1', bg: '白/浅灰', textAllowed: false, textMaxRatio: '0%', forbidden: '主图文字' },
  { id: 'temu', name: 'Temu', size: '1200×1200', ratio: '1:1', bg: '白色', textAllowed: true, textMaxRatio: '≤20%', forbidden: '夸大宣传' },
  { id: 'shein', name: 'SHEIN', size: '1200×1600', ratio: '3:4', bg: '白色', textAllowed: true, textMaxRatio: '≤15%', forbidden: '过多文字' },
];

/**
 * 品类 → 推荐平台 映射
 */
export const CATEGORY_PLATFORM_MAP: Record<string, string[]> = {
  '消费电子': ['amazon', 'shopee'],
  '快消服饰': ['tiktok', 'shein'],
  '低价货品': ['temu'],
  '童装儿童': ['shopee', 'lazada'],
  '时尚快消': ['shein', 'tiktok'],
};
