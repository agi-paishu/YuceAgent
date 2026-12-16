# 媒体中转和云素材

中转由 `video_generation/media_relay.rs` 实现，按运行环境提供的上传地址发送本地文件，检查返回的公网 HTTPS URL。ARK 云素材由 `ark_seedance/cloud_assets.rs` 实现，沿用用户自己的方舟凭据，与原版系统凭据隔离。

回归入口为 Rust 单元测试。外部服务需要通过用户自己的地址和凭据验证。
