import type { WorkflowTextInputConfig } from '../../../workflow-types';
import { normalizeWhiteBackgroundConfig, renderWhiteBackgroundPrompt } from '../../image/white-background/white-background-utils';

export type TextInputSummaryLabels = {
  emptySummary: string;
  filledSummary: string;
  whiteBackgroundSummary?: string;
  clothingTryOnSummary?: string;
};

export const normalizeTextInputConfig = (config?: Partial<WorkflowTextInputConfig>): WorkflowTextInputConfig => ({
  templateId: config?.templateId || 'manual',
  textValue: config?.textValue || '',
  whiteBackground: normalizeWhiteBackgroundConfig(config?.whiteBackground),
  clothingTryOn: {
    productName: config?.clothingTryOn?.productName || '',
    backgroundMode: config?.clothingTryOn?.backgroundMode || 'keep',
    poseMode: config?.clothingTryOn?.poseMode || 'keep',
    customContent: config?.clothingTryOn?.customContent || '',
  },
});

const renderClothingTryOnWorkflowPrompt = (config: NonNullable<WorkflowTextInputConfig['clothingTryOn']>) => {
  const productName = (config.productName || '').trim() || '上传产品图中的产品';
  const backgroundInstruction = config.backgroundMode === 'auto'
    ? [
        '根据产品风格和电商展示需求自动生成适合的背景。',
        '背景应高级、自然，不抢占服装主体，不影响服装轮廓和细节识别。',
        '背景需要跟产品风格一致，可以跟原背景类似，也可以生成更适合展示产品的新背景；人物气质和画面光影必须统一。',
      ].join('\n')
    : [
        '保留参考人物图中的原始背景。',
        '背景空间结构、环境氛围、光线方向、阴影关系和人物所在场景应尽量保持一致。',
        '只替换人物身上的产品，不主动改变背景、场景、道具和环境布局。',
      ].join('\n');
  const poseInstruction = config.poseMode === 'auto'
    ? [
        '可以根据服装展示效果自动优化人物姿势。',
        '姿势必须自然、真实、比例正确，并让产品的关键细节清晰可见。',
        '不得生成夸张、不合理、扭曲或影响产品识别的姿势。',
      ].join('\n')
    : [
        '保留参考人物图中的原始人物姿势、动作、站姿、手部位置、身体朝向、头部角度和镜头关系。',
        '只进行产品换装，不主动改变人物动作。',
      ].join('\n');
  const customContent = (config.customContent || '').trim() || '根据上传的产品图分析产品。';

  return [
    '你是一名专业电商产品换装修图师。请根据上传图片完成真实自然的产品效果图。',
    '',
    '【核心任务】',
    `将产品图中的${productName}自然穿到参考人物身上，生成一张真实、自然、可用于电商展示的成片。`,
    '',
    '【图片使用规则】',
    '1. 产品图是目标服装的唯一真实来源。',
    '必须严格保留产品图中颜色、版型、轮廓、图案、纹理、面料质感、缝线、扣子、拉链、Logo、装饰、下摆、袖口、领口和其他关键识别特征。',
    '',
    '2. 参考人物图是人物形象来源。',
    '需要保留人物的脸部识别特征、发型、身材比例、肤色、气质、年龄感、真实光影和整体自然感。',
    '',
    '3. 如果存在图片索引图，只用于识别产品图、参考图和图片编号，不能出现在最终画面中。',
    '',
    '【产品换装要求】',
    '将目标服装自然穿到人物身上，服装必须贴合人物身体结构。',
    '肩线、领口、袖口、腰线、下摆、褶皱、布料垂坠、遮挡关系和透视必须合理。',
    '服装不能变形、不能换款、不能改色、不能新增产品图中不存在的设计元素。',
    '不得把产品图中的白底、展示模特、无关道具或背景错误复制到最终结果中。',
    '人物手部、头发、配饰和身体与产品之间的遮挡关系必须自然，不能出现穿帮、断裂、扭曲、多余肢体或错误叠加。',
    '',
    '【背景设置】',
    backgroundInstruction,
    '',
    '【姿势设置】',
    poseInstruction,
    '',
    '【用户补充要求】',
    customContent,
    '',
    '【画面质量】',
    '商业摄影质感，真实光影，人物自然，产品细节清晰，主体完整，画面干净高级。',
    '最终结果应适合电商主图、产品展示图或详情页场景使用。',
    '禁止低清晰度、塑料感、脸部变形、身体比例错误、服装错位、服装穿帮、错误文字、水印、边框、拼贴感、明显 AI 痕迹。',
  ].join('\n');
};

export const renderTextInputPrompt = (config: WorkflowTextInputConfig) => {
  const normalizedConfig = normalizeTextInputConfig(config);
  if (normalizedConfig.templateId === 'whiteBackground') {
    return renderWhiteBackgroundPrompt(normalizedConfig.whiteBackground || {});
  }
  if (normalizedConfig.templateId === 'clothingTryOn') {
    return renderClothingTryOnWorkflowPrompt(normalizedConfig.clothingTryOn || {});
  }
  return (normalizedConfig.textValue || '').trim();
};

export const createTextInputSummary = (
  config: WorkflowTextInputConfig,
  labels: TextInputSummaryLabels,
) => {
  if (config.templateId === 'whiteBackground') {
    return labels.whiteBackgroundSummary || labels.filledSummary.replace('{count}', String(renderTextInputPrompt(config).length));
  }
  if (config.templateId === 'clothingTryOn') {
    return labels.clothingTryOnSummary || labels.filledSummary.replace('{count}', String(renderTextInputPrompt(config).length));
  }
  const text = renderTextInputPrompt(config);
  if (!text) return labels.emptySummary;
  return labels.filledSummary.replace('{count}', String(text.length));
};
