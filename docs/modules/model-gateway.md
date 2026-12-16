# 模型网关配置

`SettingsModal.tsx` 编辑独立的文字、图片、视频连接。地址处理保持用户的主机、端口与路径，具体接口后缀由各生成适配器补齐。普通模型 ID 保持原样，已知旧图片别名仍带分辨率路由。

验证入口为 `npm run build` 和 `node scripts/check-client-config.mjs`。
