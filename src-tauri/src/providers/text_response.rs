use serde_json::Value;

use super::http_retry::compact_response_preview;
use crate::image_parser::summarize_image_response;

fn clean_extracted_text(value: &str) -> Option<String> {
    let text = value.trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

fn extract_text_from_content_value(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str().and_then(clean_extracted_text) {
        return Some(text);
    }

    if let Some(parts) = value.as_array() {
        let text = parts
            .iter()
            .filter_map(extract_text_from_content_value)
            .collect::<Vec<_>>()
            .join("\n");
        return clean_extracted_text(&text);
    }

    let object = value.as_object()?;
    for key in ["text", "content", "output_text", "value"] {
        if let Some(text) = object.get(key).and_then(extract_text_from_content_value) {
            return Some(text);
        }
    }
    if let Some(parts) = object
        .get("parts")
        .and_then(extract_text_from_content_value)
    {
        return Some(parts);
    }

    None
}

fn extract_text_from_wrapped_value(data: &Value) -> String {
    for key in ["output_text", "text", "content"] {
        if let Some(text) = data.get(key).and_then(extract_text_from_content_value) {
            return text;
        }
    }

    if let Some(output) = data.get("output").and_then(|value| value.as_array()) {
        let text = output
            .iter()
            .filter_map(|item| {
                item.get("content")
                    .and_then(extract_text_from_content_value)
                    .or_else(|| item.get("text").and_then(extract_text_from_content_value))
            })
            .collect::<Vec<_>>()
            .join("\n");
        if let Some(text) = clean_extracted_text(&text) {
            return text;
        }
    }

    for key in ["data", "result", "response"] {
        if let Some(value) = data.get(key) {
            let text = extract_text_response(value);
            if !text.trim().is_empty() {
                return text;
            }
        }
    }

    String::new()
}

pub(crate) fn extract_gemini_text(data: &Value) -> String {
    if let Some(candidates) = data.get("candidates").and_then(|value| value.as_array()) {
        let text = candidates
            .iter()
            .filter_map(|candidate| {
                candidate
                    .get("content")
                    .and_then(|content| content.get("parts").or(Some(content)))
                    .and_then(extract_text_from_content_value)
                    .or_else(|| {
                        candidate
                            .get("text")
                            .and_then(extract_text_from_content_value)
                    })
                    .or_else(|| {
                        candidate
                            .get("output")
                            .and_then(extract_text_from_content_value)
                    })
            })
            .collect::<Vec<_>>()
            .join("\n");
        if let Some(text) = clean_extracted_text(&text) {
            return text;
        }
    }

    extract_text_from_wrapped_value(data)
}

pub(crate) fn extract_openai_text(data: &Value) -> String {
    if let Some(choices) = data.get("choices").and_then(|value| value.as_array()) {
        let text = choices
            .iter()
            .filter_map(|choice| {
                choice
                    .get("message")
                    .and_then(|message| message.get("content").or(Some(message)))
                    .and_then(extract_text_from_content_value)
                    .or_else(|| choice.get("text").and_then(extract_text_from_content_value))
                    .or_else(|| {
                        choice
                            .get("delta")
                            .and_then(|delta| delta.get("content").or(Some(delta)))
                            .and_then(extract_text_from_content_value)
                    })
            })
            .collect::<Vec<_>>()
            .join("\n");
        if let Some(text) = clean_extracted_text(&text) {
            return text;
        }
    }

    extract_text_from_wrapped_value(data)
}

pub(crate) fn extract_text_response(data: &Value) -> String {
    let text = extract_gemini_text(data);
    if !text.trim().is_empty() {
        return text;
    }

    let text = extract_openai_text(data);
    if !text.trim().is_empty() {
        return text;
    }

    extract_text_from_wrapped_value(data)
}

pub(crate) fn summarize_text_response(value: &Value) -> String {
    let mut details = vec![summarize_image_response(value)];
    if let Some(reason) = value
        .get("candidates")
        .and_then(|v| v.as_array())
        .and_then(|items| items.first())
        .and_then(|item| {
            item.get("finishReason")
                .or_else(|| item.get("finish_reason"))
        })
        .and_then(|v| v.as_str())
    {
        details.push(format!("candidateFinishReason={}", reason));
    }
    if let Some(reason) = value
        .get("choices")
        .and_then(|v| v.as_array())
        .and_then(|items| items.first())
        .and_then(|item| item.get("finish_reason"))
        .and_then(|v| v.as_str())
    {
        details.push(format!("choiceFinishReason={}", reason));
    }
    if let Some(prompt_feedback) = value
        .get("promptFeedback")
        .or_else(|| value.get("prompt_feedback"))
    {
        details.push(format!(
            "promptFeedback={}",
            compact_response_preview(&prompt_feedback.to_string(), 240)
        ));
    }
    details.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_gemini_candidate_parts_text() {
        let value = json!({
            "candidates": [{
                "content": {
                    "parts": [
                        { "text": "海边背景" },
                        { "text": "黄昏光线" }
                    ]
                }
            }]
        });

        assert_eq!(extract_gemini_text(&value), "海边背景\n黄昏光线");
    }

    #[test]
    fn extracts_openai_choice_text_fallback() {
        let value = json!({
            "choices": [{
                "text": "开放式沙滩背景"
            }]
        });

        assert_eq!(extract_openai_text(&value), "开放式沙滩背景");
    }

    #[test]
    fn extracts_responses_output_text() {
        let value = json!({
            "output_text": "米色室内背景"
        });

        assert_eq!(extract_openai_text(&value), "米色室内背景");
    }

    #[test]
    fn extracts_wrapped_newapi_response() {
        let value = json!({
            "data": {
                "choices": [{
                    "message": {
                        "content": [
                            { "type": "text", "text": "暖色窗边背景" }
                        ]
                    }
                }]
            }
        });

        assert_eq!(extract_openai_text(&value), "暖色窗边背景");
    }
}
