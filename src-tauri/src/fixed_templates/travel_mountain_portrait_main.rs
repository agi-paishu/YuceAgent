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
    "人物图" => "上传图是参考人物图。必须将图片中的人物作为唯一参考人物，保留完整人物身份、五官气质、脸型、发型、身材比例、肤色、服装、配饰和整体识别特征；允许将人物自然置入山间旅行观景台场景，但不要换脸、不要换人、不要改变原服装核心外观。",
    _ => "上传图是服装/产品白底图。必须参考上传产品图，将服装自然穿在所选人物身上，严格保持服装颜色、版型、材质、纹理、图案、剪裁、廓形和关键识别点；不要复制白底背景，不要让服装像贴纸、抠图或漂浮布片。",
  }
}

fn subject_parameter(ctx: &FixedTemplateContext<'_>) -> String {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => "不使用人物参数；以上传人物图为唯一人物来源".to_string(),
        _ => select_value(ctx, "subjectStyle").to_string(),
    }
}

fn outfit_parameter(ctx: &FixedTemplateContext<'_>) -> String {
    match value(ctx.variables, "imageSourceType") {
        "人物图" => {
            "以上传人物图中的原始穿着为准；不得用下拉穿着风格覆盖参考人物服装".to_string()
        }
        _ => select_value(ctx, "outfitStyle").to_string(),
    }
}

pub fn build(ctx: &FixedTemplateContext<'_>) -> serde_json::Value {
    serde_json::json!({
      "任务": "电影级山谷旅行人像主图生成",
      "模式": "固定生成",
      "模板": "黄金时刻山间观景台旅行服装主图",
      "产品与上传图": {
        "上传图类型": image_source_type(ctx),
        "服装/产品名称": value(ctx.variables, "productName"),
        "产品名称使用规则": "服装/产品名称仅用于理解服装品类、穿着方式、面料语义、户外旅行场景和电商主图目标；不要把产品名称、标题、价格、促销语或任何文字画进主图。",
        "上传图使用规则": image_source_rule(ctx)
      },
      "用户输入融合": {
        "用户提示词输入": optional(ctx.user_input),
        "执行规则": "用户在提示词输入框中的内容必须作为本次生成条件参与服装保留、人物保留、山谷环境、姿态、光线、构图或限制；如与模板冲突，以用户输入和上传图真实性优先。"
      },
      "可变参数": {
        "人物参数": subject_parameter(ctx),
        "人物穿着": outfit_parameter(ctx),
        "人物姿态": select_value(ctx, "poseStyle"),
        "山谷场景": select_value(ctx, "sceneStyle"),
        "光线氛围": select_value(ctx, "lightingMood"),
        "构图": select_value(ctx, "compositionStyle"),
        "补充要求": optional(value(ctx.variables, "extraRequirement"))
      },
      "核心画面": {
        "画面定位": "一张电影级旅行摄影人像主图，人物站在木制山间观景台上，俯瞰郁郁葱葱的翡翠色山谷和尖锐山脊。整体是可用于服装商品展示的高端旅行生活方式主图。",
        "人物动作": "人物在木制栏杆旁自然站立或轻靠栏杆，可双臂伸展、侧头远望或自然回望，姿态冷静、成熟、松弛且有旅行大片感；不要生硬摆拍，不要过度夸张。",
        "商品可见性": "服装或穿搭必须清楚可见，身体不要太小，衣领、袖口、腰线、下摆、面料纹理、图案和颜色需要真实清晰；场景可以壮阔，但不能抢走服装主图的识别重点。",
        "真实融合": "人物、服装、木制栏杆和山谷环境必须共享同一光源、阴影方向、空气透视和色彩氛围；服装边缘干净，没有抠图边、漂浮感或贴纸感。"
      },
      "场景与环境": {
        "地点": "木制山间观景台，前景有真实木纹栏杆和平台，远处是层层叠叠的翡翠山谷、热带绿植、尖锐山脊和逐渐隐去的远山。",
        "天空": "鲜艳蓝天与柔软白灰色巨型蓬松云层形成对比，云层被温暖金色阳光照亮，整体明亮但不过曝。",
        "光线": "黄金时刻，强烈阳光穿透巨大云层，形成绚丽阳光射线、体积光和大气透视；人物脸部、头发、肩部和服装边缘有自然轮廓光。",
        "风动": "头发和衣物有轻微山风吹动，表现真实旅行现场感，不要让衣服结构变形。"
      },
      "摄影与构图": {
        "镜头": "专业单反旅行摄影质感，广角构图，HDR 光照，锐利焦点，自然肤色，真实阴影，电影级调色。",
        "空间层次": "前景人物与木栏杆清楚，中景观景台有沉浸感，远景山脉层层后退并带有空气透视，形成深邃电影深度。",
        "主图构图": "推荐 3:4 竖构图；人物位于视觉焦点或黄金分割点，服装主体完整，头部、手臂、衣摆和鞋子不要被裁切。",
        "质感": "自然皮肤纹理、高细节面料褶皱、真实木材纹理、丰富自然植被纹理和云层体积感。"
      },
      "风格与艺术指导": {
        "整体风格": [
          "超写实旅行摄影",
          "电影级黄金时刻山谷人像",
          "奢华时尚编辑氛围",
          "户外服装电商主图",
          "鲜艳绿色与蓝色、温暖金色阳光、高级自然肤色"
        ],
        "质量目标": "8K 品质，专业单反画质，HDR 光照，真实阴影，大气透视，服装商品可识别且具有高端旅行生活方式感染力。"
      },
      "输出": {
        "类型": "服装旅行人像主图",
        "推荐比例": "3:4",
        "比例": ctx.aspect_ratio,
        "分辨率": ctx.resolution,
        "要求": "直接生成最终电商主图成图。最终图片应像高质量旅行服装主图，既有壮阔山谷和电影光线，也能清楚展示上传服装或参考人物穿搭。"
      },
      "质量": common_quality(ctx),
      "禁止项": common_negative(),
      "额外禁止项": [
        "生成文字、标题、Logo、价格、促销语、水印、二维码或乱码",
        "人物过小导致服装看不清",
        "山谷背景抢走服装主体",
        "人物图模式下换脸、换人或改变参考人物完整形象",
        "白底图模式下改变服装颜色、版型、材质、图案、纹理或关键结构",
        "复制白底图背景",
        "服装像贴纸、抠图或漂浮布片",
        "过度卡通、低端旅拍、模糊、肢体错误、手指错误、透视错误"
      ],
      "执行要求": "直接生成最终图片。不要解释，不要输出JSON，不要添加说明文字。"
    })
}
