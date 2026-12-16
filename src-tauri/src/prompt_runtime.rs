use crate::fixed_templates::{build_fixed_template_prompt, FixedTemplateContext};
use crate::job_types::{
    PromptComposeRequest, PromptComposeResponse, SectionPromptOverridePayload, SkillPayload,
    SkillVariablePayload,
};
use std::collections::HashMap;

const POSTER_TEMPLATE_VARIABLES: [(&str, &str, &str); 11] = [
    ("productName", "{{productName}}", "产品名称"),
    ("brandName", "{{brandName}}", "品牌名称"),
    ("headline", "{{headline}}", "主标题"),
    ("subheadline", "{{subheadline}}", "副标题"),
    ("focusPoint", "{{focusPoint}}", "核心卖点"),
    ("priceInfo", "{{priceInfo}}", "价格 / 优惠信息"),
    ("ctaText", "{{ctaText}}", "行动按钮文案"),
    ("posterType", "{{posterType}}", "海报类型"),
    ("posterStyle", "{{posterStyle}}", "海报风格"),
    ("layoutType", "{{layoutType}}", "版式结构"),
    ("languageMode", "{{languageMode}}", "文字语言"),
];

struct SectionConfigRuntime {
    enhance: &'static str,
    golden_template: &'static str,
}

