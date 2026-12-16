use anyhow::{anyhow, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;

use crate::job_types::NormalizedImage;

fn infer_mime_type_from_payload(payload: &str) -> &'static str {
    if payload.starts_with("iVBORw0KGgo") {
        "image/png"
    } else if payload.starts_with("/9j/") {
        "image/jpeg"
    } else if payload.starts_with("UklGR") {
        "image/webp"
    } else if payload.starts_with("R0lGOD") {
        "image/gif"
    } else {
        "image/png"
    }
}

fn extension_from_mime(mime: &str) -> String {
    if mime.contains("png") {
        "png".into()
    } else if mime.contains("webp") {
        "webp".into()
    } else if mime.contains("gif") {
        "gif".into()
    } else {
        "jpg".into()
    }
}

fn normalize_payload(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_whitespace()).collect()
}

pub fn normalize_image_data(input: &str, preferred_mime: Option<&str>) -> Result<NormalizedImage> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(anyhow!("empty image payload"));
    }

    let (mime, payload) = if let Some(rest) = trimmed.strip_prefix("data:") {
        let mut parts = rest.splitn(2, ";base64,");
        let mime = parts
            .next()
            .ok_or_else(|| anyhow!("invalid data url mime"))?;
        let payload = parts
            .next()
            .ok_or_else(|| anyhow!("invalid data url payload"))?;
        (mime.to_string(), normalize_payload(payload))
    } else {
        let payload = normalize_payload(trimmed);
        let mime = preferred_mime
            .unwrap_or(infer_mime_type_from_payload(&payload))
            .to_string();
        (mime, payload)
    };

    let bytes = STANDARD
        .decode(payload.as_bytes())
        .map_err(|err| anyhow!("failed to decode base64 image: {}", err))?;

    if bytes.is_empty() {
        return Err(anyhow!("decoded image bytes are empty"));
    }

    let data_url = format!("data:{};base64,{}", mime, payload);
    Ok(NormalizedImage {
        extension: extension_from_mime(&mime),
        mime_type: mime,
        data_url,
        bytes,
    })
}

fn try_collect_markdown_images(text: &str) -> Vec<String> {
    let regex = Regex::new(r"!\[.*?\]\((data:image/[^;]+;base64,[A-Za-z0-9+/=]+)\)").unwrap();
    regex
        .captures_iter(text)
        .filter_map(|capture| capture.get(1).map(|m| m.as_str().to_string()))
        .collect()
}

