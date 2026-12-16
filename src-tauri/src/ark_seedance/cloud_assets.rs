use super::*;

fn field_text(value: &Value, keys: &[&str]) -> String {
    keys.iter()
        .find_map(|key| value.get(*key).and_then(Value::as_str))
        .unwrap_or_default()
        .to_string()
}

pub(super) fn create_aigc_group_body(name: &str, description: &str, project_name: &str) -> Value {
    json!({
        "Name": name,
        "Description": description,
        "GroupType": "AIGC",
        "ProjectName": project_name,
    })
}

pub(super) fn create_aigc_asset_body(
    group_id: &str,
    url: &str,
    name: &str,
    project_name: &str,
) -> Value {
    json!({
        "GroupId": group_id,
        "URL": url,
        "Name": name,
        "AssetType": "Image",
        "ProjectName": project_name,
    })
}

pub(super) fn delete_asset_body(id: &str, project_name: &str) -> Value {
    json!({ "Id": id, "ProjectName": project_name })
}

pub(super) fn list_group_assets_body(
    group_id: &str,
    page_number: u64,
    project_name: &str,
) -> Value {
    json!({
        "Filter": {
            "GroupIds": [group_id],
            "GroupType": "AIGC",
            "Statuses": ["Active", "Processing", "Failed"],
        },
        "PageNumber": page_number,
        "PageSize": 100,
        "SortBy": "CreateTime",
        "SortOrder": "Desc",
        "ProjectName": project_name,
    })
}

fn validate_group_id(group_id: &str) -> Result<&str, String> {
    let group_id = group_id.trim();
    if !group_id.starts_with("group-") || group_id.len() > 256 {
        return Err("虚拟人素材分类 GroupId 无效".to_string());
    }
    Ok(group_id)
}

fn validate_asset_id(asset_id: &str) -> Result<&str, String> {
    let asset_id = asset_id.trim();
    if !asset_id.starts_with("asset-") || asset_id.len() > 256 {
        return Err("虚拟人素材 AssetId 无效".to_string());
    }
    Ok(asset_id)
}

async fn require_aigc_group(
    credentials: &AssetCredentials,
    group_id: &str,
) -> Result<Value, String> {
    let group_id = validate_group_id(group_id)?;
    let group = call_asset_api_with_credentials(
        credentials,
        "GetAssetGroup",
        json!({ "Id": group_id, "ProjectName": &credentials.project_name }),
    )
    .await?;
    if field_text(&group, &["GroupType", "groupType"]) != "AIGC" {
        return Err("当前操作只允许 AIGC 虚拟人分类，不能修改真人授权素材".to_string());
    }
    Ok(group)
}

async fn require_aigc_asset(
    credentials: &AssetCredentials,
    asset_id: &str,
) -> Result<Value, String> {
    let asset_id = validate_asset_id(asset_id)?;
    let asset = call_asset_api_with_credentials(
        credentials,
        "GetAsset",
        json!({ "Id": asset_id, "ProjectName": &credentials.project_name }),
    )
    .await?;
    let group_id = field_text(&asset, &["GroupId", "groupId"]);
    require_aigc_group(credentials, &group_id).await?;
    Ok(asset)
}

pub async fn create_aigc_group(
    request: ArkSeedanceCloudGroupCreateRequest,
) -> Result<ArkSeedanceCloudCreateResponse, String> {
    let credentials = stored_asset_credentials()?;
    let name = request.name.trim();
    let description = request.description.as_deref().unwrap_or_default().trim();
    if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err("虚拟人名称必须为1-64个有效字符".to_string());
    }
    if description.chars().count() > 300 || description.chars().any(char::is_control) {
        return Err("虚拟人说明不能超过300个字符".to_string());
    }
    let result = call_asset_api(
        "CreateAssetGroup",
        create_aigc_group_body(name, description, &credentials.project_name),
    )
    .await?;
    let id = field_text(&result, &["Id", "id"]);
    if !id.starts_with("group-") {
        return Err("火山方舟创建虚拟人成功，但没有返回有效的 GroupId".to_string());
    }
    Ok(ArkSeedanceCloudCreateResponse { id })
}