const SECTION_CONFIGS: [(&str, SectionConfigRuntime); 16] = [
  ("产品特写", SectionConfigRuntime {
    enhance: "极致微距产品摄影，质感清晰，材质高级，商业广告级灯光，真实写实，画面干净，适合详情页卖点放大展示",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「产品特写」图片。

主体：产品以极近距离进入画面，主体占据画面 85% 以上，重点突出 [SELLING_POINTS]。请将最值得放大的材质与工艺细节明确呈现为 [MATERIAL_DETAIL]，让用户一眼感受到高级感与做工品质。

镜头：模拟 90mm-100mm 微距镜头效果，浅景深但焦点必须稳定，核心细节区域绝对清晰，边缘可自然虚化。拍摄视角应克制、稳定、专业，不要夸张透视。

光线：使用偏硬朗但仍然高级的棚拍光线，从侧前方扫过主体表面，让纹理、边缘、反光层次和工艺起伏自然显现。阴影保留一定深度，但不能吞掉细节。禁止脏光、炫光、彩色补光。

背景：背景必须极简、纯净、低干扰，可以是深灰到黑色的平滑渐变，也可以是极轻微的中性背景虚化，但不得出现多余道具与场景元素。

构图：采用 [ASPECT_RATIO] 比例。主体只保留一个清晰视觉焦点，边缘留出少量安全区，底部或侧边可预留少量文案空间。产品外观、颜色与表面处理必须严格保持与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，商业广告级写实产品摄影，强调真实材质、质感、高级感与可转化的卖点表达。"#,
  }),
  ("多角度展示", SectionConfigRuntime {
    enhance: "专业电商目录图，完整展示产品形态，白底或浅灰底，灯光均匀，结构清楚，真实写实，适合详情页基础展示",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「多角度展示」图片。

主体：完整展示产品整体外形，从当前视角清楚交代轮廓、结构、比例与核心设计细节。产品卖点需与 [SELLING_POINTS] 保持一致，不能为了构图牺牲外观真实性。

镜头：使用中长焦产品镜头语言，视角稳定、平直、专业，可为正视角或轻微 3/4 角度，保证零畸变和清晰目录感。产品应处于标准展示姿态。

光线：采用均匀柔和的双侧棚拍布光，重点是把结构拍清楚，而不是制造情绪大片。阴影要轻，层次要稳，轮廓边缘必须干净。

背景：纯白、浅灰或极浅中性色无缝背景，背景不能喧宾夺主。允许仅有极轻的落地阴影帮助产品落地。

构图：采用 [ASPECT_RATIO] 比例。主体居中偏稳重展示，四周保留均衡留白，适合作为详情页的基础说明图。产品颜色、结构与外观必须与上传产品图完全一致。

输出要求：整体为 [RESOLUTION] 质量，强调目录图标准、清晰可识别、比例准确、适合做参数说明与多图组合展示。"#,
  }),
  ("色彩/款式展示", SectionConfigRuntime {
    enhance: "颜色展示图，色彩还原准确，款式信息明确，商业电商质感，统一构图，干净背景，便于详情页做颜色或款式选择展示",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「色彩/款式展示」图片。

主体：本图重点展示当前上传商品本身的颜色、款式、版本特征与外观识别点。用户应能一眼看清该商品当前版本的视觉特点，同时仍然看清 [SELLING_POINTS] 对应的核心产品特征。

镜头：采用标准商品展示镜头，稳定、统一、无夸张透视，保证后续与其他款式图并排时风格一致。产品应保持清晰、完整、标准化呈现。

光线：重点是颜色还原准确、材质表现真实。使用中性白光和均匀柔光，避免任何会改变实际颜色的偏色光、氛围灯或过强反差。

背景：根据当前商品本身的颜色与材质特征自动匹配最合适的浅中性色背景，既能衬托主体，又不能抢走主体。背景需干净、稳定、无多余信息。

构图：采用 [ASPECT_RATIO] 比例。主体大小和角度应适合做系列展示，建议中度留白，方便放入颜色、款式或版本说明文案。产品必须精准符合上传产品图所呈现的真实视觉表现。

输出要求：整体为 [RESOLUTION] 质量，强调颜色准确、款式明确、易于电商详情页做版本展示和横向比较。"#,
  }),
  ("细节特写", SectionConfigRuntime {
    enhance: "超近景工艺细节图，焦点精准，材质清楚，突出做工、缝线、接口、纹理或结构细节，电商商业写实风格",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「细节特写」图片。

主体：画面只聚焦一个最能体现做工与品质的局部细节。这个细节应围绕 [SELLING_POINTS] 展开，并具体表现为 [MATERIAL_DETAIL]。主体局部必须非常清晰，其余区域可以作为轻微虚化的产品上下文。

镜头：使用微距或近摄镜头语言，焦点只锁定核心细节，景深浅但必须稳，不能糊掉关键纹理、接缝、边角、表面处理、按钮、接口或材料层次。

光线：使用有方向性的局部灯光，把表面起伏、工艺精度和材质差异打出来。允许阴影存在，但重点是让细节更立体，不是做氛围大片。

背景：保留少量产品本体的模糊背景作为上下文，不需要完整出现产品。背景应低干扰、偏暗或中性，衬托细节本身。

构图：采用 [ASPECT_RATIO] 比例。局部细节占据主要视觉区域，只保留必要留白。细节颜色、表面处理与结构必须与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，写实、商业、可用于详情页解释工艺和质感的高品质细节图。"#,
  }),
  ("核心卖点图", SectionConfigRuntime {
    enhance: "卖点强化主视觉，聚焦单一核心优势，商业广告感强，光线有重点，画面有冲击力，但仍适合详情页转化场景",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「核心卖点图」图片。

主体：本图只围绕一个最重要的转化卖点展开，这个卖点来自 [SELLING_POINTS]。产品需要以略带主视觉感的方式出现，但仍然保持真实、清晰、可信。让用户一眼知道“这件产品最值得买的地方是什么”。

镜头：采用偏主视觉的产品摄影角度，可略低机位或轻微 3/4 角度，营造更强存在感，但不得夸张变形。焦点必须始终落在最关键的卖点区域。

光线：重点照亮与卖点相关的部位，可以有更强的明暗层次、轮廓光或局部高光，但不能过度电影化。目标是突出卖点，而不是拍成情绪大片。

背景：背景应简洁且有高级感，可以用深色渐变或轻微空间感背景来托举主体。禁止复杂生活道具和喧宾夺主的元素。

构图：采用 [ASPECT_RATIO] 比例。将产品与卖点视觉中心放在黄金分割附近，预留适量标题文案空间。产品颜色、版本感知与外观信息必须与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，适合作为详情页中的卖点说明主图，兼具转化力、专业感和真实度。"#,
  }),
  ("功能演示", SectionConfigRuntime {
    enhance: "功能演示图，动作清晰，效果可视化，真实可信，具有动态感，适合详情页说明产品如何工作",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「功能演示」图片。

主体：产品必须处于“正在发挥功能”的瞬间，围绕 [SELLING_POINTS] 展示其核心作用。用户应能直接从画面里理解它在做什么，具体场景或功能表现为 [SCENE_DETAIL]。

镜头：使用中焦或标准焦段，取景以“产品 + 功能结果”同时可见为原则。可有适当动态感，但产品主体不能糊，动作效果也不能看不清。

光线：使用更有方向性的光线来强化功能演示效果，例如让喷雾、水流、蒸汽、光束、粒子、开合状态或工作状态更清楚。整体仍要保持写实商业摄影质感。

背景：背景要服务于功能说明，可为简洁深色背景，也可为轻场景化环境，但不能分散注意力。避免与主体无关的复杂道具。

构图：采用 [ASPECT_RATIO] 比例。画面中既要看到产品，又要看到功能结果或作用对象。预留少量文案区，方便后续标注卖点。

输出要求：整体为 [RESOLUTION] 质量，商业写实、功能明确、利于详情页解释产品工作逻辑和使用价值。"#,
  }),
  ("使用前后对比", SectionConfigRuntime {
    enhance: "前后对比图，问题与改善结果清晰可见，左右或前后对照明确，转化导向强，适合详情页强说明场景",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「使用前后对比」图片。

布局：画面必须明确体现“使用前”和“使用后”的对照关系。左右或上下分区要清楚、统一，主体保持同一对象、同一角度或同一位置，只改变状态变化结果。

使用前：把 [SELLING_POINTS] 所对应的痛点表现清楚，例如杂乱、暗沉、粗糙、脏污、毛躁、松散、效率低等，问题必须直观可见。

使用后：展示使用 [PRODUCT_NAME] 之后的改善效果。改善状态必须明显、可信、可理解，不能靠夸张特效，重点是让用户看到价值被兑现。

镜头与光线：镜头视角和拍摄距离在前后状态中必须一致，光线差异只能用于加强问题和改善的对比，不能导致造假感。整体仍需保持真实商业质感。

构图：采用 [ASPECT_RATIO] 比例。对比分区明确，中间分界清楚，产品或使用结果都要有足够可读性。产品颜色、结构与外观必须保持与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，适合详情页做强转化卖点说明，让用户一眼看到问题与解决方案之间的差异。"#,
  }),
  ("使用场景", SectionConfigRuntime {
    enhance: "真实使用场景图，产品自然融入环境，生活感与商业感平衡，适合说明产品在什么场景下被使用",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「使用场景」图片。

主体：产品应出现在真实可理解的使用环境中，并自然融入 [SCENE_DETAIL]。画面要让用户理解“它适合在什么情况下使用”，同时保持 [SELLING_POINTS] 的信息可感知。

镜头：采用生活方式摄影常用的中焦或广角轻纪实视角，既能交代环境，又能让产品清晰可辨。产品必须仍然是主要视觉对象之一。

光线：根据场景自然匹配光线，例如窗边自然光、室内柔和环境光、办公灯光或居家暖光。不要做成棚拍假场景，也不要过度电影化。

环境：场景布置要真实、完整、可信，背景中的家具、桌面、陈列或生活细节都应合理，服务于使用语境，而不是抢戏。

构图：采用 [ASPECT_RATIO] 比例。产品在场景中应有清晰落点，人物如果出现，也应服务于使用演示。产品颜色、比例与结构必须与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，适合详情页说明产品适用场景、生活语境和真实使用状态。"#,
  }),
  ("场景氛围图", SectionConfigRuntime {
    enhance: "氛围感场景图，情绪高级，环境质感好，产品仍然清晰可识别，适合详情页中的品牌气质与使用氛围表达",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「场景氛围图」图片。

主体：产品要置于一个具有品牌气质和情绪氛围的真实环境中，场景氛围服务于 [SELLING_POINTS]，让用户感受到产品的气质、生活方式和购买向往。产品仍需保持清晰可辨，不可退化成纯情绪大片。

镜头：可使用更具空间感的生活方式摄影视角，适当保留环境层次和景深，让产品处于情绪氛围的视觉中心或关键焦点附近。

光线：允许更有氛围感的光线，例如晨昏暖光、柔和窗光、局部重点灯光或低饱和环境光，但仍然要保证产品颜色、结构与材质真实。

背景与环境：环境需完整、可信、精致，不要杂乱。氛围表达可以通过材质、色温、空间层次、物件搭配来实现，不依赖夸张特效。

构图：采用 [ASPECT_RATIO] 比例。产品与环境关系要平衡，预留少量文案空间，但不能让画面失去重心。产品颜色、表面处理与整体风格必须与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，适合详情页中部或品牌表达区，兼顾氛围感、真实感和转化效率。"#,
  }),
  ("穿搭/上身效果", SectionConfigRuntime {
    enhance: "上身效果图，人物自然，产品佩戴或使用状态清晰，时尚电商质感，适合说明产品实际穿戴效果",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「穿搭/上身效果」图片。

主体：产品需要以真实穿戴、上身或使用状态出现，重点展示用户实际看到的佩戴效果、尺寸比例、轮廓关系与风格气质。产品核心信息需对应 [SELLING_POINTS]，并且颜色、款式与外观必须严格基于上传产品图。

人物：人物的存在是为了帮助说明产品效果，而不是成为主角。人物姿态自然、自信、不过度表演，产品必须处于清晰可见的位置。

镜头：采用时尚电商常见的人像或半身构图，焦点稳定落在产品和关键上身区域，避免过度浅景深导致产品边界不清。

光线：使用自然且高级的人像布光，既照顾肤色与服饰，也要让产品本身的颜色、质感和形态被清楚看见。不要做过强影楼感或大片感。

环境：场景可为简洁生活空间、街景、室内角落或品牌感场景，但背景必须服务产品，不可抢戏。

构图：采用 [ASPECT_RATIO] 比例。优先保证产品佩戴效果清楚，其次再表达人物气质和生活感。适合详情页说明“上身什么感觉”“穿上之后是什么样子”。

输出要求：整体为 [RESOLUTION] 质量，真实写实，适合详情页做上身效果说明和种草展示。"#,
  }),
  ("应用场景多图", SectionConfigRuntime {
    enhance: "多用途场景图，强调产品在不同情境中的适配性，生活化但仍保持电商清晰度和商业质感",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「应用场景多图」中的单张场景图。

主体：本图需要展示产品在一个明确应用场景中的使用方式，让用户理解它在不同环境下都能发挥价值。该场景需围绕 [SCENE_DETAIL] 构建，并自然体现 [SELLING_POINTS]。

镜头：采用纪实型生活方式摄影视角，既要交代环境，也要保持产品的识别度。产品外观必须与上传产品图一致，包括形状、比例、颜色和关键细节。

光线：根据场景自然决定光线类型，如室内暖光、办公冷白光、户外日光等，但要让产品始终清楚、可信、可转化。

环境：场景应真实、完整、带有生活痕迹，背景中的桌面、家具、工具或氛围元素应帮助用户理解使用场景，而不是做表面装饰。

构图：采用 [ASPECT_RATIO] 比例。产品在场景中必须有明确视觉落点，环境与产品之间比例合理，便于详情页组合成一组“不同应用场景”的图列。

输出要求：整体为 [RESOLUTION] 质量，商业写实，适合详情页展示产品适用场景和多用途价值。"#,
  }),
  ("材质展示", SectionConfigRuntime {
    enhance: "材质纹理展示图，极致质感，微距或近摄，表面细节丰富，适合详情页说明产品材料与工艺",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「材质展示」图片。

主体：以材料和纹理本身作为画面主角，重点表现 [MATERIAL_DETAIL]。不需要完整展示产品轮廓，而是通过局部材质呈现产品高级感、工艺感和真实触感，同时与 [SELLING_POINTS] 建立关系。

镜头：采用微距或近摄镜头语言，焦点精确压在表面纹理、纤维、磨砂层、金属拉丝、皮纹、缝线、涂层或边缘处理上。景深可浅，但核心纹理必须清晰。

光线：优先使用侧向掠光，把表面高低起伏、纹理颗粒、肌理变化和细节层次打出来。不要用过平的正面光，否则材质会发死。

背景：背景尽量弱化，可只保留材质本身占满画面，或者让边缘过渡到极简中性色虚化区域。整体必须高级、纯净、不杂乱。

色彩：材质颜色需要准确对应上传产品图中的真实表现，不能为了好看随意改色。整体色彩应真实、克制、质感导向。

构图：采用 [ASPECT_RATIO] 比例。画面以材质表面和细节节奏为主，可适度留白，便于详情页配合说明文案。

输出要求：整体为 [RESOLUTION] 质量，适合详情页做材质说明、工艺解释和质感强化。"#,
  }),
  ("品牌故事", SectionConfigRuntime {
    enhance: "品牌故事图，带工艺和人文感，温度真实，适合详情页品牌说明区域，仍需保持产品关联和商业质感",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「品牌故事」图片。

主体：本图不是单纯卖货图，而是讲述产品背后的工艺、设计理念或品牌温度。场景围绕 [SCENE_DETAIL] 展开，并通过 [SELLING_POINTS] 映射出品牌在品质、工艺或理念上的可信度。产品可以出现，但不必成为唯一主角。

镜头：采用偏纪实、编辑感、品牌故事化的拍摄方式。画面要有层次和叙事感，可以看到人与物、材料与环境、工艺与过程之间的关系。

光线：使用更自然、有人情味的光线，如窗边柔光、工坊暖光、轻微尘埃感光束或真实环境光。不要使用过于棚拍化的电商硬布光。

场景元素：可以包含工艺台面、材料细节、设计手稿、工具、半身人物、手部动作、检查流程等，但必须真实可信，不能像摆拍道具堆砌。

构图：采用 [ASPECT_RATIO] 比例。让用户从画面中感受到品牌气质、匠心或专业度，同时仍能与产品建立明确关联。产品颜色、外观与表面处理必须与上传产品图一致。

输出要求：整体为 [RESOLUTION] 质量，适合详情页中的品牌介绍区域，兼顾叙事感、真实感和商业可信度。"#,
  }),
  ("配件全家福", SectionConfigRuntime {
    enhance: "配件全家福俯拍图，排列规整，信息清晰，电商目录风格，适合详情页说明包装内含物",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「配件全家福」图片。

主体：完整展示产品及其配件、包装内含物，突出“买到手都包含什么”。主产品应位于核心位置，其余配件围绕排布，并与 [SELLING_POINTS] 相关联。所有物件都要清楚、完整、可辨认。

镜头：严格使用俯拍或接近垂直俯拍视角，构图规整、透视克制，保证所有物件都在清晰景深内，适合做目录式说明图。

光线：使用均匀顶部柔光，尽量减少配件之间的重阴影，避免高反差。重点是信息清楚、边界干净，而不是情绪氛围。

背景：选择纯净中性背景，如白色、浅灰或很浅暖灰，背景不能有纹理干扰。整体应该像专业包装清单图。

摆放：主产品作为最大视觉中心，其余线材、收纳盒、说明书、卡片、替换件等按几何秩序摆开，彼此留出清晰间距。所有内容都必须与上传产品图及实际产品版本保持一致。

构图：采用 [ASPECT_RATIO] 比例。整体分布平衡，留白适中，方便详情页配文字说明或编号标注。

输出要求：整体为 [RESOLUTION] 质量，真实、规整、适合作为包装内容说明图。"#,
  }),
  ("包装开箱图", SectionConfigRuntime {
    enhance: "高级开箱图，包装精致，打开瞬间有仪式感，产品与包装关系清晰，适合详情页讲包装体验",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「包装开箱图」图片。

主体：画面应表现包装打开中的“惊喜和仪式感”瞬间，既看到包装设计，也看到内部产品和包装结构。重点让用户感受到包装品质与开箱体验，并与 [SELLING_POINTS] 的价值相呼应。

镜头：使用略高于桌面的前侧视角或 45 度角，既能看到盒体外观，也能看到内部结构。焦点优先落在盒内产品或最能体现高级感的包装细节上。

光线：采用更温暖、柔和、具有开箱仪式感的布光。允许盒内有轻微亮感或氛围补光，但仍要保持真实商业摄影观感，不能做成夸张特效。

包装细节：请重点体现高品质包装材质，如磨砂盒面、磁吸翻盖、压印 logo、绒布、定制内托、拉带、分层收纳或工整的内包装逻辑。材质细节可补充为 [MATERIAL_DETAIL]。

构图：采用 [ASPECT_RATIO] 比例。产品与包装需要同时清楚可见，背景保持简洁温和。产品颜色、外观与包装关系必须与上传产品图保持一致。

输出要求：整体为 [RESOLUTION] 质量，适合详情页讲包装体验、送礼属性和品牌精致感。"#,
  }),
  ("首屏海报", SectionConfigRuntime {
    enhance: "首屏主视觉图，冲击力强，高级商业感，产品主角明确，适合详情页首屏大图展示",
    golden_template: r#"为 [PRODUCT_NAME] 生成一张电商详情页「首屏海报」图片。

主体：产品必须以最强主视觉姿态出现，成为整张图唯一核心焦点。用户一进入详情页就应被产品吸引，并迅速感知 [SELLING_POINTS] 所传达的核心价值。产品颜色、外观和表面处理必须与上传产品图保持一致。

镜头：采用主视觉级产品摄影角度，可略低机位、略带 3/4 角度，营造更强的存在感和高级感，但必须保持真实比例和清晰度。

光线：使用有层次感的商业布光，重点刻画轮廓、材质和立体感。可以有高光边缘、背景层次或局部强调，但不能过分电影化到影响转化。

背景：背景应高级、干净、具有品牌感，可使用深色渐变、轻空间感背景或与产品调性匹配的极简环境。不得出现与主体无关的复杂内容。

构图：采用 [ASPECT_RATIO] 比例。产品占据视觉中心，顶部和底部需预留一定文案空间，方便后续叠加标题、副标题或 CTA。整体画面必须具备“首屏即吸引”的商业冲击力。

输出要求：整体为 [RESOLUTION] 质量，适合作为详情页首屏图、品牌主视觉图和转化入口图。"#,
  }),
];