fn try_collect_data_urls(text: &str) -> Vec<String> {
    let regex = Regex::new(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+").unwrap();
    regex
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .collect()
}

fn try_collect_remote_image_urls(text: &str) -> Vec<String> {
    let markdown = Regex::new(r"!\[.*?\]\((https?://[^\s)]+)\)").unwrap();
    let raw = Regex::new(r#"https?://[^\s"'<>)]+"#).unwrap();
    markdown
        .captures_iter(text)
        .filter_map(|capture| capture.get(1).map(|m| m.as_str().to_string()))
        .chain(raw.find_iter(text).map(|m| m.as_str().to_string()))
        .collect()
}

fn push_remote_url_candidate(raw: &str, urls: &mut Vec<String>, seen: &mut HashSet<String>) {
    let trimmed = raw.trim().trim_end_matches(&[',', '.', ';'][..]);
    if looks_like_remote_image_url(trimmed) && seen.insert(trimmed.to_string()) {
        urls.push(trimmed.to_string());
    }
}

fn push_remote_urls_from_text(text: &str, urls: &mut Vec<String>, seen: &mut HashSet<String>) {
    for raw in try_collect_remote_image_urls(text) {
        push_remote_url_candidate(&raw, urls, seen);
    }
}

fn looks_like_remote_image_url(value: &str) -> bool {
    let trimmed = value.trim().trim_end_matches(&[',', '.', ';'][..]);
    (trimmed.starts_with("http://") || trimmed.starts_with("https://")) && !trimmed.contains(' ')
}

fn looks_like_base64_image_payload(value: &str) -> bool {
    let normalized = normalize_payload(value.trim());
    normalized.len() > 80
        && ["iVBORw0KGgo", "/9j/", "UklGR", "R0lGOD"]
            .iter()
            .any(|prefix| normalized.starts_with(prefix))
}

fn looks_like_image_key(key: &str) -> bool {
    let compact = key.to_ascii_lowercase().replace(['_', '-'], "");
    matches!(
        compact.as_str(),
        "b64json"
            | "base64json"
            | "imagebase64"
            | "base64image"
            | "imageb64"
            | "b64"
            | "base64"
            | "image"
            | "images"
            | "imageurl"
            | "imageurls"
            | "url"
            | "uri"
    ) || (compact.contains("image")
        && (compact.contains("url") || compact.contains("base64") || compact.contains("b64")))
}

fn looks_like_image_container_key(key: &str) -> bool {
    let compact = key.to_ascii_lowercase().replace(['_', '-'], "");
    matches!(
        compact.as_str(),
        "output"
            | "outputs"
            | "result"
            | "results"
            | "response"
            | "responses"
            | "artifact"
            | "artifacts"
            | "media"
            | "file"
            | "files"
            | "generation"
            | "generations"
            | "generatedimages"
            | "generatedimage"
            | "taskresult"
            | "taskresults"
            | "data"
    )
}

fn collect_loose_image_strings(value: &Value, out: &mut Vec<(String, Option<String>)>) {
    match value {
        Value::String(text) => {
            if text.contains("data:image")
                || looks_like_remote_image_url(text)
                || looks_like_base64_image_payload(text)
            {
                out.push((text.to_string(), None));
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_loose_image_strings(item, out);
            }
        }
        Value::Object(map) => {
            let mime = object_image_mime_type(map);
            for key in [
                "url",
                "uri",
                "image_url",
                "imageUrl",
                "download_url",
                "downloadUrl",
                "asset_url",
                "assetUrl",
                "file_url",
                "fileUrl",
                "data",
                "b64_json",
                "base64",
                "b64",
                "image_base64",
                "imageBase64",
                "result",
                "output",
            ] {
                if let Some(text) = map.get(key).and_then(|value| value.as_str()) {
                    out.push((text.to_string(), mime.clone()));
                }
            }
            for child in map.values() {
                collect_loose_image_strings(child, out);
            }
        }
        _ => {}
    }
}

fn object_image_mime_type(map: &serde_json::Map<String, Value>) -> Option<String> {
    ["mimeType", "mime_type", "contentType", "content_type"]
        .iter()
        .find_map(|key| map.get(*key).and_then(|value| value.as_str()))
        .filter(|mime| mime.to_ascii_lowercase().contains("image/"))
        .map(ToString::to_string)
}

fn object_string_field<'a>(
    map: &'a serde_json::Map<String, Value>,
    keys: &[&str],
) -> Option<&'a str> {
    keys.iter()
        .find_map(|key| map.get(*key).and_then(|value| value.as_str()))
}

fn collect_remote_url_fields(
    map: &serde_json::Map<String, Value>,
    urls: &mut Vec<String>,
    seen: &mut HashSet<String>,
) {
    for key in [
        "url",
        "uri",
        "image_url",
        "imageUrl",
        "download_url",
        "downloadUrl",
        "asset_url",
        "assetUrl",
        "file_url",
        "fileUrl",
        "fileUri",
        "file_uri",
    ] {
        if let Some(text) = map.get(key).and_then(|value| value.as_str()) {
            push_remote_url_candidate(text, urls, seen);
        }
    }

    if let Some(image_url) = map.get("image_url") {
        match image_url {
            Value::String(text) => push_remote_url_candidate(text, urls, seen),
            Value::Object(object) => collect_remote_url_fields(object, urls, seen),
            _ => {}
        }
    }
}