pub async fn create_aigc_asset(
    request: ArkSeedanceCloudAssetCreateRequest,
) -> Result<ArkSeedanceCloudCreateResponse, String> {
    let credentials = stored_asset_credentials()?;
    let group_id = validate_group_id(&request.group_id)?;
    let url = request.url.trim();
    let valid_url = reqwest::Url::parse(url)
        .is_ok_and(|parsed| parsed.scheme() == "https" && parsed.host_str().is_some());
    if !valid_url {
        return Err("虚拟人素材必须使用可公开访问的 HTTPS 图片地址".to_string());
    }
    let name = request.name.as_deref().unwrap_or_default().trim();
    if name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err("素材名称不能超过64个字符".to_string());
    }
    require_aigc_group(&credentials, group_id).await?;
    let result = call_asset_api(
        "CreateAsset",
        create_aigc_asset_body(group_id, url, name, &credentials.project_name),
    )
    .await?;
    let id = field_text(&result, &["Id", "id"]);
    if !id.starts_with("asset-") {
        return Err("火山方舟已接收素材，但没有返回有效的 AssetId".to_string());
    }
    Ok(ArkSeedanceCloudCreateResponse { id })
}

pub async fn delete_aigc_asset(request: ArkSeedanceCloudAssetDeleteRequest) -> Result<(), String> {
    let credentials = stored_asset_credentials()?;
    let asset_id = validate_asset_id(&request.id)?;
    require_aigc_asset(&credentials, asset_id).await?;
    call_asset_api_with_credentials(
        &credentials,
        "DeleteAsset",
        delete_asset_body(asset_id, &credentials.project_name),
    )
    .await?;
    Ok(())
}