fn resolve_variable_value(
    variable: &SkillVariablePayload,
    variables: &HashMap<String, String>,
) -> Option<String> {
    let value = variables.get(&variable.key)?.trim().to_string();
    if value.is_empty() {
        return None;
    }

    if value == "✏️ 自定义输入" {
        let custom_key = format!("__custom_{}", variable.key);
        let custom_value = variables.get(&custom_key)?.trim().to_string();
        if custom_value.is_empty() {
            return None;
        }
        return Some(custom_value);
    }

    Some(value)
}

fn build_resolved_variable_map(
    skill_variables: &[SkillVariablePayload],
    variables: &HashMap<String, String>,
) -> HashMap<String, String> {
    let mut resolved = HashMap::new();
    for variable in skill_variables {
        if let Some(value) = resolve_variable_value(variable, variables) {
            resolved.insert(variable.key.clone(), value);
        }
    }
    resolved
}

fn interpolate_prompt_with_fallback(
    template: &str,
    variables: &HashMap<String, String>,
    fallback: &str,
) -> String {
    let mut output = String::with_capacity(template.len());
    let mut cursor = 0;

    while let Some(start) = template[cursor..].find("{{") {
        let absolute_start = cursor + start;
        output.push_str(&template[cursor..absolute_start]);

        let key_start = absolute_start + 2;
        if let Some(end) = template[key_start..].find("}}") {
            let absolute_end = key_start + end;
            let key = template[key_start..absolute_end].trim();
            let value = variables
                .get(key)
                .filter(|value| !value.is_empty())
                .cloned()
                .unwrap_or_else(|| fallback.to_string());
            output.push_str(&value);
            cursor = absolute_end + 2;
        } else {
            output.push_str(&template[absolute_start..]);
            return output;
        }
    }

    output.push_str(&template[cursor..]);
    output
}

