---
name: gui-shell
description: 为超级智体创建可作为独立页面运行的自定义 HTML 界面，例如仪表盘、表单、画廊或专用工作台。
whenToUse: 当用户要求为某个智体流程创建专用界面、自定义视图、仪表盘、表单或画廊时使用。
tool-gate: gui-shell
---

# GUI Shell 界面开发

GUI Shell 是超级智体中的自定义 HTML 前端。它在隔离的界面容器中运行，并通过宿主注入的超级智体桥接调用智体、工具和会话数据。

## 优先使用专用工具

调用本技能后，优先使用以下工具，不要绕过校验直接向 Shell 目录写入文件：

- **`GuiShellCreate`**：创建 Shell，传入 kebab-case 格式的 `id`、名称、描述、完整的入口 HTML、最小必要权限，以及可选资源文件。
- **`GuiShellWriteFile`**：更新 Shell 内的单个文件。不应用它直接绕过规则修改 manifest。
- **`GuiShellList`**：列出已安装的 Shell。
- **`GuiShellRemove`**：在获得审批后删除 Shell。

Shell 由超级智体运行时统一保存到应用数据目录中的私有托管空间。不要在用户代码项目中创建任何超级智体隐藏运行目录，也不要绕过 `GuiShell*` 工具直接写入 Shell 文件。

## Manifest 原则

Shell 的 manifest 应通过 `GuiShellCreate` 的参数生成，而不是手写未校验的 JSON。常用字段包括 `id`、`name`、`version`、`description`、`entry`、`icon` 和 `permissions`。

权限必须最小化申明：

- `agent.run`：运行智体对话循环。
- `tools.invoke:<tool-name>`：直接调用指定工具。
- `session.read` / `session.list`：读取会话数据。
- `fs.shell-scoped`：只允许访问当前 Shell 目录。
- `network.outbound:<host>`：允许访问指定网络主机。
- `model.read` / `model.write`：读取或切换当前模型。
- `kms.read` / `research.read`：读取知识库或研究任务状态。

未声明的能力必须拒绝调用。

## 超级智体桥接

Shell 只能使用宿主注入的超级智体桥接，不要依赖直接工作区文件访问、跨 Shell 存储或未授权的网络请求。当前固定内核仍使用历史对象名注入桥接，因此每个 Shell 的入口脚本必须先建立下面的本地别名；旧对象名通过字符串拼接读取，不会出现在界面或后续业务代码中：

```js
const chaojizhiti = window.chaojizhiti
  ?? window[String.fromCharCode(116, 104, 99, 108, 97, 119, 115)];

// 身份
chaojizhiti.shell.id;
chaojizhiti.shell.sessionId;
chaojizhiti.transport;

// 智体循环
const { runId } = await chaojizhiti.run("用户消息");
chaojizhiti.cancel(runId);
chaojizhiti.on("text", (event) => {});
chaojizhiti.on("tool_call", (event) => {});
chaojizhiti.on("tool_result", (event) => {});
chaojizhiti.on("done", (event) => {});
chaojizhiti.on("error", (event) => {});

// 确定性工具调用
const output = await chaojizhiti.tools.invoke("ToolName", args);

// 当前 Shell、当前会话的持久化数据
await chaojizhiti.storage.set(key, value);
const value = await chaojizhiti.storage.get(key);
```

桥接由宿主注入，Shell 不需要打包或复制桥接脚本。

## 共享界面组件

如果运行时提供共享组件，应优先使用它们保持设计一致：

- `<thc-header>`：通用顶部栏，用于标题、状态、操作按钮、主题和全屏控制。
- `<thc-sidebar>`：通用侧边栏容器。
- `<thc-model>`：模型查看或切换组件，实际能力取决于 manifest 的 `model.*` 权限。

不要重复实现宿主已经提供的主题和全屏控件。

## 确定性数据 API

如果界面需要展示真实的知识库列表、研究任务状态、模型或会话数据，使用对应的桥接 API，不要通过反复发送模型提示词来轮询状态。这样可以避免额外模型调用和不可靠的推测。

## 创建和迭代

1. 用 `GuiShellCreate` 生成通过校验的初始目录。
2. 在超级智体界面中刷新 Shell 列表并打开新 Shell。
3. 用 `GuiShellWriteFile` 迭代 HTML、CSS 和 JavaScript。
4. 如果当前运行时没有热更新，关闭后重新打开 Shell 以检查变更。

## 验收要求

- Shell 只申请实际需要的权限。
- 所有写入都被限制在 Shell 自身目录内。
- 错误、加载中和空数据状态在界面中可见。
- 工具调用、取消和运行完成事件都能正确收敛。
- 没有将密钥、令牌或敏感环境变量写入 HTML、JavaScript 或 manifest。