pub async fn clear_aigc_group(
    request: ArkSeedanceCloudGroupClearRequest,
) -> Result<ArkSeedanceCloudGroupClearResponse, String> {
    let credentials = stored_asset_credentials()?;
    let group_id = validate_group_id(&request.group_id)?;
    require_aigc_group(&credentials, group_id).await?;

    // Collect all IDs before deletion so pagination cannot shift during the clear operation.
    let mut asset_ids = Vec::new();
    let mut page_number = 1_u64;
    loop {
        let result = call_asset_api_with_credentials(
            &credentials,
            "ListAssets",
            list_group_assets_body(group_id, page_number, &credentials.project_name),
        )
        .await?;
        let total = result
            .get("TotalCount")
            .or_else(|| result.get("totalCount"))
            .and_then(Value::as_u64)
            .unwrap_or(0);
        let items = result
            .get("Items")
            .or_else(|| result.get("items"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let page_count = items.len() as u64;
        for item in items {
            let id = field_text(&item, &["Id", "id"]);
            let item_group_id = field_text(&item, &["GroupId", "groupId"]);
            if item_group_id == group_id && validate_asset_id(&id).is_ok() {
                asset_ids.push(id);
            }
        }
        if page_count < 100 || (total > 0 && page_number * 100 >= total) || page_number >= 100 {
            break;
        }
        page_number += 1;
    }

    let mut deleted_ids = Vec::new();
    let mut failures = Vec::new();
    for asset_id in asset_ids {
        match call_asset_api_with_credentials(
            &credentials,
            "DeleteAsset",
            delete_asset_body(&asset_id, &credentials.project_name),
        )
        .await
        {
            Ok(_) => deleted_ids.push(asset_id),
            Err(message) => failures.push(ArkSeedanceCloudGroupClearFailure {
                id: asset_id,
                message,
            }),
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(ArkSeedanceCloudGroupClearResponse {
        deleted_ids,
        failures,
    })
}

pub async fn list_cloud_catalog(
    request: ArkSeedanceCloudCatalogRequest,
) -> Result<ArkSeedanceCloudCatalog, String> {
    let credentials = stored_asset_credentials()?;
    let group_types: Vec<&str> = match request.group_type.as_deref().map(str::trim) {
        Some("AIGC") => vec!["AIGC"],
        Some("LivenessFace") => vec!["LivenessFace"],
        Some("") | None => vec!["LivenessFace", "AIGC"],
        Some(_) => return Err("云端素材类型必须是 LivenessFace 或 AIGC".to_string()),
    };
    let mut groups = Vec::new();
    let mut assets = Vec::new();
    for group_type in group_types {
        let mut group_page = 1_u64;
        loop {
            let group_result = call_asset_api(
                "ListAssetGroups",
                json!({
                    "Filter": { "GroupType": group_type },
                    "PageNumber": group_page,
                    "PageSize": 100,
                    "SortBy": "CreateTime",
                    "SortOrder": "Desc",
                    "ProjectName": credentials.project_name,
                }),
            )
            .await?;
            let total = group_result
                .get("TotalCount")
                .or_else(|| group_result.get("totalCount"))
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let group_items = group_result
                .get("Items")
                .or_else(|| group_result.get("items"))
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let page_count = group_items.len() as u64;
            for item in group_items {
                groups.push(ArkSeedanceCloudGroup {
                    id: field_text(&item, &["Id", "id"]),
                    name: field_text(&item, &["Name", "name", "Title", "title"]),
                    description: field_text(&item, &["Description", "description"]),
                    group_type: {
                        let value = field_text(&item, &["GroupType", "groupType"]);
                        if value.is_empty() {
                            group_type.to_string()
                        } else {
                            value
                        }
                    },
                    project_name: field_text(&item, &["ProjectName", "projectName"]),
                });
            }
            if page_count < 100 || (total > 0 && group_page * 100 >= total) || group_page >= 100 {
                break;
            }
            group_page += 1;
        }

        let mut asset_page = 1_u64;
        loop {
            let asset_result = call_asset_api(
                "ListAssets",
                json!({
                    "Filter": {
                        "GroupType": group_type,
                        "Statuses": ["Active", "Processing", "Failed"],
                    },
                    "PageNumber": asset_page,
                    "PageSize": 100,
                    "SortBy": "CreateTime",
                    "SortOrder": "Desc",
                    "ProjectName": credentials.project_name,
                }),
            )
            .await?;
            let total = asset_result
                .get("TotalCount")
                .or_else(|| asset_result.get("totalCount"))
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let asset_items = asset_result
                .get("Items")
                .or_else(|| asset_result.get("items"))
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let page_count = asset_items.len() as u64;
            for item in asset_items {
                let error = item
                    .get("Error")
                    .or_else(|| item.get("error"))
                    .cloned()
                    .unwrap_or(Value::Null);
                assets.push(ArkSeedanceCloudAsset {
                    id: field_text(&item, &["Id", "id"]),
                    name: field_text(&item, &["Name", "name"]),
                    group_id: field_text(&item, &["GroupId", "groupId"]),
                    group_type: group_type.to_string(),
                    asset_type: field_text(&item, &["AssetType", "assetType"]),
                    status: field_text(&item, &["Status", "status"]),
                    preview_url: field_text(&item, &["URL", "Url", "url"]),
                    project_name: field_text(&item, &["ProjectName", "projectName"]),
                    error_code: field_text(&error, &["Code", "code"]),
                    error_message: field_text(&error, &["Message", "message"]),
                });
            }
            if page_count < 100 || (total > 0 && asset_page * 100 >= total) || asset_page >= 100 {
                break;
            }
            asset_page += 1;
        }
    }
    Ok(ArkSeedanceCloudCatalog {
        groups,
        assets,
        project_name: credentials.project_name,
    })
}