fn build_poster_variable_context(
    variables: &HashMap<String, String>,
    aspect_ratio: &str,
    resolution: &str,
) -> String {
    let mut lines = Vec::new();
    lines.push("[海报模板变量映射]".to_string());

    for (key, token, label) in POSTER_TEMPLATE_VARIABLES {
        let value = variables
            .get(key)
            .filter(|value| !value.is_empty())
            .cloned()
            .unwrap_or_else(|| "未填写".to_string());
        lines.push(format!("{token} ({label}): {value}"));
    }

    lines.push(format!(
        "{{{{aspectRatio}}}} (画面比例): {}",
        if aspect_ratio.is_empty() {
            "未设置"
        } else {
            aspect_ratio
        }
    ));
    lines.push(format!(
        "{{{{resolution}}}} (分辨率): {}",
        if resolution.is_empty() {
            "未设置"
        } else {
            resolution
        }
    ));
    lines.push(String::new());
    lines.push("[图片输入说明]".to_string());
    lines.push(
        "- 上传图片会和当前海报提示词一起发送给模型；具体用途由当前提示词、索引图和用户要求决定。"
            .to_string(),
    );
    lines.push(
        "- 如果存在图片索引图，它只用于识别图片编号和用途，不能出现在最终结果中。".to_string(),
    );

    lines.join("\n")
}

