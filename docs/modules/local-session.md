# 本地会话

Rust 入口为 `src-tauri/src/auth/mod.rs` 的 `local_login`、`local_session_active` 与业务门禁。入口页调用 Tauri 命令。进程内状态从未登录开始，校验成功后允许业务调用，关闭进程后失效。这个模块不访问网络或读取商业授权文件。

回归测试：`cargo test --manifest-path src-tauri/Cargo.toml --lib auth::tests`。
