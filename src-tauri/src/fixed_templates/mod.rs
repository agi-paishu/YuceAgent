use serde_json::Value;
use std::collections::HashMap;

mod apparel_collage_main;
mod black_gold_fashion_cover;
mod brand_concept_kv_poster;
mod brand_poster;
mod detail_close_up;
mod detail_selling_point;
mod detail_use_scene;
mod editorial_brand_poster;
mod fashion_editorial_seated_detail;
mod gen_z_product_vertical_poster;
mod gen_z_summer_collage_poster;
mod luxury_commercial_product_main;
mod pop_art_beauty_cover;
mod selling_point_hero;
mod sport_fashion_dynamic_main;
mod summer_fresh_product_fashion_main;
mod three_d_white_bg;
mod travel_mountain_portrait_main;
mod universal_detail_page_long;
mod white_bg_main;

pub struct FixedTemplateContext<'a> {
    pub user_input: &'a str,
    pub variables: &'a HashMap<String, String>,
    pub aspect_ratio: &'a str,
    pub resolution: &'a str,
}

fn value<'a>(variables: &'a HashMap<String, String>, key: &str) -> &'a str {
    variables.get(key).map(|value| value.trim()).unwrap_or("")
}

fn optional(value: &str) -> &str {
    if value.trim().is_empty() {
        "无"
    } else {
        value.trim()
    }
}

fn image_text_language(ctx: &FixedTemplateContext<'_>) -> String {
    let selected = value(ctx.variables, "imageTextLanguage");
    if selected == "自定义" {
        return optional(value(ctx.variables, "__custom_imageTextLanguage")).to_string();
    }
    if selected.trim().is_empty() {
        return "中文".to_string();
    }
    optional(selected).to_string()
}

fn common_input(ctx: &FixedTemplateContext<'_>) -> Value {
    serde_json::json!({
      "参考图": "如有上传则必须严格参考",
      "提取内容": "仅产品本体",
      "忽略内容": "无关背景、无关道具、错误文字、水印、畸变结构",
      "用户补充要求": optional(ctx.user_input),
      "模板补充要求": optional(value(ctx.variables, "extraRequirement")),
      "优先级": "用户补充要求最高，其次参考图真实外观，其次模板规则"
    })
}

fn common_quality(ctx: &FixedTemplateContext<'_>) -> Value {
    serde_json::json!({
      "分辨率": ctx.resolution,
      "比例": ctx.aspect_ratio,
      "图片文字语言": format!("图片中的文字为【{}】", image_text_language(ctx)),
      "清晰度": "高",
      "边缘": "清晰",
      "噪点": "无",
      "商业标准": "电商可投放成图"
    })
}

fn common_negative() -> Vec<&'static str> {
    vec![
        "产品变形",
        "多个无关主体",
        "错乱文字",
        "水印",
        "低清晰度",
        "明显AI瑕疵",
        "不相关道具",
        "背景抢主体",
        "比例错误",
        "颜色明显偏离参考图",
    ]
}

pub fn build_fixed_template_prompt(mode: &str, ctx: FixedTemplateContext<'_>) -> Option<String> {
    let value = match mode {
        "fixed-white-bg-main" => white_bg_main::build(&ctx),
        "fixed-3d-white-bg" => three_d_white_bg::build(&ctx),
        "fixed-detail-selling-point" => detail_selling_point::build(&ctx),
        "fixed-detail-close-up" => detail_close_up::build(&ctx),
        "fixed-detail-use-scene" => detail_use_scene::build(&ctx),
        "fixed-universal-detail-page-long" => universal_detail_page_long::build(&ctx),
        "fixed-fashion-editorial-seated-detail" => fashion_editorial_seated_detail::build(&ctx),
        "fixed-luxury-commercial-product-main" => luxury_commercial_product_main::build(&ctx),
        "fixed-summer-fresh-product-fashion-main" => summer_fresh_product_fashion_main::build(&ctx),
        "fixed-sport-fashion-dynamic-main" => sport_fashion_dynamic_main::build(&ctx),
        "fixed-gen-z-summer-collage-poster" => gen_z_summer_collage_poster::build(&ctx),
        "fixed-gen-z-product-vertical-poster" => gen_z_product_vertical_poster::build(&ctx),
        "fixed-brand-poster" => brand_poster::build(&ctx),
        "fixed-brand-concept-kv-poster" => brand_concept_kv_poster::build(&ctx),
        "fixed-black-gold-fashion-cover" => black_gold_fashion_cover::build(&ctx),
        "fixed-editorial-brand-poster" => editorial_brand_poster::build(&ctx),
        "fixed-apparel-collage-main" => apparel_collage_main::build(&ctx),
        "fixed-pop-art-beauty-cover" => pop_art_beauty_cover::build(&ctx),
        "fixed-travel-mountain-portrait-main" => travel_mountain_portrait_main::build(&ctx),
        "fixed-selling-point-hero" => selling_point_hero::build(&ctx),
        _ => return None,
    };
    Some(value.to_string())
}