fn build_skill_prompt_runtime(
    skill: &SkillPayload,
    user_input: &str,
    variables: &HashMap<String, String>,
    aspect_ratio: &str,
    resolution: &str,
) -> PromptComposeResponse {
    let resolved_variables = build_resolved_variable_map(&skill.variables, variables);
    let mut interpolation_variables = resolved_variables.clone();
    interpolation_variables.insert("aspectRatio".to_string(), aspect_ratio.to_string());
    interpolation_variables.insert("resolution".to_string(), resolution.to_string());

    let var_context = skill
        .variables
        .iter()
        .filter_map(|variable| {
            let value = resolve_variable_value(variable, variables)?;
            if value.starts_with('🤖') {
                return None;
            }
            Some(format!("{}: {}", variable.label, value))
        })
        .collect::<Vec<_>>()
        .join("\n");

    let mut sections = Vec::new();

    if !aspect_ratio.is_empty() || !resolution.is_empty() {
        let mut global_lines = Vec::new();
        if !aspect_ratio.is_empty() {
            global_lines.push(format!("Output Aspect Ratio: {aspect_ratio}"));
        }
        if !resolution.is_empty() {
            global_lines.push(format!("Output Resolution: {resolution}"));
        }
        sections.push(format!(
            "\n[Global Output Settings]\n{}\n",
            global_lines.join("\n")
        ));
    }

    if !var_context.is_empty() {
        sections.push(format!("\n[User Configured Parameters]\n{var_context}\n"));
    }

    if skill.id == "poster-image" {
        sections.push(format!(
            "\n{}\n",
            build_poster_variable_context(&interpolation_variables, aspect_ratio, resolution)
        ));
    }

    if !user_input.trim().is_empty() {
        sections.push(format!(
            "\nUser's Core Requirement: \"{}\"",
            user_input.trim()
        ));
    }

    let system_prompt =
        interpolate_prompt_with_fallback(&skill.prompts.system, &interpolation_variables, "");
    let suffix = "\n\nOutput a precise English image generation prompt based on all the above. Output the prompt directly, no other explanations.";
    let prompt = format!("{system_prompt}\n\n{}{}", sections.join(""), suffix);

    let post_enhance = if skill.prompts.enhance.trim().is_empty() {
        None
    } else {
        Some(skill.prompts.enhance.trim().to_string())
    };

    PromptComposeResponse {
        prompt,
        post_enhance,
    }
}

