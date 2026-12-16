use super::{common_negative, common_quality, optional, value, FixedTemplateContext};

fn select_value<'a>(ctx: &'a FixedTemplateContext<'_>, key: &str) -> &'a str {
    let selected = value(ctx.variables, key);
    if selected == "自定义" {
        let custom_key = format!("__custom_{key}");
        return optional(value(ctx.variables, &custom_key));
    }
    optional(selected)
}

fn image_source_rule(ctx: &FixedTemplateContext<'_>) -> &'static str {
    match value(ctx.variables, "imageSourceType") {
    "人物图" => "将上传图片中的人物作为参考人物，必须保留完整人物形象，包括五官气质、脸型、发型、身材比例、姿态、服装、配饰和整体识别特征；在此基础上融合超现实主义流行艺术奢侈美容杂志封面风格，不要重新发明人物身份。",
    _ => "参考上传的产品白底图，将产品图中的服装或商品穿在模特身上，必须保留产品颜色、材质、版型、图案、纹理、光泽和关键识别特征；不要复制白底背景，不要把产品当作平铺静物。",
  }
}

fn image_source_type(ctx: &FixedTemplateContext<'_>) -> &'static str {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => "人物图",
        _ => "白底图",
    }
}

fn subject_rule(ctx: &FixedTemplateContext<'_>) -> &'static str {
    match value(ctx.variables, "imageSourceType") {
    "人物图" => "人物身份、脸部和完整形象以上传人物图为准；人物主体下拉项只作为风格轻微参考，不能覆盖上传人物。",
    _ => "如果未指定人物主体，默认生成一位具有奢侈美容杂志封面气质的韩国女性模特，并将上传白底产品图中的服装或商品自然穿戴到模特身上。",
  }
}

fn cover_title(ctx: &FixedTemplateContext<'_>) -> String {
    let title = value(ctx.variables, "coverTitle");
    if title.is_empty() {
        "智能生成适合服装和封面气质的短标题".to_string()
    } else {
        title.to_string()
    }
}

pub fn build(ctx: &FixedTemplateContext<'_>) -> serde_json::Value {
    serde_json::json!({
      "任务": "超现实主义流行艺术奢侈美容杂志封面生成",
      "模式": "固定生成",
    "模板": "利希滕斯坦现实融合流行艺术服装海报",
    "产品与上传图": {
      "上传图类型": image_source_type(ctx),
      "服装/产品名称": value(ctx.variables, "productName"),
        "产品名称使用规则": "服装/产品名称仅用于理解品类、穿搭、材质和画面语义；除非它同时出现在封面标题文字中，否则不要把产品名称直接画成额外文字。",
        "产品图使用规则": image_source_rule(ctx)
      },
      "用户输入融合": {
        "用户提示词输入": optional(ctx.user_input),
        "执行规则": "用户在提示词输入框中的内容必须作为本次生成条件参与服装保留、人物保留、构图、标题位置、风格、配色或限制；如与模板冲突，以用户输入和上传图真实性优先。"
    },
    "可变参数": {
      "封面标题文字": cover_title(ctx),
        "人物主体": select_value(ctx, "subjectStyle"),
        "发型": select_value(ctx, "hairstyle"),
        "发尾颜色": select_value(ctx, "hairTipColor"),
        "妆容风格": select_value(ctx, "makeupStyle"),
        "背景配色": select_value(ctx, "backgroundPalette"),
        "标题风格": select_value(ctx, "titleStyle"),
        "配饰风格": select_value(ctx, "accessoryStyle"),
        "补充要求": optional(value(ctx.variables, "extraRequirement"))
      },
      "人物生成规则": {
        "上传图类型规则": subject_rule(ctx),
        "人物造型": "整体呈现引人注目的奢侈美容杂志封面主角。若参数未指定，使用光滑高马尾，发梢渐变为鲜艳钴蓝色；图形流行艺术妆容，眼下浓黑眼线点缀，夸张卡通平滑腮红圆圈，樱桃红光泽嘴唇。",
        "服装保留": "服装或产品必须来自上传图，保持颜色、材质、版型、图案、纹理和光泽；服装需要真实贴合人物身体，不能像贴纸、抠图或漂浮布片。",
        "配饰": "根据配饰风格参数生成，可使用铬球耳环、黄金手镯或高级金属配饰；配饰不能抢过服装和封面标题。"
      },
      "风格与艺术指导": {
        "整体风格": [
          "超现实主义流行艺术奢侈美容杂志封面",
          "大胆的罗伊·利希滕斯坦式流行艺术语言与真人摄影融合",
          "现实生活美学结合漫画半色调圆点和本戴点纹理",
          "高端美容大片质感，不是完全卡通插画",
          "照片级真实皮肤与图形化妆容并存"
        ],
        "质量目标": "8K 电影级锐利焦点，超详细面料光泽，照片级真实感流行艺术肌肤，奢侈杂志封面完成度。"
      },
      "背景与图形系统": {
        "背景": "漫画书风格半色调圆点图案，默认以大胆主黄色晕染至纯净白色，并叠加本戴点纹理；如背景配色选择其他方案，仍保持高饱和、高对比、流行艺术封面感。",
        "图形": "允许使用漫画式粗描边、点阵纹理、爆炸形图形、色块切割和封面式版面框架，但不要遮挡人物脸部和服装关键细节。",
        "禁忌": "不要使用柔和粉彩、普通现实背景、过度写实街拍背景或低端广告贴纸风。"
      },
      "文字与封面版式": {
        "标题文字": "必须使用封面标题文字作为画面中可见的主标题，不要把“文字参数”四个字画进图里。",
        "标题风格": "标题以粗体描边的大胆图形标题呈现，可使用漫画爆炸字、奢侈杂志封面标题或复古流行艺术标题；文字需要清晰可读、拼写正确、与画面透视和图形系统融合。",
        "版式": "标题可以位于画面上方、侧边或人物后方局部穿插，形成真实杂志封面层级。人物脸部和服装主体不能被标题遮挡。",
        "禁止文字": "不要生成随机品牌、乱码、水印、网址、二维码、无意义小字或与封面标题无关的额外长文案。"
      },
      "摄影与质感": {
        "光照": "电影级美容棚拍灯光，面部轮廓清晰，唇部高光真实，服装面料光泽超详细，人物和背景图形边缘锐利。",
        "真实感": "皮肤、服装、金属配饰和发丝保持照片级真实质感，同时叠加流行艺术图形美学。",
        "焦点": "锐利焦点，人物眼部、嘴唇、服装关键纹理和封面标题清楚。"
      },
      "输出": {
        "类型": "流行艺术奢侈美容杂志封面海报",
        "比例": ctx.aspect_ratio,
        "分辨率": ctx.resolution,
        "要求": "直接生成最终海报成图，优先保留上传图真实性和模板美术风格；生成结果必须像可投放的服装/美容杂志封面，而不是普通人像、普通产品图或完全卡通插画。"
      },
      "质量": common_quality(ctx),
      "禁止项": common_negative(),
      "额外禁止项": [
        "柔和粉彩",
        "普通现实背景",
        "完全卡通化",
        "模糊",
        "水印",
        "乱码文字",
        "错误复制白底图背景",
        "服装像贴纸一样贴在人物身上",
        "人物图模式下改变人物身份或破坏完整人物形象"
      ],
      "执行要求": "直接生成最终图片。不要解释，不要输出JSON，不要添加说明文字。"
    })
}
