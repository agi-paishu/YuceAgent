// Detail page templates data for T2 generation type

export interface DetailTemplate {
  id: string;
  name: string;
  description: string;
  sections: {
    name: string;
    prompt: string;
    ratio: string; // aspect ratio for this section
  }[];
}

export const DETAIL_TEMPLATES: DetailTemplate[] = [
  {
    id: 'standard',
    name: '标准详情页',
    description: '经典电商详情页结构：主图 → 卖点 → 细节 → 参数',
    sections: [
      { name: '头图横幅', prompt: 'A wide banner hero image showcasing the product with key selling points, premium quality feel', ratio: '16:9' },
      { name: '产品特写', prompt: 'Close-up product detail shot, highlighting texture, material and craftsmanship', ratio: '1:1' },
      { name: '使用场景', prompt: 'Lifestyle scene showing the product in everyday use, warm lighting, natural environment', ratio: '3:4' },
      { name: '功能亮点', prompt: 'Infographic-style image highlighting key features and specifications of the product', ratio: '3:4' },
      { name: '尺寸参数', prompt: 'Clean product dimensions and specifications image with measurements annotated', ratio: '3:4' },
    ],
  },
  {
    id: 'fashion',
    name: '服饰详情页',
    description: '服装鞋包：模特展示 → 面料 → 细节 → 尺码',
    sections: [
      { name: '模特全身', prompt: 'Full body model shot wearing the clothing, studio lighting, clean background', ratio: '3:4' },
      { name: '面料特写', prompt: 'Extreme close-up of fabric texture and material detail, showing quality', ratio: '1:1' },
      { name: '穿搭场景', prompt: 'Lifestyle outfit styling scene, street fashion or indoor casual setting', ratio: '3:4' },
      { name: '细节工艺', prompt: 'Detail shots: buttons, stitching, zipper, label, showing craftsmanship', ratio: '1:1' },
      { name: '尺码指南', prompt: 'Size chart and fit guide image with clear measurements', ratio: '3:4' },
    ],
  },
  {
    id: 'food',
    name: '食品详情页',
    description: '食品生鲜：美食展示 → 原料 → 包装 → 营养',
    sections: [
      { name: '美食主图', prompt: 'Appetizing food photography with professional plating, warm lighting', ratio: '1:1' },
      { name: '原料展示', prompt: 'Fresh raw ingredients laid out beautifully, farm-to-table concept', ratio: '3:4' },
      { name: '制作过程', prompt: 'Food preparation process showing freshness and quality control', ratio: '16:9' },
      { name: '包装展示', prompt: 'Product packaging from multiple angles, showing seal and labels', ratio: '1:1' },
      { name: '营养信息', prompt: 'Nutrition facts and ingredients information in clean layout', ratio: '3:4' },
    ],
  },
  {
    id: 'tech',
    name: '数码详情页',
    description: '3C 数码：产品渲染 → 功能 → 对比 → 配件',
    sections: [
      { name: '产品渲染', prompt: 'High-end 3D render style product shot, dark background, dramatic lighting, tech feel', ratio: '16:9' },
      { name: '功能演示', prompt: 'Product feature demonstration image, UI interface or function highlight', ratio: '3:4' },
      { name: '规格对比', prompt: 'Product comparison chart showing advantages over competitors, clean infographic', ratio: '3:4' },
      { name: '配件全家福', prompt: 'Flat lay of all included accessories and packaging contents', ratio: '1:1' },
      { name: '使用场景', prompt: 'Real-world usage scenario, office/home/outdoor setting with the tech product', ratio: '16:9' },
    ],
  },
];