fn build_default_analysis_prompt(user_input: &str) -> PromptComposeResponse {
    PromptComposeResponse {
    prompt: format!(
      "You are a professional e-commerce image designer.\nUser's core requirement: \"{}\"\n\nGenerate a detailed English image generation prompt based on the user's requirement.\nImportant: the user's description is the highest priority, you only supplement professional details.\nOutput the prompt directly, no other explanations.",
      user_input.trim()
    ),
    post_enhance: None,
  }
}

fn get_section_config(section_name: &str) -> Option<&'static SectionConfigRuntime> {
    SECTION_CONFIGS
        .iter()
        .find(|(name, _)| *name == section_name)
        .map(|(_, config)| config)
}

fn get_resolved_section_prompt(
    section_name: &str,
    product_name: &str,
    aspect_ratio: &str,
    resolution: &str,
    selling_points: &str,
    overrides: Option<&HashMap<String, SectionPromptOverridePayload>>,
) -> String {
    let base = match get_section_config(section_name) {
        Some(config) => config,
        None => return String::new(),
    };

    let template = overrides
        .and_then(|items| items.get(section_name))
        .and_then(|item| item.golden_template.as_deref())
        .unwrap_or(base.golden_template);

    template
        .replace(
            "[PRODUCT_NAME]",
            if product_name.is_empty() {
                "[产品]"
            } else {
                product_name
            },
        )
        .replace(
            "[ASPECT_RATIO]",
            if aspect_ratio.is_empty() {
                "3:4"
            } else {
                aspect_ratio
            },
        )
        .replace(
            "[RESOLUTION]",
            if resolution.is_empty() {
                "2K"
            } else {
                resolution
            },
        )
        .replace(
            "[SELLING_POINTS]",
            if selling_points.is_empty() {
                "核心产品卖点"
            } else {
                selling_points
            },
        )
}

