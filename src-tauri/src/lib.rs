#![recursion_limit = "256"]

mod agent_runtime;
mod ark_seedance;
mod auth;
mod engine;
mod fixed_templates;
mod image_parser;
mod job_types;
mod process_utils;
mod prompt_runtime;
mod providers;
mod secured_commands;
mod video_downloader;
mod video_generation;
mod video_replication;
mod video_runtime;

use engine::JobRegistry;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shutdown_started = Arc::new(AtomicBool::new(false));
    let shutdown_for_window = shutdown_started.clone();
    let builder = tauri::Builder::default()
        .manage(JobRegistry::default())
        .manage(agent_runtime::AgentRuntimeState::default())
        .manage(auth::AuthRuntimeState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if shutdown_for_window.swap(true, Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                let app = window.app_handle().clone();
                let window = window.clone();
                tauri::async_runtime::spawn(async move {
                    agent_runtime::shutdown_runtime(&app).await;
                    let _ = window.close();
                });
            }
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        });
    builder
        .invoke_handler(tauri::generate_handler![
            auth::local_login,
            auth::local_session_active,
            secured_commands::start_image_batch,
            secured_commands::stop_image_batch,
            secured_commands::stop_image_item,
            secured_commands::compose_prompt_runtime,
            secured_commands::run_text_generation,
            secured_commands::cancel_text_generation,
            secured_commands::stage_uploaded_images,
            secured_commands::prepare_batch_images,
            secured_commands::import_generated_image_to_upload,
            secured_commands::save_preview_image,
            secured_commands::cleanup_staged_uploads,
            secured_commands::save_smart_template_reference_asset,
            secured_commands::delete_smart_template_reference_assets,
            secured_commands::copy_smart_template_reference_scheme_assets,
            secured_commands::cleanup_smart_template_reference_assets,
            secured_commands::check_local_files_exist,
            secured_commands::scan_batch_product_folder,
            secured_commands::move_failed_style_folders,
            secured_commands::download_douyin_video,
            secured_commands::run_video_analysis,
            secured_commands::cancel_video_analysis,
            secured_commands::extract_video_segment_frames,
            secured_commands::check_video_relay,
            secured_commands::upload_video_relay,
            secured_commands::upload_video_relay_path,
            secured_commands::video_replication_project_create,
            secured_commands::video_replication_project_save,
            secured_commands::video_replication_project_load,
            secured_commands::video_replication_project_list,
            secured_commands::video_replication_extract_frames,
            secured_commands::video_replication_compose,
            secured_commands::submit_video_generation,
            secured_commands::query_video_generation,
            secured_commands::download_generated_video,
            secured_commands::allow_media_preview,
            secured_commands::get_seedance_asset_detail,
            secured_commands::get_seedance_cloud_group,
            secured_commands::list_seedance_cloud_assets,
            secured_commands::get_ark_seedance_credential_state,
            secured_commands::save_ark_seedance_credential,
            secured_commands::clear_ark_seedance_credential,
            secured_commands::save_ark_seedance_asset_credential,
            secured_commands::clear_ark_seedance_asset_credential,
            secured_commands::list_ark_seedance_cloud_catalog,
            secured_commands::create_ark_seedance_aigc_group,
            secured_commands::create_ark_seedance_aigc_asset,
            secured_commands::delete_ark_seedance_aigc_asset,
            secured_commands::clear_ark_seedance_aigc_group,
            secured_commands::submit_ark_seedance_task,
            secured_commands::query_ark_seedance_task,
            secured_commands::open_folder_in_explorer,
            secured_commands::get_default_output_dir,
            secured_commands::get_persisted_save_path,
            secured_commands::set_persisted_save_path,
            secured_commands::list_recent_output_images,
            secured_commands::query_new_api_token_usage,
            secured_commands::query_new_api_token_logs,
            secured_commands::agent_project_open,
            secured_commands::agent_project_select_model,
            secured_commands::agent_runtime_start,
            secured_commands::agent_runtime_stop,
            secured_commands::agent_runtime_restart,
            secured_commands::agent_runtime_status,
            secured_commands::agent_ipc_send,
            secured_commands::agent_stage_attachment,
            secured_commands::agent_sessions_list,
            secured_commands::agent_session_read,
            secured_commands::agent_mcp_get,
            secured_commands::agent_mcp_save,
            secured_commands::agent_mcp_test,
            secured_commands::agent_secret_set,
            secured_commands::agent_secret_remove,
            secured_commands::agent_skills_list,
            secured_commands::agent_skill_save,
            secured_commands::agent_skill_remove,
            secured_commands::agent_skill_import,
            secured_commands::agent_kms_list,
            secured_commands::agent_kms_read,
            secured_commands::agent_kms_write,
            secured_commands::agent_kms_remove,
            secured_commands::agent_kms_import,
            secured_commands::agent_prompt_get,
            secured_commands::agent_prompts_list,
            secured_commands::agent_prompt_save,
            secured_commands::agent_prompt_reset,
            secured_commands::agent_prompt_variables_get,
            secured_commands::agent_prompt_variables_save
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
