use super::{common_input, common_negative, common_quality, optional, value, FixedTemplateContext};

pub fn build(ctx: &FixedTemplateContext<'_>) -> serde_json::Value {
    serde_json::json!({
      "任务": "电商详情页使用场景图生成",
      "模式": "固定生成",
      "产品": {
        "名称": value(ctx.variables, "productName"),
        "场景重点": optional(value(ctx.variables, "focusPoint")),
        "详情页风格": optional(value(ctx.variables, "detailStyle"))
      },
      "输入": common_input(ctx),
      "输出": {
        "类型": "详情页使用场景图",
        "目标": "展示产品在真实生活、消费或使用场景中的价值，让用户理解适用场景和购买理由",
        "成图范围": "只生成一张场景模块图，不生成整页长图，不生成参数表格"
      },
      "场景策略": {
        "场景来源": "优先使用用户填写的场景重点；若为智能提取指令，则根据产品图和产品名称选择最合理的电商使用场景",
        "产品一致性": "产品必须来自上传产品图，保持真实颜色、结构、图案和关键识别点，不能被场景替换或弱化",
        "参考图使用": "如有参考图，优先参考其空间氛围、色调、构图、人物姿态或生活方式，但产品仍以产品图为准",
        "可信边界": "场景要真实自然，不夸张，不制造不可信功能，不添加与品类无关的道具"
      },
      "画面结构": {
        "主体": "产品在场景中必须清晰可见，不能被手、人物、道具或背景遮挡关键结构",
        "镜头": "真实商业生活方式摄影，光线自然但有商业质感",
        "版式": "适配当前比例，保留详情页文案安全区，画面不能拥挤",
        "人物": "只有在产品类别和参考图适合时才可出现人物局部或模特，人物不能喧宾夺主"
      },
      "质量": common_quality(ctx),
      "禁止项": common_negative(),
      "执行要求": "直接生成详情页使用场景图。不要解释，不要输出JSON，不要生成参数说明表。"
    })
}