fn collect_preferred_remote_urls_recursive(
    value: &Value,
    urls: &mut Vec<String>,
    seen: &mut HashSet<String>,
) {
    match value {
        Value::Object(map) => {
            collect_remote_url_fields(map, urls, seen);

            if let Some(data_items) = map.get("data").and_then(|value| value.as_array()) {
                for item in data_items {
                    if let Value::Object(object) = item {
                        collect_remote_url_fields(object, urls, seen);
                    }
                }
            }

            if let Some(text) = map.get("text").and_then(|value| value.as_str()) {
                push_remote_urls_from_text(text, urls, seen);
            }

            for (key, child) in map {
                let compact = key.to_ascii_lowercase().replace(['_', '-'], "");
                if matches!(
                    compact.as_str(),
                    "data"
                        | "b64json"
                        | "base64json"
                        | "imagebase64"
                        | "base64image"
                        | "imageb64"
                        | "b64"
                        | "base64"
                        | "inlinedata"
                ) {
                    continue;
                }
                collect_preferred_remote_urls_recursive(child, urls, seen);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_preferred_remote_urls_recursive(item, urls, seen);
            }
        }
        Value::String(text) => {
            if text.len() <= 4096 || text.starts_with("http://") || text.starts_with("https://") {
                if looks_like_remote_image_url(text) {
                    push_remote_url_candidate(text, urls, seen);
                } else if text.contains("http://") || text.contains("https://") {
                    push_remote_urls_from_text(text, urls, seen);
                }
            }
        }
        _ => {}
    }
}

fn collect_candidate_images_recursive(value: &Value, out: &mut Vec<(String, Option<String>)>) {
    match value {
        Value::Object(map) => {
            let is_current_image_object = object_image_mime_type(map).is_some()
                || map
                    .get("type")
                    .and_then(|value| value.as_str())
                    .map(|kind| kind.to_ascii_lowercase().contains("image"))
                    .unwrap_or(false);
            if is_current_image_object {
                if let Some(url) = object_string_field(
                    map,
                    &[
                        "url",
                        "uri",
                        "image_url",
                        "imageUrl",
                        "download_url",
                        "downloadUrl",
                        "asset_url",
                        "assetUrl",
                        "file_url",
                        "fileUrl",
                    ],
                ) {
                    out.push((url.to_string(), None));
                }
                if let Some(data) = object_string_field(
                    map,
                    &[
                        "data",
                        "b64_json",
                        "base64",
                        "b64",
                        "image_base64",
                        "imageBase64",
                        "result",
                        "output",
                    ],
                ) {
                    out.push((data.to_string(), object_image_mime_type(map)));
                }
            }

            for (key, child) in map {
                let normalized_key = key.to_ascii_lowercase();
                if looks_like_image_key(&normalized_key) {
                    match child {
                        Value::String(text) => out.push((text.to_string(), None)),
                        Value::Object(object) => {
                            if let Some(url) = object_string_field(
                                object,
                                &[
                                    "url",
                                    "uri",
                                    "image_url",
                                    "imageUrl",
                                    "download_url",
                                    "downloadUrl",
                                    "asset_url",
                                    "assetUrl",
                                    "file_url",
                                    "fileUrl",
                                ],
                            ) {
                                out.push((url.to_string(), None));
                            }
                            if let Some(data) = object_string_field(
                                object,
                                &[
                                    "data",
                                    "b64_json",
                                    "base64",
                                    "b64",
                                    "image_base64",
                                    "imageBase64",
                                    "result",
                                    "output",
                                ],
                            ) {
                                out.push((data.to_string(), object_image_mime_type(object)));
                            }
                        }
                        Value::Array(_) => collect_loose_image_strings(child, out),
                        _ => {}
                    }
                }
                if looks_like_image_container_key(&normalized_key) {
                    collect_loose_image_strings(child, out);
                }
                if let Value::Object(object) = child {
                    let is_image_object = object_image_mime_type(object).is_some()
                        || object
                            .get("type")
                            .and_then(|value| value.as_str())
                            .map(|kind| kind.to_ascii_lowercase().contains("image"))
                            .unwrap_or(false);
                    if is_image_object {
                        if let Some(url) = object_string_field(
                            object,
                            &[
                                "url",
                                "uri",
                                "image_url",
                                "imageUrl",
                                "download_url",
                                "downloadUrl",
                                "asset_url",
                                "assetUrl",
                                "file_url",
                                "fileUrl",
                            ],
                        ) {
                            out.push((url.to_string(), None));
                        }
                        if let Some(data) = object_string_field(
                            object,
                            &[
                                "data",
                                "b64_json",
                                "base64",
                                "b64",
                                "image_base64",
                                "imageBase64",
                                "result",
                                "output",
                            ],
                        ) {
                            out.push((data.to_string(), object_image_mime_type(object)));
                        }
                    }
                }
                collect_candidate_images_recursive(child, out);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_candidate_images_recursive(item, out);
            }
        }
        _ => {}
    }
}

