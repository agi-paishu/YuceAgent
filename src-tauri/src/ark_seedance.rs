use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, sync::OnceLock, time::Duration};
use tokio::sync::Mutex;

pub const ARK_SEEDANCE_ENDPOINT: &str = "https://ark.cn-beijing.volces.com/api/v3";
#[path = "ark_seedance/cloud_assets.rs"]
mod cloud_assets;
pub use cloud_assets::{
    clear_aigc_group, create_aigc_asset, create_aigc_group, delete_aigc_asset, list_cloud_catalog,
};
#[cfg(test)]
use cloud_assets::{
    create_aigc_asset_body, create_aigc_group_body, delete_asset_body, list_group_assets_body,
};

const KEYRING_SERVICE: &str = "com.guanghe.community.ark-seedance";
const KEYRING_ACCOUNT: &str = "ark-api-key";
const ASSET_ACCESS_KEY_ACCOUNT: &str = "asset-access-key-id";
const ASSET_SECRET_KEY_ACCOUNT: &str = "asset-secret-access-key";
const ASSET_PROJECT_ACCOUNT: &str = "asset-project-name";
const ASSET_HOST: &str = "ark.cn-beijing.volcengineapi.com";
const ASSET_SERVICE: &str = "ark";
const ASSET_REGION: &str = "cn-beijing";
const ASSET_VERSION: &str = "2024-01-01";
type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCredentialSaveRequest {
    pub api_key: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCredentialState {
    pub configured: bool,
    pub key_suffix: String,
    pub key_fingerprint: String,
    pub endpoint: &'static str,
    pub asset_configured: bool,
    pub access_key_suffix: String,
    pub asset_key_fingerprint: String,
    pub project_name: String,
    pub asset_endpoint: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceAssetCredentialSaveRequest {
    pub access_key_id: String,
    pub secret_access_key: String,
    pub project_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudCatalogRequest {
    pub group_type: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudGroupCreateRequest {
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudAssetCreateRequest {
    pub group_id: String,
    pub url: String,
    pub name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudAssetDeleteRequest {
    pub id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudGroupClearRequest {
    pub group_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudCreateResponse {
    pub id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudGroupClearFailure {
    pub id: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudGroupClearResponse {
    pub deleted_ids: Vec<String>,
    pub failures: Vec<ArkSeedanceCloudGroupClearFailure>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudGroup {
    pub id: String,
    pub name: String,
    pub description: String,
    pub group_type: String,
    pub project_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudAsset {
    pub id: String,
    pub name: String,
    pub group_id: String,
    pub group_type: String,
    pub asset_type: String,
    pub status: String,
    pub preview_url: String,
    pub project_name: String,
    pub error_code: String,
    pub error_message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceCloudCatalog {
    pub groups: Vec<ArkSeedanceCloudGroup>,
    pub assets: Vec<ArkSeedanceCloudAsset>,
    pub project_name: String,
}

#[derive(Clone, Debug)]
struct AssetCredentials {
    access_key_id: String,
    secret_access_key: String,
    project_name: String,
}

#[derive(Debug)]
struct AssetSignedHeaders {
    x_date: String,
    payload_hash: String,
    authorization: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceReferenceInput {
    pub kind: String,
    pub url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceSubmitRequest {
    pub request_id: String,
    pub model: String,
    pub prompt: String,
    #[serde(default)]
    pub references: Vec<ArkSeedanceReferenceInput>,
    pub generate_audio: bool,
    pub ratio: String,
    pub duration: u32,
    #[serde(default)]
    pub web_search: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceSubmitResponse {
    pub task_id: String,
    pub raw: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArkSeedanceQueryRequest {
    pub task_id: String,
}

#[derive(Clone)]
enum CachedArkSubmit {
    InFlight,
    Complete(ArkSeedanceSubmitResponse),
}

static ARK_SUBMIT_CACHE: OnceLock<Mutex<HashMap<String, CachedArkSubmit>>> = OnceLock::new();

fn ark_submit_cache() -> &'static Mutex<HashMap<String, CachedArkSubmit>> {
    ARK_SUBMIT_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn credential_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)
        .map_err(|error| format!("打开系统凭据库失败：{error}"))
}

fn legacy_asset_profile_account(account: &str, profile: &str) -> String {
    format!("{account}-{profile}")
}

fn asset_credential_entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, account)
        .map_err(|error| format!("打开系统凭据库失败：{error}"))
}

fn legacy_asset_credential_entry(account: &str, profile: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(
        KEYRING_SERVICE,
        &legacy_asset_profile_account(account, profile),
    )
    .map_err(|error| format!("打开系统凭据库失败：{error}"))
}

fn optional_password(entry: keyring::Entry) -> Result<Option<String>, String> {
    match entry.get_password() {
        Ok(value) if !value.trim().is_empty() => Ok(Some(value.trim().to_string())),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("读取系统凭据库失败：{error}")),
    }
}

fn optional_asset_credential(account: &str) -> Result<Option<String>, String> {
    optional_password(asset_credential_entry(account)?)
}

fn optional_legacy_asset_credential(
    account: &str,
    profile: &str,
) -> Result<Option<String>, String> {
    optional_password(legacy_asset_credential_entry(account, profile)?)
}

fn migrate_legacy_asset_credentials() -> Result<(), String> {
    let current_access_key = optional_asset_credential(ASSET_ACCESS_KEY_ACCOUNT)?;
    let current_secret_key = optional_asset_credential(ASSET_SECRET_KEY_ACCOUNT)?;
    let current_project = optional_asset_credential(ASSET_PROJECT_ACCOUNT)?;
    if current_access_key.is_some() && current_secret_key.is_some() && current_project.is_some() {
        return Ok(());
    }
    let api_key = match credential_entry()?.get_password() {
        Ok(value) if !value.trim().is_empty() => value,
        Ok(_) | Err(keyring::Error::NoEntry) => return Ok(()),
        Err(error) => return Err(format!("读取系统凭据库失败：{error}")),
    };
    let legacy_profile = key_fingerprint(api_key.trim());
    let legacy_access_key =
        optional_legacy_asset_credential(ASSET_ACCESS_KEY_ACCOUNT, &legacy_profile)?;
    let legacy_secret_key =
        optional_legacy_asset_credential(ASSET_SECRET_KEY_ACCOUNT, &legacy_profile)?;
    let legacy_project = optional_legacy_asset_credential(ASSET_PROJECT_ACCOUNT, &legacy_profile)?;
    if let (Some(access_key), Some(secret_key)) = (legacy_access_key, legacy_secret_key) {
        if current_access_key.is_none() {
            asset_credential_entry(ASSET_ACCESS_KEY_ACCOUNT)?
                .set_password(&access_key)
                .map_err(|error| format!("迁移 Access Key ID 失败：{error}"))?;
        }
        if current_secret_key.is_none() {
            asset_credential_entry(ASSET_SECRET_KEY_ACCOUNT)?
                .set_password(&secret_key)
                .map_err(|error| format!("迁移 Secret Access Key 失败：{error}"))?;
        }
        if current_project.is_none() {
            asset_credential_entry(ASSET_PROJECT_ACCOUNT)?
                .set_password(legacy_project.as_deref().unwrap_or("default"))
                .map_err(|error| format!("迁移 ProjectName 失败：{error}"))?;
        }
    }
    Ok(())
}

fn stored_asset_credentials() -> Result<AssetCredentials, String> {
    migrate_legacy_asset_credentials()?;
    let access_key_id = optional_asset_credential(ASSET_ACCESS_KEY_ACCOUNT)?
        .ok_or_else(|| "请先配置 Access Key ID".to_string())?;
    let secret_access_key = optional_asset_credential(ASSET_SECRET_KEY_ACCOUNT)?
        .ok_or_else(|| "请先配置 Secret Access Key".to_string())?;
    let project_name =
        optional_asset_credential(ASSET_PROJECT_ACCOUNT)?.unwrap_or_else(|| "default".to_string());
    Ok(AssetCredentials {
        access_key_id,
        secret_access_key,
        project_name,
    })
}

fn stored_api_key() -> Result<String, String> {
    match credential_entry()?.get_password() {
        Ok(api_key) if !api_key.trim().is_empty() => Ok(api_key.trim().to_string()),
        Ok(_) | Err(keyring::Error::NoEntry) => Err("请先配置 ARK API Key".to_string()),
        Err(error) => Err(format!("读取系统凭据库失败：{error}")),
    }
}

fn http_client(timeout_seconds: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_seconds))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| format!("创建 ARK 网络客户端失败：{error}"))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn hmac_bytes(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    let mut mac =
        HmacSha256::new_from_slice(key).map_err(|_| "无法初始化火山引擎签名".to_string())?;
    mac.update(data);
    Ok(mac.finalize().into_bytes().to_vec())
}

fn asset_signed_headers(
    credentials: &AssetCredentials,
    action: &str,
    body: &str,
    now: DateTime<Utc>,
) -> Result<AssetSignedHeaders, String> {
    let x_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let short_date = now.format("%Y%m%d").to_string();
    let payload_hash = sha256_hex(body.as_bytes());
    let query = format!(
        "Action={}&Version={}",
        urlencoding::encode(action),
        urlencoding::encode(ASSET_VERSION)
    );
    let signed_headers = "content-type;host;x-content-sha256;x-date";
    let canonical_headers = format!(
        "content-type:application/json\nhost:{ASSET_HOST}\nx-content-sha256:{payload_hash}\nx-date:{x_date}\n"
    );
    let canonical_request =
        format!("POST\n/\n{query}\n{canonical_headers}\n{signed_headers}\n{payload_hash}");
    let credential_scope = format!("{short_date}/{ASSET_REGION}/{ASSET_SERVICE}/request");
    let string_to_sign = format!(
        "HMAC-SHA256\n{x_date}\n{credential_scope}\n{}",
        sha256_hex(canonical_request.as_bytes())
    );
    let date_key = hmac_bytes(
        credentials.secret_access_key.as_bytes(),
        short_date.as_bytes(),
    )?;
    let region_key = hmac_bytes(&date_key, ASSET_REGION.as_bytes())?;
    let service_key = hmac_bytes(&region_key, ASSET_SERVICE.as_bytes())?;
    let signing_key = hmac_bytes(&service_key, b"request")?;
    let signature = hmac_bytes(&signing_key, string_to_sign.as_bytes())?
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let authorization = format!(
        "HMAC-SHA256 Credential={}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}",
        credentials.access_key_id
    );
    Ok(AssetSignedHeaders {
        x_date,
        payload_hash,
        authorization,
    })
}

fn asset_api_error(action: &str, status: reqwest::StatusCode, raw: &Value) -> String {
    let code = raw
        .pointer("/ResponseMetadata/Error/Code")
        .or_else(|| raw.pointer("/Error/Code"))
        .or_else(|| raw.pointer("/error/code"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let message = raw
        .pointer("/ResponseMetadata/Error/Message")
        .or_else(|| raw.pointer("/Error/Message"))
        .or_else(|| raw.pointer("/error/message"))
        .and_then(Value::as_str)
        .unwrap_or("未知供应商错误");
    let auth_text = format!("{code} {message}").to_ascii_lowercase();
    if status == reqwest::StatusCode::UNAUTHORIZED
        && auth_text.contains("signature")
        && auth_text.contains("match")
    {
        return "AK/SK 校验失败：当前两项不能组成有效的长期 IAM 访问密钥。请确认它们来自火山引擎 IAM 同一条访问密钥；不要填写 ark- 开头的视频 API Key。临时凭据还需要 SessionToken，当前设置不支持。".to_string();
    }
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return format!(
            "云端素材鉴权失败：{message}。请重新检查 Access Key ID 与 Secret Access Key。"
        );
    }
    if status == reqwest::StatusCode::FORBIDDEN {
        return format!("AK/SK 已通过鉴权，但当前账号没有读取 Seedance 云端素材的权限：{message}");
    }
    format!(
        "Seedance 云端素材接口 {action} 返回 HTTP {}：{message}",
        status.as_u16()
    )
}

async fn call_asset_api_with_credentials(
    credentials: &AssetCredentials,
    action: &str,
    body: Value,
) -> Result<Value, String> {
    let body_text =
        serde_json::to_string(&body).map_err(|error| format!("序列化素材请求失败：{error}"))?;
    let signed = asset_signed_headers(&credentials, action, &body_text, Utc::now())?;
    let url = format!(
        "https://{ASSET_HOST}/?Action={}&Version={}",
        urlencoding::encode(action),
        urlencoding::encode(ASSET_VERSION)
    );
    let response = http_client(45)?
        .post(url)
        .header("content-type", "application/json")
        .header("host", ASSET_HOST)
        .header("x-date", signed.x_date)
        .header("x-content-sha256", signed.payload_hash)
        .header("authorization", signed.authorization)
        .body(body_text)
        .send()
        .await
        .map_err(|error| format!("调用 Seedance 云端素材接口失败：{}", error.without_url()))?;
    let status = response.status();
    let response_text = response
        .text()
        .await
        .map_err(|error| format!("读取 Seedance 云端素材响应失败：{error}"))?;
    let raw: Value = serde_json::from_str(&response_text).map_err(|_| {
        format!(
            "Seedance 云端素材接口返回了无效 JSON（HTTP {}）",
            status.as_u16()
        )
    })?;
    let has_provider_error = raw.pointer("/ResponseMetadata/Error").is_some()
        || raw.get("Error").is_some()
        || raw.get("error").is_some();
    if !status.is_success() || has_provider_error {
        return Err(asset_api_error(action, status, &raw));
    }
    Ok(raw.get("Result").cloned().unwrap_or(raw))
}

async fn call_asset_api(action: &str, body: Value) -> Result<Value, String> {
    let credentials = stored_asset_credentials()?;
    call_asset_api_with_credentials(&credentials, action, body).await
}

fn provider_error(raw: &Value) -> String {
    raw.pointer("/error/message")
        .or_else(|| raw.pointer("/Error/Message"))
        .or_else(|| raw.get("message"))
        .and_then(Value::as_str)
        .unwrap_or("未知供应商错误")
        .to_string()
}

fn reference_content(reference: &ArkSeedanceReferenceInput) -> Result<Value, String> {
    let kind = reference.kind.trim();
    let role = match kind {
        "image" => "reference_image",
        "video" => "reference_video",
        "audio" => "reference_audio",
        _ => return Err("参考素材类型必须是 image、video 或 audio".to_string()),
    };
    let url = reference.url.trim();
    let valid_public_url = reqwest::Url::parse(url)
        .is_ok_and(|parsed| parsed.scheme() == "https" && parsed.host_str().is_some());
    let valid_asset_url = url
        .strip_prefix("asset://")
        .is_some_and(|asset_id| asset_id.starts_with("asset-") && asset_id.len() <= 256);
    if !valid_public_url && !valid_asset_url {
        return Err("参考素材必须是已验证的 HTTPS URL 或 asset:// Asset ID".to_string());
    }
    match kind {
        "image" => Ok(json!({ "type": "image_url", "image_url": { "url": url }, "role": role })),
        "video" => Ok(json!({ "type": "video_url", "video_url": { "url": url }, "role": role })),
        "audio" => Ok(json!({ "type": "audio_url", "audio_url": { "url": url }, "role": role })),
        _ => unreachable!(),
    }
}

fn generation_payload(
    request: &ArkSeedanceSubmitRequest,
    model: &str,
    content: Vec<Value>,
) -> Value {
    let mut payload = json!({
        "model": model,
        "content": content,
        "generate_audio": request.generate_audio,
        "ratio": request.ratio.trim(),
        "duration": request.duration,
        "watermark": false,
    });
    if request.web_search {
        payload["tools"] = json!([{ "type": "web_search" }]);
    }
    payload
}

pub async fn submit_task(
    request: ArkSeedanceSubmitRequest,
) -> Result<ArkSeedanceSubmitResponse, String> {
    let api_key = stored_api_key()?;
    let request_id = request.request_id.trim();
    if request_id.is_empty()
        || request_id.len() > 128
        || !request_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    {
        return Err("字节 Seedance 请求 ID 无效".to_string());
    }
    let cache_key = format!("{}\0{request_id}", key_fingerprint(&api_key));
    {
        let mut cache = ark_submit_cache().lock().await;
        match cache.get(&cache_key) {
            Some(CachedArkSubmit::Complete(response)) => return Ok(response.clone()),
            Some(CachedArkSubmit::InFlight) => {
                return Err("相同字节 Seedance 任务正在提交，请勿重复操作".to_string())
            }
            None => {
                if cache.len() >= 200 {
                    cache.retain(|_, value| matches!(value, CachedArkSubmit::InFlight));
                }
                cache.insert(cache_key.clone(), CachedArkSubmit::InFlight);
            }
        }
    }

    let result = submit_task_once(&api_key, request).await;
    let mut cache = ark_submit_cache().lock().await;
    match &result {
        Ok(response) => {
            cache.insert(cache_key, CachedArkSubmit::Complete(response.clone()));
        }
        Err(_) => {
            cache.remove(&cache_key);
        }
    }
    result
}

async fn submit_task_once(
    api_key: &str,
    request: ArkSeedanceSubmitRequest,
) -> Result<ArkSeedanceSubmitResponse, String> {
    let model = request.model.trim();
    if model.is_empty() || model.len() > 256 || model.chars().any(char::is_control) {
        return Err("生成模型名称无效".to_string());
    }
    if request.prompt.len() > 20_000 || request.prompt.chars().any(|value| value == '\0') {
        return Err("视频提示词过长或包含无效字符".to_string());
    }
    if request.prompt.trim().is_empty() && request.references.is_empty() {
        return Err("提示词和参考素材不能同时为空".to_string());
    }
    if !(1..=300).contains(&request.duration) {
        return Err("自定义视频时长必须是 1-300 秒的整数".to_string());
    }

    let image_count = request
        .references
        .iter()
        .filter(|reference| reference.kind == "image")
        .count();
    let video_count = request
        .references
        .iter()
        .filter(|reference| reference.kind == "video")
        .count();
    let audio_count = request
        .references
        .iter()
        .filter(|reference| reference.kind == "audio")
        .count();
    if image_count > 9 || video_count > 3 || audio_count > 3 {
        return Err(
            "参考素材超过 Seedance 2.0 限制：最多 9 张图片、3 段视频、3 段音频".to_string(),
        );
    }

    let mut content = Vec::with_capacity(request.references.len() + 1);
    if !request.prompt.trim().is_empty() {
        content.push(json!({ "type": "text", "text": request.prompt.trim() }));
    }
    for reference in &request.references {
        content.push(reference_content(reference)?);
    }

    let payload = generation_payload(&request, model, content);

    let response = http_client(90)?
        .post(format!(
            "{ARK_SEEDANCE_ENDPOINT}/contents/generations/tasks"
        ))
        .bearer_auth(api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|error| format!("创建字节 Seedance 任务失败：{}", error.without_url()))?;
    let status = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("字节 Seedance 创建响应无法解析：{error}"))?;
    if !status.is_success() {
        return Err(format!(
            "字节 Seedance 创建任务返回 HTTP {}：{}",
            status.as_u16(),
            provider_error(&raw)
        ));
    }
    let task_id = raw
        .get("id")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| format!("字节 Seedance 未返回任务 ID：{raw}"))?
        .to_string();
    Ok(ArkSeedanceSubmitResponse { task_id, raw })
}

pub async fn query_task(request: ArkSeedanceQueryRequest) -> Result<Value, String> {
    let api_key = stored_api_key()?;
    let task_id = request.task_id.trim();
    if task_id.is_empty()
        || task_id.len() > 256
        || !task_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err("字节 Seedance 任务 ID 无效".to_string());
    }
    let response = http_client(45)?
        .get(format!(
            "{ARK_SEEDANCE_ENDPOINT}/contents/generations/tasks/{task_id}"
        ))
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|error| format!("查询字节 Seedance 任务失败：{}", error.without_url()))?;
    let status = response.status();
    let raw: Value = response
        .json()
        .await
        .map_err(|error| format!("字节 Seedance 查询响应无法解析：{error}"))?;
    if !status.is_success() {
        return Err(format!(
            "字节 Seedance 查询返回 HTTP {}：{}",
            status.as_u16(),
            provider_error(&raw)
        ));
    }
    Ok(raw)
}

fn key_suffix(value: &str) -> String {
    let mut suffix: Vec<char> = value.chars().rev().take(6).collect();
    suffix.reverse();
    suffix.into_iter().collect()
}

fn key_fingerprint(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    digest
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn asset_validation_body(project_name: &str) -> Value {
    json!({
        "Filter": { "GroupType": "LivenessFace" },
        "PageNumber": 1,
        "PageSize": 1,
        "ProjectName": project_name,
    })
}

pub fn credential_state() -> Result<ArkSeedanceCredentialState, String> {
    migrate_legacy_asset_credentials()?;
    let (configured, key_suffix_value, key_fingerprint_value) =
        match credential_entry()?.get_password() {
            Ok(api_key) if !api_key.trim().is_empty() => (
                true,
                key_suffix(api_key.trim()),
                key_fingerprint(api_key.trim()),
            ),
            Ok(_) | Err(keyring::Error::NoEntry) => (false, String::new(), String::new()),
            Err(error) => return Err(format!("读取系统凭据库失败：{error}")),
        };
    let access_key = optional_asset_credential(ASSET_ACCESS_KEY_ACCOUNT)?;
    let has_secret = optional_asset_credential(ASSET_SECRET_KEY_ACCOUNT)?.is_some();
    let project_name =
        optional_asset_credential(ASSET_PROJECT_ACCOUNT)?.unwrap_or_else(|| "default".to_string());
    let asset_configured = access_key.is_some() && has_secret && !project_name.trim().is_empty();
    Ok(ArkSeedanceCredentialState {
        configured,
        key_suffix: key_suffix_value,
        key_fingerprint: key_fingerprint_value,
        endpoint: ARK_SEEDANCE_ENDPOINT,
        asset_configured,
        access_key_suffix: access_key.as_deref().map(key_suffix).unwrap_or_default(),
        asset_key_fingerprint: access_key
            .as_deref()
            .map(key_fingerprint)
            .unwrap_or_default(),
        project_name,
        asset_endpoint: ASSET_HOST,
    })
}

pub async fn save_asset_credential(
    request: ArkSeedanceAssetCredentialSaveRequest,
) -> Result<ArkSeedanceCredentialState, String> {
    migrate_legacy_asset_credentials()?;
    let access_key_draft = request.access_key_id.trim();
    let secret_key_draft = request.secret_access_key.trim();
    if access_key_draft.is_empty() != secret_key_draft.is_empty() {
        return Err("更新云端素材凭据时，Access Key ID 与 Secret Access Key 必须同时填写，不能把新字段与旧字段混用。".to_string());
    }
    let access_key_id = if access_key_draft.is_empty() {
        optional_asset_credential(ASSET_ACCESS_KEY_ACCOUNT)?.unwrap_or_default()
    } else {
        access_key_draft.to_string()
    };
    let secret_access_key = if secret_key_draft.is_empty() {
        optional_asset_credential(ASSET_SECRET_KEY_ACCOUNT)?.unwrap_or_default()
    } else {
        secret_key_draft.to_string()
    };
    let project_name = request.project_name.trim();
    if access_key_id.is_empty() || secret_access_key.is_empty() || project_name.is_empty() {
        return Err("Access Key ID、Secret Access Key 和 ProjectName 必须同时填写".to_string());
    }
    if access_key_id.to_ascii_lowercase().starts_with("ark-") {
        return Err("Access Key ID 填写错误：ark- 开头的是视频 API Key。云端素材需要火山引擎 IAM 密钥管理中的 Access Key ID 和配套 Secret Access Key。".to_string());
    }
    if access_key_id.len() > 512
        || secret_access_key.len() > 4096
        || project_name.len() > 128
        || access_key_id.chars().any(char::is_control)
        || secret_access_key.chars().any(char::is_control)
        || project_name.chars().any(char::is_control)
    {
        return Err("真人/虚拟人素材凭据格式无效".to_string());
    }
    let credentials = AssetCredentials {
        access_key_id: access_key_id.clone(),
        secret_access_key: secret_access_key.clone(),
        project_name: project_name.to_string(),
    };
    call_asset_api_with_credentials(
        &credentials,
        "ListAssetGroups",
        asset_validation_body(project_name),
    )
    .await
    .map_err(|error| format!("云端素材凭据未保存：{error}"))?;
    asset_credential_entry(ASSET_ACCESS_KEY_ACCOUNT)?
        .set_password(&access_key_id)
        .map_err(|error| format!("保存 Access Key ID 失败：{error}"))?;
    asset_credential_entry(ASSET_SECRET_KEY_ACCOUNT)?
        .set_password(&secret_access_key)
        .map_err(|error| format!("保存 Secret Access Key 失败：{error}"))?;
    asset_credential_entry(ASSET_PROJECT_ACCOUNT)?
        .set_password(project_name)
        .map_err(|error| format!("保存 ProjectName 失败：{error}"))?;
    credential_state()
}

pub fn clear_asset_credential() -> Result<ArkSeedanceCredentialState, String> {
    for account in [
        ASSET_ACCESS_KEY_ACCOUNT,
        ASSET_SECRET_KEY_ACCOUNT,
        ASSET_PROJECT_ACCOUNT,
    ] {
        match asset_credential_entry(account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(error) => return Err(format!("清除云端素材凭据失败：{error}")),
        }
    }
    if let Ok(api_key) = stored_api_key() {
        let legacy_profile = key_fingerprint(&api_key);
        for account in [
            ASSET_ACCESS_KEY_ACCOUNT,
            ASSET_SECRET_KEY_ACCOUNT,
            ASSET_PROJECT_ACCOUNT,
        ] {
            match legacy_asset_credential_entry(account, &legacy_profile)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(error) => return Err(format!("清除旧版云端素材凭据失败：{error}")),
            }
        }
    }
    credential_state()
}

pub fn save_credential(
    request: ArkSeedanceCredentialSaveRequest,
) -> Result<ArkSeedanceCredentialState, String> {
    let api_key = request.api_key.trim();
    if api_key.is_empty() {
        return Err("ARK API Key 不能为空".to_string());
    }
    if api_key.len() > 4096 || api_key.chars().any(char::is_control) {
        return Err("ARK API Key 格式无效".to_string());
    }
    credential_entry()?
        .set_password(api_key)
        .map_err(|error| format!("保存 ARK API Key 失败：{error}"))?;
    credential_state()
}

pub fn clear_credential() -> Result<ArkSeedanceCredentialState, String> {
    match credential_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => credential_state(),
        Err(error) => Err(format!("清除 ARK API Key 失败：{error}")),
    }
}

#[cfg(test)]
#[path = "ark_seedance/tests.rs"]
mod tests;
