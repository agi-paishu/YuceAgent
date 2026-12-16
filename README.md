# 语策Agent客户端

这个目录是独立的 Tauri 客户端源码。使用本地账号 `admin`、密码 `admin` 登录。登录状态只保存在当前桌面进程中。默认凭据公开，适用于个人桌面使用。

## 启动

准备 Node.js、Rust 和 Tauri 对应平台的工具链。Windows x64 在首次启动前执行：

```powershell
npm ci
npm run chaojizhiti:prepare
npm run ffmpeg:prepare
npm run tauri:dev
```

开发端口为 5178。运行库是本机准备的构建依赖，不需要提交到仓库。Windows 以外的平台仍需按目标平台准备智体运行库，视频工具可从系统 PATH 获取。

## 模型和素材配置

登录后打开「模型配置」，分别填写文字、图片和视频的 API 地址、Key 与模型。OpenAI 兼容服务一般填写完整基址，例如 `https://api.example.com/v1`，模型名填写服务实际提供的 ID。模型支持手动输入，也可从服务支持的模型列表读取。普通模型配置保存在应用本地存储中。ARK 凭据使用开源副本独立的系统凭据库项。

使用需要上传视频或图片的流程时，在启动客户端前将环境变量 `GUANG_MEDIA_RELAY_URL` 设为自己的 HTTPS 素材上传端点，例如 `https://oss.example.com/api/upload`。端点接收 multipart 的 `file` 字段，返回含 `status: "ok"` 与公网 HTTPS `url` 的 JSON。只做文字生成或直接通过模型 API 处理图片时，无需配置素材中转。

分发前请确定本项目源码及第三方组件的发布许可。根目录未代选开源许可证。
