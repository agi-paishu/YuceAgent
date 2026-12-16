use super::{common_negative, common_quality, optional, value, FixedTemplateContext};

fn select_value<'a>(ctx: &'a FixedTemplateContext<'_>, key: &str) -> &'a str {
    let selected = value(ctx.variables, key);
    if selected == "自定义" {
        let custom_key = format!("__custom_{key}");
        return optional(value(ctx.variables, &custom_key));
    }
    optional(selected)
}

fn image_source_type(ctx: &FixedTemplateContext<'_>) -> &'static str {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => "人物图",
        _ => "白底图",
    }
}

fn image_source_rule(ctx: &FixedTemplateContext<'_>) -> &'static str {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => "上传图是参考人物图。必须将图片中的人物作为唯一参考人物，保留完整人物身份、五官气质、脸型、发型、身材比例、肤色、服装、配饰和整体识别特征；最终画面是同一参考人物在同一套服装下的 5 种姿势拼贴，不要换脸、不要换人、不要重新指定模特主体。",
        _ => "上传图是服装/产品白底图。必须参考上传产品图，将服装自然穿在同一位模特身上，并在 5 个姿势中保持服装颜色、版型、面料、纹理、图案、褶皱、光泽和关键识别点一致；不要复制白底背景，不要把服装做成贴纸或静物平铺。",
    }
}

fn subject_parameter(ctx: &FixedTemplateContext<'_>) -> String {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => "不使用模特主体参数；以上传人物图为唯一人物来源".to_string(),
        _ => select_value(ctx, "subjectStyle").to_string(),
    }
}

pub fn build(ctx: &FixedTemplateContext<'_>) -> serde_json::Value {
    serde_json::json!({
      "任务": "服装五姿势拼贴主图生成",
      "模式": "固定生成",
      "模板": "阳光公寓杂志风五姿势服装穿搭主图",
      "产品与上传图": {
        "上传图类型": image_source_type(ctx),
        "产品名称": value(ctx.variables, "productName"),
        "产品名称使用规则": "产品名称仅用于理解服装品类、穿着方式、面料语义和电商主图目标；不要把产品名称、价格、促销语或任何文字画进主图。",
        "上传图使用规则": image_source_rule(ctx)
      },
      "用户输入融合": {
        "用户提示词输入": optional(ctx.user_input),
        "执行规则": "用户在提示词输入框中的内容必须作为本次生成条件参与服装保留、人物保留、场景、姿势、拼贴布局、光线或限制；如与模板冲突，以用户输入和上传图真实性优先。"
      },
      "可变参数": {
        "模特主体": subject_parameter(ctx),
        "场景风格": select_value(ctx, "sceneStyle"),
        "拼贴布局": select_value(ctx, "collageLayout"),
        "镜头组合": select_value(ctx, "shotMix"),
        "光线氛围": select_value(ctx, "lightingMood"),
        "补充要求": optional(value(ctx.variables, "extraRequirement"))
      },
      "核心画面": {
        "成图规则": "只生成一张最终主图，在同一张图片内展示同一名人物的 5 种不同姿势；不要输出五张独立图片，不要做成九宫格截图，不要让五个姿势像不同人物。",
        "人物一致性": "5 个姿势必须是同一个人，脸部身份、发型、身材比例、肤色和服装保持一致。人物表情放松自信，姿态自然，有真实时尚编辑片的高级感。",
        "姿势组合": "包含站姿、行走感、侧身、坐姿或倚靠姿势，并混合全身照、半身照、特写肖像和服装细节视角；每个姿势都要清楚展示服装廓形和穿着效果。",
        "服装一致性": "所有拼贴分区中的服装必须来自上传图或参考人物图，颜色、材质、版型、图案、纹理、褶皱和关键结构不能漂移。"
      },
      "布局与构图": {
        "总体布局": "杂志风格服装拼贴主图，使用对角白色边框或干净白色分隔线分隔每个姿势，形成有节奏的 lookbook 版面。",
        "拼贴层级": "画面中至少一个主要全身姿势作为视觉中心，其他 4 个姿势作为半身、侧身、肖像或细节补充；主次清楚，服装主体不被边框遮挡。",
        "边框规则": "白色边框要像真实杂志拼贴版式，干净、有对角结构、有设计感，但不能切断头部、脸部、衣摆、袖口、鞋子或服装关键卖点。",
        "主图可用性": "画面可以有摄影感和拼贴感，但整体仍是电商服装主图：服装识别清楚，背景不过度抢主体，不出现文字、logo、价格、水印或促销标签。"
      },
      "场景与光线": {
        "空间": "温暖阳光普照的舒适现代公寓，米色墙壁、现代室内设计、可有悬挂绿色藤蔓和镶框墙艺术，保持干净高级。",
        "光线": "柔和金色时段光线，自然窗户阴影投射在米色墙壁和地面上，电影式暖光与浅景深结合。",
        "氛围": "梦幻的韩国时尚编辑氛围，Pinterest 美学，Instagram fashion lookbook 风格，真实但有精致生活方式感。"
      },
      "摄影与质感": {
        "真实感": "超现实但逼真的时尚摄影，不是插画，不是完全卡通，不是低端拼图模板。",
        "皮肤与面料": "自然皮肤纹理，高细节面料褶皱，服装边缘干净，材质光泽和垂坠真实。",
        "镜头": "浅景深、锐利焦点、柔和电影光，人物眼睛、服装廓形、面料纹理和关键细节清楚。"
      },
      "输出": {
        "类型": "服装穿搭拼贴主图",
        "比例": ctx.aspect_ratio,
        "分辨率": ctx.resolution,
        "要求": "直接生成最终电商主图成图。最终图片应像高质量服装 lookbook 主图，能同时展示同一服装的多姿势穿着效果和细节质感。"
      },
      "质量": common_quality(ctx),
      "禁止项": common_negative(),
      "额外禁止项": [
        "生成文字、标题、Logo、价格、促销语、水印、二维码或乱码",
        "5 个姿势像 5 个不同人物",
        "人物图模式下换脸、换人或改变参考人物完整形象",
        "白底图模式下改变服装颜色、版型、图案、纹理或关键结构",
        "拼贴边框遮挡脸部、衣服主体、衣摆、袖口、鞋子或服装卖点",
        "把一张图错误拆成五张独立输出",
        "普通现实背景、低端影楼拼图、过度卡通、模糊、肢体错误、手指错误"
      ],
      "执行要求": "直接生成最终图片。不要解释，不要输出JSON，不要添加说明文字。"
    })
}