fn collect_candidate_images(value: &Value, out: &mut Vec<(String, Option<String>)>) {
    if let Some(data_items) = value.get("data").and_then(|v| v.as_array()) {
        for item in data_items {
            if let Some(b64_json) = item.get("b64_json").and_then(|v| v.as_str()) {
                out.push((b64_json.to_string(), None));
            }
            if let Some(url) = item.get("url").and_then(|v| v.as_str()) {
                out.push((url.to_string(), None));
            }
        }
    }

    if let Some(choice) = value
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.get("message"))
    {
        if let Some(content) = choice.get("content") {
            if let Some(text) = content.as_str() {
                out.push((text.to_string(), None));
            } else if let Some(parts) = content.as_array() {
                for part in parts {
                    if let Some(url) = part
                        .get("image_url")
                        .and_then(|img| img.get("url"))
                        .and_then(|v| v.as_str())
                    {
                        out.push((url.to_string(), None));
                    }
                    if let Some(text) = part.get("text").and_then(|v| v.as_str()) {
                        out.push((text.to_string(), None));
                    }
                }
            }
        }

        if let Some(images) = choice.get("images").and_then(|v| v.as_array()) {
            for image in images {
                if let Some(url) = image
                    .get("image_url")
                    .and_then(|img| img.get("url"))
                    .and_then(|v| v.as_str())
                    .or_else(|| image.get("url").and_then(|v| v.as_str()))
                {
                    out.push((url.to_string(), None));
                }
            }
        }
    }

    if let Some(candidates) = value.get("candidates").and_then(|v| v.as_array()) {
        for candidate in candidates {
            if let Some(parts) = candidate
                .get("content")
                .and_then(|content| content.get("parts"))
                .and_then(|v| v.as_array())
            {
                for part in parts {
                    if let Some(inline_data) = part.get("inlineData") {
                        if let (Some(data), Some(mime)) = (
                            inline_data.get("data").and_then(|v| v.as_str()),
                            inline_data.get("mimeType").and_then(|v| v.as_str()),
                        ) {
                            out.push((data.to_string(), Some(mime.to_string())));
                        }
                    }
                    if let Some(inline_data) = part.get("inline_data") {
                        if let Some(data) = inline_data.get("data").and_then(|v| v.as_str()) {
                            let mime = inline_data
                                .get("mime_type")
                                .or_else(|| inline_data.get("mimeType"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("image/png");
                            out.push((data.to_string(), Some(mime.to_string())));
                        }
                    }
                    if let Some(text) = part.get("text").and_then(|v| v.as_str()) {
                        out.push((text.to_string(), None));
                    }
                }
            }
        }
    }

    collect_candidate_images_recursive(value, out);
}

pub fn extract_remote_image_urls(value: &Value) -> Vec<String> {
    let mut candidates = Vec::new();
    let mut urls = Vec::new();
    let mut seen = HashSet::new();

    collect_candidate_images(value, &mut candidates);

    for (candidate, _) in candidates {
        let values = if candidate.contains("http://") || candidate.contains("https://") {
            try_collect_remote_image_urls(&candidate)
        } else {
            vec![candidate]
        };

        for raw in values {
            let trimmed = raw.trim().trim_end_matches(&[',', '.', ';'][..]);
            if looks_like_remote_image_url(trimmed) && seen.insert(trimmed.to_string()) {
                urls.push(trimmed.to_string());
            }
        }
    }

    urls
}

pub fn extract_preferred_remote_image_urls(value: &Value) -> Vec<String> {
    let mut urls = Vec::new();
    let mut seen = HashSet::new();

    collect_preferred_remote_urls_recursive(value, &mut urls, &mut seen);

    urls
}

pub fn summarize_image_response(value: &Value) -> String {
    fn collect_text_parts(value: &Value, out: &mut Vec<String>) {
        match value {
            Value::Object(map) => {
                if let Some(text) = map.get("text").and_then(|v| v.as_str()) {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        out.push(trimmed.to_string());
                    }
                }
                if let Some(reason) = map
                    .get("finishReason")
                    .or_else(|| map.get("finish_reason"))
                    .and_then(|v| v.as_str())
                {
                    out.push(format!("finishReason={}", reason));
                }
                for child in map.values() {
                    collect_text_parts(child, out);
                }
            }
            Value::Array(items) => {
                for item in items {
                    collect_text_parts(item, out);
                }
            }
            _ => {}
        }
    }

    let data_count = value
        .get("data")
        .and_then(|v| v.as_array())
        .map(|v| v.len())
        .unwrap_or(0);
    let choices_count = value
        .get("choices")
        .and_then(|v| v.as_array())
        .map(|v| v.len())
        .unwrap_or(0);
    let candidates_count = value
        .get("candidates")
        .and_then(|v| v.as_array())
        .map(|v| v.len())
        .unwrap_or(0);
    let output_count = value
        .get("output")
        .and_then(|v| v.as_array())
        .map(|v| v.len())
        .unwrap_or(0);
    let top_level_keys = value
        .as_object()
        .map(|object| {
            object
                .keys()
                .take(12)
                .cloned()
                .collect::<Vec<_>>()
                .join(",")
        })
        .unwrap_or_else(|| {
            value
                .as_array()
                .map(|_| "array".to_string())
                .unwrap_or_else(|| "scalar".to_string())
        });
    let mut text_parts = Vec::new();
    collect_text_parts(value, &mut text_parts);
    let text_preview = text_parts
        .into_iter()
        .take(3)
        .collect::<Vec<_>>()
        .join(" | ")
        .replace('\n', "\\n")
        .replace('\r', "\\r");
    let text_preview = if text_preview.chars().count() > 240 {
        format!("{}...", text_preview.chars().take(240).collect::<String>())
    } else {
        text_preview
    };

    format!(
        "keys=[{}] data={} choices={} candidates={} output={} textPreview={}",
        top_level_keys, data_count, choices_count, candidates_count, output_count, text_preview
    )
}

