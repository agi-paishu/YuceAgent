use anyhow::Result;
use reqwest::Client;
use serde::Serialize;
use std::{
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;
use tokio::sync::Notify;

use super::JobRegistry;

const NEWAPI_USAGE_CACHE_TTL_MS: u128 = 60_000;

#[derive(Clone)]
pub struct NewApiUsageCacheEntry {
    pub cached_at_ms: u128,
    pub response: NewApiTokenUsageResponse,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewApiTokenUsageResponse {
    pub available: f64,
    pub used: f64,
    pub total_granted: f64,
    pub unlimited: bool,
    pub name: Option<String>,
    pub expires_at: Option<String>,
    pub raw: serde_json::Value,
}

async fn release_usage_inflight(state: &JobRegistry, cache_key: &str) {
    if let Some(notify) = state.usage_inflight.lock().await.remove(cache_key) {
        notify.notify_waiters();
    }
}

fn normalize_usage_base_endpoint(endpoint: &str) -> String {
    let mut base = endpoint.trim().trim_end_matches('/').to_string();
    let patterns = [
        r"/v1beta/models/.*$",
        r"/v1/chat/completions$",
        r"/chat/completions$",
        r"/v1/images/(generations|edits)$",
        r"/images/(generations|edits)$",
        r"/api/usage/token$",
    ];
    for pattern in patterns {
        if let Ok(re) = regex::Regex::new(pattern) {
            base = re.replace(&base, "").to_string();
        }
    }
    base
}

fn normalize_log_base_endpoint(endpoint: &str) -> String {
    let mut base = endpoint.trim().trim_end_matches('/').to_string();
    let patterns = [
        r"/v1beta/models/.*$",
        r"/v1/chat/completions$",
        r"/chat/completions$",
        r"/v1/images/(generations|edits)$",
        r"/images/(generations|edits)$",
        r"/api/usage/token$",
        r"/api/log/token$",
    ];
    for pattern in patterns {
        if let Ok(re) = regex::Regex::new(pattern) {
            base = re.replace(&base, "").to_string();
        }
    }
    base
}

fn build_newapi_usage_url(endpoint: &str) -> Result<String> {
    let base = normalize_usage_base_endpoint(endpoint);
    if base.is_empty() {
        anyhow::bail!("NewAPI 端点为空");
    }
    Ok(if base.ends_with("/api") {
        format!("{}/usage/token", base)
    } else {
        format!("{}/api/usage/token", base)
    })
}

fn build_newapi_log_url(endpoint: &str, api_key: &str) -> Result<String> {
    let base = normalize_log_base_endpoint(endpoint);
    if base.is_empty() {
        anyhow::bail!("NewAPI 端点为空");
    }
    let token = api_key.trim().trim_start_matches("Bearer ").trim();
    if token.is_empty() {
        anyhow::bail!("API Key 为空");
    }
    Ok(format!(
        "{}/api/log/token?key={}",
        base,
        urlencoding::encode(token)
    ))
}

pub async fn query_new_api_token_usage(
    endpoint: String,
    api_key: String,
    state: State<'_, JobRegistry>,
) -> Result<NewApiTokenUsageResponse, String> {
    let request_url = build_newapi_usage_url(&endpoint).map_err(|err| err.to_string())?;
    let bearer_token = api_key
        .trim()
        .trim_start_matches("Bearer ")
        .trim()
        .to_string();
    if bearer_token.is_empty() {
        return Err("API Key 为空".into());
    }

    let cache_key = format!("{}|{}", request_url, bearer_token);
    let now = now_millis();
    if let Some(cached) = state.usage_cache.lock().await.get(&cache_key).cloned() {
        if now.saturating_sub(cached.cached_at_ms) < NEWAPI_USAGE_CACHE_TTL_MS {
            return Ok(cached.response);
        }
    }

    loop {
        let notify = {
            let mut inflight = state.usage_inflight.lock().await;
            if let Some(existing) = inflight.get(&cache_key) {
                Some(existing.clone())
            } else {
                let notify = Arc::new(Notify::new());
                inflight.insert(cache_key.clone(), notify);
                None
            }
        };

        if let Some(notify) = notify {
            notify.notified().await;
            if let Some(cached) = state.usage_cache.lock().await.get(&cache_key).cloned() {
                if now_millis().saturating_sub(cached.cached_at_ms) < NEWAPI_USAGE_CACHE_TTL_MS {
                    return Ok(cached.response);
                }
            }
            continue;
        }
        break;
    }

    let client = match Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
    {
        Ok(client) => client,
        Err(err) => {
            release_usage_inflight(&state, &cache_key).await;
            return Err(err.to_string());
        }
    };

    let response = match client
        .get(&request_url)
        .header("Authorization", format!("Bearer {}", bearer_token))
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(response) => response,
        Err(err) => {
            release_usage_inflight(&state, &cache_key).await;
            return Err(err.to_string());
        }
    };

    let status = response.status();
    let text = match response.text().await {
        Ok(text) => text,
        Err(err) => {
            release_usage_inflight(&state, &cache_key).await;
            return Err(err.to_string());
        }
    };
    if !status.is_success() {
        release_usage_inflight(&state, &cache_key).await;
        return Err(format!(
            "余额接口 {}: {}",
            status.as_u16(),
            text.chars().take(200).collect::<String>()
        ));
    }

    let parsed: serde_json::Value = match serde_json::from_str(&text) {
        Ok(parsed) => parsed,
        Err(err) => {
            release_usage_inflight(&state, &cache_key).await;
            return Err(format!("余额接口解析失败: {}", err));
        }
    };
    let data = parsed
        .get("data")
        .cloned()
        .unwrap_or_else(|| parsed.clone());

    let read_number = |value: &serde_json::Value, keys: &[&str]| -> f64 {
        keys.iter()
            .find_map(|key| value.get(key))
            .and_then(|value| {
                value
                    .as_f64()
                    .or_else(|| value.as_i64().map(|num| num as f64))
                    .or_else(|| value.as_u64().map(|num| num as f64))
                    .or_else(|| value.as_str().and_then(|text| text.parse::<f64>().ok()))
            })
            .unwrap_or(0.0)
    };

    let available = read_number(
        &data,
        &[
            "available",
            "balance",
            "remaining",
            "remain_quota",
            "quota",
            "total_available",
            "totalAvailable",
            "total_available_usd",
            "available_quota",
        ],
    );
    let used = read_number(
        &data,
        &["used", "consumed", "used_quota", "total_used", "usedQuota"],
    );
    let total_granted = read_number(
        &data,
        &[
            "total_granted",
            "totalGranted",
            "granted",
            "total_quota",
            "totalQuota",
        ],
    );
    let unlimited = data
        .get("unlimited")
        .or_else(|| data.get("unlimited_quota"))
        .or_else(|| data.get("is_unlimited"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let name = data
        .get("name")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let expires_at = data
        .get("expires_at")
        .or_else(|| data.get("expiresAt"))
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());

    let result = NewApiTokenUsageResponse {
        available,
        used,
        total_granted: if total_granted > 0.0 {
            total_granted
        } else {
            available + used
        },
        unlimited,
        name,
        expires_at,
        raw: parsed,
    };

    state.usage_cache.lock().await.insert(
        cache_key.clone(),
        NewApiUsageCacheEntry {
            cached_at_ms: now_millis(),
            response: result.clone(),
        },
    );
    release_usage_inflight(&state, &cache_key).await;

    Ok(result)
}

pub async fn query_new_api_token_logs(
    endpoint: String,
    api_key: String,
) -> Result<serde_json::Value, String> {
    let request_url = build_newapi_log_url(&endpoint, &api_key).map_err(|err| err.to_string())?;

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;

    let response = client
        .get(&request_url)
        .header(
            "Authorization",
            format!(
                "Bearer {}",
                api_key.trim().trim_start_matches("Bearer ").trim()
            ),
        )
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|err| err.to_string())?;

    let status = response.status();
    let text = response.text().await.map_err(|err| err.to_string())?;
    if !status.is_success() {
        return Err(format!(
            "日志接口 {}: {}",
            status.as_u16(),
            text.chars().take(200).collect::<String>()
        ));
    }

    let parsed: serde_json::Value =
        serde_json::from_str(&text).map_err(|err| format!("日志接口解析失败: {}", err))?;
    Ok(parsed)
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
