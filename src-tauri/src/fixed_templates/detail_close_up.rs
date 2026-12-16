use super::{common_input, common_negative, common_quality, optional, value, FixedTemplateContext};

pub fn build(ctx: &FixedTemplateContext<'_>) -> serde_json::Value {
    serde_json::json!({
      "任务": "电商详情页细节特写图生成",
      "模式": "固定生成",
      "产品": {
        "名称": value(ctx.variables, "productName"),
        "特写重点": optional(value(ctx.variables, "focusPoint")),
        "详情页风格": optional(value(ctx.variables, "detailStyle"))
      },
      "输入": common_input(ctx),
      "输出": {
        "类型": "详情页细节特写图",
        "目标": "展示产品材质、工艺、结构、纹理或关键局部，提升用户对品质的信任",
        "成图范围": "只生成一张细节模块图，不生成整页长图，不生成参数表格"
      },
      "特写策略": {
        "重点来源": "优先使用用户填写的特写重点；若为智能提取指令，则根据产品图自动选择最有购买说服力的真实细节",
        "可展示细节": "面料纹理、走线、边缘、五金、瓶身、按键、接口、结构连接、包装材质、表面光泽等，必须符合产品真实类别",
        "真实边界": "不能生成产品图中不存在或与品类不符的结构，不得把材质改成另一种材质"
      },
      "画面结构": {
        "镜头": "使用商业微距、局部放大、斜侧光或棚拍近景，细节必须清晰锐利",
        "布局": "可采用一个主特写 + 一个小产品全貌参考区，帮助用户理解特写对应位置",
        "背景": "干净、克制、服务细节展示，避免复杂场景抢走注意力",
        "文字": "默认不生成大段文字；如需标注，只生成极少量清晰短标签"
      },
      "参考图规则": {
        "产品图": "决定细节真实来源和颜色材质",
        "参考图": "只参考拍摄风格、背景氛围和构图方式"
      },
      "质量": common_quality(ctx),
      "禁止项": common_negative(),
      "执行要求": "直接生成详情页细节特写图。不要解释，不要输出JSON，不要生成参数说明表。"
    })
}