pub fn extract_normalized_images(value: &Value) -> Result<Vec<NormalizedImage>> {
    let mut candidates = Vec::new();
    let mut images = Vec::new();
    let mut seen = HashSet::new();

    collect_candidate_images(value, &mut candidates);

    for (candidate, mime) in candidates {
        let values = if candidate.contains("data:image") {
            let data_urls = try_collect_data_urls(&candidate);
            if data_urls.is_empty() && candidate.contains("![") {
                try_collect_markdown_images(&candidate)
            } else {
                data_urls
            }
        } else {
            vec![candidate]
        };

        for raw in values {
            if raw.trim_start().starts_with("<!doctype") || raw.trim_start().starts_with("<html") {
                continue;
            }

            if let Ok(image) = normalize_image_data(&raw, mime.as_deref()) {
                if seen.insert(image.data_url.clone()) {
                    images.push(image);
                }
            }
        }
    }

    if images.is_empty() {
        return Err(anyhow!("no valid images extracted from model response"));
    }

    Ok(images)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

    #[test]
    fn extracts_output_image_base64_with_mime() {
        let value = json!({
          "output": [
            {
              "type": "output_image",
              "mime_type": "image/png",
              "data": PNG_BASE64
            }
          ]
        });

        let images = extract_normalized_images(&value).expect("image should parse");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].mime_type, "image/png");
    }

    #[test]
    fn extracts_data_url_embedded_in_text() {
        let value = json!({
          "choices": [
            {
              "message": {
                "content": format!("done: data:image/png;base64,{}", PNG_BASE64)
              }
            }
          ]
        });

        let images = extract_normalized_images(&value).expect("embedded data url should parse");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].extension, "png");
    }

    #[test]
    fn extracts_data_url_before_trailing_text() {
        let value = json!({
          "choices": [
            {
              "message": {
                "content": format!("image: data:image/png;base64,{} done", PNG_BASE64)
              }
            }
          ]
        });

        let images =
            extract_normalized_images(&value).expect("data url should ignore trailing text");
        assert_eq!(images.len(), 1);
    }

    #[test]
    fn extracts_remote_url_from_markdown_text() {
        let value = json!({
          "choices": [
            {
              "message": {
                "content": "![image](https://example.com/generated.png?token=abc)"
              }
            }
          ]
        });

        let urls = extract_remote_image_urls(&value);
        assert_eq!(urls, vec!["https://example.com/generated.png?token=abc"]);
    }

    #[test]
    fn extracts_remote_url_from_output_array() {
        let value = json!({
          "id": "task_123",
          "status": "succeeded",
          "output": ["https://cdn.example.com/generated-image?token=abc"]
        });

        let urls = extract_remote_image_urls(&value);
        assert_eq!(
            urls,
            vec!["https://cdn.example.com/generated-image?token=abc"]
        );
    }

    #[test]
    fn extracts_openai_response_image_generation_result() {
        let value = json!({
          "output": [
            {
              "type": "image_generation_call",
              "result": PNG_BASE64
            }
          ]
        });

        let images = extract_normalized_images(&value).expect("result base64 should parse");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].mime_type, "image/png");
    }

    #[test]
    fn extracts_remote_url_from_images_array() {
        let value = json!({
          "images": ["https://assets.example.com/final.webp"]
        });

        let urls = extract_remote_image_urls(&value);
        assert_eq!(urls, vec!["https://assets.example.com/final.webp"]);
    }

    #[test]
    fn extracts_snake_inline_data_with_camel_mime_type() {
        let value = json!({
          "candidates": [
            {
              "content": {
                "parts": [
                  {
                    "inline_data": {
                      "mimeType": "image/png",
                      "data": PNG_BASE64
                    }
                  }
                ]
              }
            }
          ]
        });

        let images = extract_normalized_images(&value).expect("inline_data should parse");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].mime_type, "image/png");
    }

    #[test]
    fn preferred_remote_urls_skip_gemini_inline_data() {
        let value = json!({
          "candidates": [
            {
              "content": {
                "parts": [
                  {
                    "inlineData": {
                      "mimeType": "image/png",
                      "data": PNG_BASE64.repeat(100)
                    }
                  },
                  {
                    "text": "https://assets.example.com/generated/final.png"
                  },
                  {
                    "fileData": {
                      "fileUri": "https://assets.example.com/generated/final.png",
                      "mimeType": "image/png"
                    }
                  }
                ]
              }
            }
          ]
        });

        let urls = extract_preferred_remote_image_urls(&value);
        assert_eq!(urls, vec!["https://assets.example.com/generated/final.png"]);
    }

    #[test]
    fn preferred_remote_urls_read_openai_data_url_before_b64() {
        let value = json!({
          "data": [
            {
              "url": "https://cdn.example.com/openai-final.png",
              "b64_json": PNG_BASE64.repeat(100)
            }
          ]
        });

        let urls = extract_preferred_remote_image_urls(&value);
        assert_eq!(urls, vec!["https://cdn.example.com/openai-final.png"]);
    }
}