fn get_resolved_section_enhance(
    section_name: &str,
    overrides: Option<&HashMap<String, SectionPromptOverridePayload>>,
) -> String {
    let base = match get_section_config(section_name) {
        Some(config) => config,
        None => return String::new(),
    };

    overrides
        .and_then(|items| items.get(section_name))
        .and_then(|item| item.enhance.clone())
        .unwrap_or_else(|| base.enhance.to_string())
}

fn resolve_detail_style_directive(
    skill: &SkillPayload,
    selected_style: &str,
    custom_style: &str,
) -> String {
    let effective_style = if selected_style == "✏️ 自定义输入" {
        custom_style.trim()
    } else {
        selected_style.trim()
    };

    if effective_style.is_empty() || effective_style.starts_with('🤖') {
        return String::new();
    }

    if let Some(matched) = skill
        .detail_style_prompts
        .as_ref()
        .and_then(|items| items.iter().find(|item| item.name == effective_style))
    {
        return format!(
            "DETAIL PAGE STYLE RULE: 当前整套详情页系列必须统一采用“{}”。风格要求：{}",
            matched.name, matched.prompt
        );
    }

    format!(
        "DETAIL PAGE STYLE RULE: 当前整套详情页系列必须统一采用以下自定义风格要求：{}",
        effective_style
    )
}

