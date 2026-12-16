use super::{
    asset_api_error, asset_signed_headers, asset_validation_body, create_aigc_asset_body,
    create_aigc_group_body, delete_asset_body, generation_payload, key_fingerprint, key_suffix,
    list_group_assets_body, reference_content, ArkSeedanceReferenceInput,
    ArkSeedanceSubmitRequest, AssetCredentials,
};
use chrono::{TimeZone, Utc};
use serde_json::json;

#[test]
fn key_suffix_keeps_at_most_six_characters() {
    assert_eq!(key_suffix("abcdef123456"), "123456");
    assert_eq!(key_suffix("abc"), "abc");
}

#[test]
fn key_fingerprint_is_stable_without_exposing_the_key() {
    assert_eq!(key_fingerprint("secret-key"), key_fingerprint("secret-key"));
    assert_ne!(
        key_fingerprint("secret-key"),
        key_fingerprint("another-key")
    );
    assert_eq!(key_fingerprint("secret-key").len(), 16);
}

#[test]
fn reference_content_maps_each_supported_media_type() {
    let image = reference_content(&ArkSeedanceReferenceInput {
        kind: "image".to_string(),
        url: "asset://asset-demo".to_string(),
    })
    .expect("asset image should be accepted");
    assert_eq!(image["type"], "image_url");
    assert_eq!(image["role"], "reference_image");
    assert_eq!(image["image_url"]["url"], "asset://asset-demo");

    let video = reference_content(&ArkSeedanceReferenceInput {
        kind: "video".to_string(),
        url: "https://cdn.example.com/reference.mp4".to_string(),
    })
    .expect("https video should be accepted");
    assert_eq!(video["type"], "video_url");
    assert_eq!(video["role"], "reference_video");
}

#[test]
fn reference_content_rejects_untrusted_urls() {
    let error = reference_content(&ArkSeedanceReferenceInput {
        kind: "image".to_string(),
        url: "http://127.0.0.1/private.png".to_string(),
    })
    .expect_err("non-https URL must be rejected");
    assert!(error.contains("HTTPS URL"));
}

#[test]
fn generation_payload_keeps_custom_duration_and_web_search_contract() {
    let request = ArkSeedanceSubmitRequest {
        request_id: "ark-contract-test".to_string(),
        model: "custom-endpoint".to_string(),
        prompt: "生成视频".to_string(),
        references: Vec::new(),
        generate_audio: true,
        ratio: "9:16".to_string(),
        duration: 30,
        web_search: true,
    };
    let payload = generation_payload(
        &request,
        request.model.as_str(),
        vec![json!({ "type": "text", "text": request.prompt.clone() })],
    );
    assert_eq!(payload["model"], "custom-endpoint");
    assert_eq!(payload["duration"], 30);
    assert_eq!(payload["watermark"], false);
    assert_eq!(payload["tools"][0]["type"], "web_search");
}

#[test]
fn asset_signature_uses_volcengine_v4_scope_without_exposing_secret() {
    let credentials = AssetCredentials {
        access_key_id: "test-access-key".to_string(),
        secret_access_key: "test-secret-key".to_string(),
        project_name: "default".to_string(),
    };
    let signed = asset_signed_headers(
        &credentials,
        "ListAssets",
        r#"{"ProjectName":"default"}"#,
        Utc.with_ymd_and_hms(2026, 8, 3, 2, 3, 4).unwrap(),
    )
    .expect("signature should be generated");
    assert_eq!(signed.x_date, "20260803T020304Z");
    assert!(signed
        .authorization
        .contains("Credential=test-access-key/20260803/cn-beijing/ark/request"));
    assert!(signed
        .authorization
        .contains("SignedHeaders=content-type;host;x-content-sha256;x-date"));
    assert!(!signed.authorization.contains("test-secret-key"));
    assert_eq!(
        signed.payload_hash,
        "7e0a39e645f91c0fa13aea4108715f9f85a3f55f8d3e6af22c41b5b9d11fbde3"
    );
    assert_eq!(
        signed.authorization,
        "HMAC-SHA256 Credential=test-access-key/20260803/cn-beijing/ark/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=4b3e8dbde8efa31172e9f206f14a8fd9132a5227c14bb6edd82c261afefc2663"
    );
}

#[test]
fn asset_signature_mismatch_is_reported_as_a_credential_pair_error() {
    let raw = json!({
        "ResponseMetadata": {
            "Error": {
                "Code": "SignatureDoesNotMatch",
                "Message": "The request signature we calculated does not match the signature you provided."
            }
        }
    });
    let message = asset_api_error("ListAssetGroups", reqwest::StatusCode::UNAUTHORIZED, &raw);
    assert!(message.contains("同一条访问密钥"));
    assert!(message.contains("ark-"));
    assert!(!message.contains("test-secret-key"));
}

#[test]
fn asset_validation_request_includes_required_filter_without_ark_key_data() {
    let body = asset_validation_body("proj-test");
    assert_eq!(body["Filter"]["GroupType"], "LivenessFace");
    assert_eq!(body["ProjectName"], "proj-test");
    assert!(body.get("ApiKey").is_none());
}

#[test]
fn aigc_group_creation_is_fixed_to_virtual_person_type_and_project() {
    let body = create_aigc_group_body("小美", "电商虚拟人", "proj-test");
    assert_eq!(body["Name"], "小美");
    assert_eq!(body["GroupType"], "AIGC");
    assert_eq!(body["ProjectName"], "proj-test");
    assert!(body.get("BytedToken").is_none());
}

#[test]
fn aigc_asset_creation_uses_public_url_and_image_type() {
    let body = create_aigc_asset_body(
        "group-demo",
        "https://oss.example.com/person.png",
        "正面图",
        "proj-test",
    );
    assert_eq!(body["GroupId"], "group-demo");
    assert_eq!(body["AssetType"], "Image");
    assert_eq!(body["URL"], "https://oss.example.com/person.png");
    assert_eq!(body["ProjectName"], "proj-test");
}

#[test]
fn aigc_asset_deletion_and_group_clear_are_scoped_to_project() {
    let delete_body = delete_asset_body("asset-demo", "proj-test");
    assert_eq!(delete_body["Id"], "asset-demo");
    assert_eq!(delete_body["ProjectName"], "proj-test");
    assert!(delete_body.get("GroupId").is_none());

    let list_body = list_group_assets_body("group-demo", 2, "proj-test");
    assert_eq!(list_body["Filter"]["GroupIds"][0], "group-demo");
    assert_eq!(list_body["Filter"]["GroupType"], "AIGC");
    assert_eq!(list_body["PageNumber"], 2);
    assert_eq!(list_body["ProjectName"], "proj-test");
}