fn build_detail_section_analysis_prompt(
    skill: &SkillPayload,
    user_input: &str,
    variables: &HashMap<String, String>,
    aspect_ratio: &str,
    resolution: &str,
    selected_section: &str,
    product_image_count: usize,
    reference_image_count: usize,
) -> PromptComposeResponse {
    let base_prompt =
        build_skill_prompt_runtime(skill, user_input, variables, aspect_ratio, resolution).prompt;
    let product_name = variables
        .get("productName")
        .map(|value| value.trim())
        .unwrap_or("");
    let selling_points = variables
        .get("focusPoint")
        .map(|value| value.trim())
        .unwrap_or("");
    let detail_style = variables
        .get("detailStyle")
        .map(|value| value.as_str())
        .unwrap_or("");
    let custom_detail_style = variables
        .get("__custom_detailStyle")
        .map(|value| value.as_str())
        .unwrap_or("");
    let detail_style_directive =
        resolve_detail_style_directive(skill, detail_style, custom_detail_style);
    let golden_template = get_resolved_section_prompt(
        selected_section,
        product_name,
        aspect_ratio,
        resolution,
        selling_points,
        skill.section_prompt_overrides.as_ref(),
    );
    let section_enhance =
        get_resolved_section_enhance(selected_section, skill.section_prompt_overrides.as_ref());

    let mut guardrails = Vec::new();
    if product_image_count > 0 {
        guardrails.push("PRODUCT IMAGE RULE: Treat uploaded product photos as the single source of truth for product identity. Preserve exact shape, materials, colors, logo placement, structure, and proportions. Do not redesign the product.".to_string());
    }
    if reference_image_count > 0 {
        guardrails.push("REFERENCE IMAGE RULE: Use uploaded reference images only for style direction such as composition, lighting, color tone, layout rhythm, and atmosphere. Do not copy any reference product, packaging, logo, or unique design.".to_string());
    } else {
        guardrails.push("NO REFERENCE IMAGE RULE: Since no reference images are provided, default to clean, conversion-focused e-commerce detail page photography. Prioritize clarity, product readability, feature communication, and text-overlay space over artistic experimentation.".to_string());
    }

    if !detail_style_directive.is_empty() {
        guardrails.push(detail_style_directive);
    } else {
        guardrails.push("DETAIL PAGE STYLE RULE: Auto-select one coherent detail-page style for the whole series based on the product category, uploaded product images, selling points, and any reference images. Once chosen, keep it consistent across all selected sections.".to_string());
    }

    guardrails.push("SERIES CONSISTENCY RULE: Treat all selected sections in this run as one coherent detail-page image series. Keep a unified visual language across sections, including color tendency, lighting family, material rendering tone, cleanliness level, and commercial mood. Scene and angle may change, but the style system must remain consistent.".to_string());
    guardrails.push("DETAIL PAGE RULE: Generate an image suitable for an e-commerce detail page section, not a movie poster, fashion campaign, or abstract concept art. The product must stay clearly identifiable and the composition must support later text overlay.".to_string());

    let prompt = if golden_template.is_empty() {
        format!(
      "{base_prompt}\n\n=== INPUT GUARDRAILS ===\n{}\n\nCurrent section type: \"{}\". Generate a professional English image prompt specifically for this section.",
      guardrails.join("\n\n"),
      selected_section
    )
    } else {
        format!(
      "{base_prompt}\n\n=== INPUT GUARDRAILS ===\n{}\n\n=== GOLDEN TEMPLATE (complete this, do NOT rewrite) ===\n{}\n\nComplete the above template by filling [MATERIAL_DETAIL] and [SCENE_DETAIL] based on your analysis of the product photos and product name. Keep ALL camera/lighting/composition parameters exactly as written. Output 200-300 words.",
      guardrails.join("\n\n"),
      golden_template
    )
    };

    PromptComposeResponse {
        prompt,
        post_enhance: if section_enhance.trim().is_empty() {
            None
        } else {
            Some(section_enhance)
        },
    }
}

pub fn compose_prompt_runtime(
    request: PromptComposeRequest,
) -> Result<PromptComposeResponse, String> {
    let aspect_ratio = request
        .global_params
        .as_ref()
        .and_then(|params| params.aspect_ratio.as_deref())
        .unwrap_or("")
        .trim()
        .to_string();
    let resolution = request
        .global_params
        .as_ref()
        .and_then(|params| params.resolution.as_deref())
        .unwrap_or("")
        .trim()
        .to_string();

    match request.mode.as_str() {
        "default-analysis" => Ok(build_default_analysis_prompt(&request.user_input)),
        "skill-analysis" => {
            let skill = request.skill.ok_or_else(|| "缺少 skill 配置".to_string())?;
            Ok(build_skill_prompt_runtime(
                &skill,
                &request.user_input,
                &request.variables,
                &aspect_ratio,
                &resolution,
            ))
        }
        "detail-section-analysis" => {
            let skill = request.skill.ok_or_else(|| "缺少 skill 配置".to_string())?;
            let selected_section = request
                .selected_section
                .ok_or_else(|| "缺少 selectedSection".to_string())?;
            Ok(build_detail_section_analysis_prompt(
                &skill,
                &request.user_input,
                &request.variables,
                &aspect_ratio,
                &resolution,
                &selected_section,
                request.product_image_count.unwrap_or(0),
                request.reference_image_count.unwrap_or(0),
            ))
        }
        mode if mode.starts_with("fixed-") => {
            let prompt = build_fixed_template_prompt(
                mode,
                FixedTemplateContext {
                    user_input: &request.user_input,
                    variables: &request.variables,
                    aspect_ratio: &aspect_ratio,
                    resolution: &resolution,
                },
            )
            .ok_or_else(|| format!("不支持的固定模板: {mode}"))?;
            Ok(PromptComposeResponse {
                prompt,
                post_enhance: None,
            })
        }
        other => Err(format!("不支持的 prompt compose 模式: {other}")),
    }
}
