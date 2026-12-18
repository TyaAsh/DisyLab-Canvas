# 在 Codex、Grok Build、WorkBuddy 中使用 DisyLab

这一版连接已打开的 DisyLab 网页，可读取和编辑画布，生成文字、图片、视频、音频，并把素材取回客户端的本机工作区或从工作区导入画布。DisyLab 无须安装桌面端。使用的是标准 STDIO MCP，不限定 Codex。

网页入口：**设置 → MCP 连接**。面板按 Codex、Grok Build、WorkBuddy 排列，查看当前连接、生成配置、授权当前项目或断开。客户端显示 MCP 已启动，表示工具已加载；网页显示“已连接”，才表示项目已经授权。私人桌面版使用内置 Rust 服务，配置方式见[桌面版说明](desktop.md)。

**Edge、Chrome 等外部浏览器均可使用，不需要浏览器扩展。** 如果点击助手返回的链接时被带到内置浏览器，请复制完整链接，回到实际项目所在浏览器，在 **设置 → MCP 连接 → 在当前浏览器连接** 中粘贴并点击“继续授权”。网页会弹出独立的项目授权窗口，默认只读，确认后才建立连接。弹窗关闭后可点击“确认项目授权”再次打开。

连接链接须匹配当前页面的站点地址。`disylab.pages.dev`、`127.0.0.1:1420`、`localhost:1420` 是不同站点，项目数据也不能据此视为相同；如不匹配，请让客户端按当前页面地址获取链接。完整配对链接只用于本次授权，不保存到项目数据。

## 首次配置 Codex

在源码目录安装依赖后运行：

```sh
npm run mcp:install
```

安装器通过官方 `codex mcp add` 注册 `disylab`，由 Codex 自动启动本机服务。此操作不上传项目、不读取厂商 API Key，也不会开始生成。安装后在 Codex **新建对话**，发送：

> 连接 DisyLab，读取我授权的当前画布。

Codex 调用 `disylab_connect` 后会返回五分钟有效的连接链接。打开链接，在网页选择当前项目的权限，点击“连接当前项目”。生成权限默认关闭；需要模型生成时自行开启。已有 API 配置和模型选择继续在 DisyLab 管理。

也可手动注册，下面路径需要替换为本机真实路径：

```sh
codex mcp add disylab -- node /absolute/path/disylab/scripts/mcp/server.mjs --workspace /absolute/path/disylab --exports-dir /absolute/path/disylab/artifacts/disylab-mcp
```

默认打开 [在线版](https://disylab.pages.dev/)。本地开发可让 Codex 调用 `disylab_connect`，传 `app_url: "http://127.0.0.1:1420/"`。浏览器若询问是否允许网页访问本机连接服务，请确认该页面确为 DisyLab。关闭网页或退出 Codex 后不能继续接收新的指令。

## 首次配置 Grok Build

在源码目录运行 `npm run mcp:install:grok`。安装器备份并合并 `~/.cursor/mcp.json`，保留已有连接器。在 Grok Build 的 Customize → MCP 中启用 `disylab`，新建对话后获取链接并授权网页项目。路径遵循 [Grok Build 官方 MCP 文档](https://docs.grok.com/build/agents-window/mcp)。本地 stdio 连接需要运行在同一台电脑上，远程云端助手无法访问本机服务。

## 首次配置 WorkBuddy

在运行 WorkBuddy 的电脑上安装 Node.js 22.12 或更新版本，下载源码并在源码目录运行 `npm install`，然后运行：

```sh
npm run mcp:install:workbuddy
```

安装器将本机 Node 和源码的真实路径合并到 `~/.workbuddy/mcp.json`，保留其他连接器和已有工具权限；修改前在原目录备份，格式损坏时拒绝覆盖。它不会启动生成或自动授权网页项目。

在 WorkBuddy 的 **连接器 → 自定义连接器** 中启用或重新连接 `disylab`，新建对话发送：

> 连接 DisyLab，读取我授权的当前画布。

打开返回的五分钟连接链接，确认当前项目并点击“连接当前项目”。之后直接在 WorkBuddy 对话中提出画布任务，调用同一套工具。图像可通过 MCP 图片内容取回，视频和音频返回文件；客户端是否内嵌预览取决于其实现。

手动配置时，可运行 `npm run mcp:config` 输出真实路径 JSON，再把 `mcpServers.disylab` 合并到 WorkBuddy 的“配置 MCP”中。也可在网页 **设置 → MCP 连接 → WorkBuddy → 手动配置或下载 JSON** 填写源码目录并复制。不要用整个文件覆盖已有连接器。

WorkBuddy 与 WorkBuddy Code IDE 的配置位置不同：本安装命令针对 WorkBuddy 桌面客户端的 `.workbuddy/mcp.json`；Code IDE 应使用自身 MCP 管理页打开的配置文件，通常为 `.codebuddy/mcp.json`。参见 [WorkBuddy 连接器规范](https://open.workbuddy.cn/docs/connector)、[WorkBuddy Code IDE MCP 文档](https://www.workbuddy.cn/docs/ide/User-guide/MCP)。

## 网页授权与日常使用

1. 先在网页打开要操作的项目和画布。
2. 在已配置客户端的对话中发送“连接 DisyLab”。
3. 在项目所在浏览器打开新链接，或将链接粘贴到设置中的“在当前浏览器连接”。在独立授权弹窗确认项目和所需权限，再点击“连接当前项目”。默认只读；修改和生成权限按需勾选。
4. 回到客户端直接描述任务；网页设置中的状态应变为“已连接”。

生成权限默认关闭，API Key 始终在网页管理。每个网页标签页连接一个客户端；切换客户端时用对应的新链接重新授权。如果分别打开标签页连接两个客户端，请避免同时修改同一画布，以免旧标签页覆盖更新。需要调整权限时重新获取链接并授权。

本机客户端和本机桥接必须在同一台电脑上运行。只有远程 MCP URL 接口、或者运行在云电脑中的客户端不能直接访问用户电脑上的本机服务。浏览器打开线上 DisyLab 即可，不需要 DisyLab 桌面端。

## 线上网站的使用条件

当前支持“线上 DisyLab 网页 + 本机 Codex / WorkBuddy”：每位使用者在自己的电脑配置 MCP 服务，打开网页中的项目，通过客户端返回的链接授权，并保持网页和客户端运行。网页使用当前浏览器可访问的项目数据；部署网站本身不会将各用户的本地项目同步到云端。

当前正式站点 `https://disylab.pages.dev/` 已在本机服务的来源白名单中。换用自定义域名时，需要同步适配 `scripts/mcp/bridge.mjs` 的允许站点和连接入口，不能仅修改网站部署地址。

“任何用户只打开网站、不安装本机服务就接入客户端”尚未实现。它需要远程 MCP 服务、账号与项目授权，以及服务端可访问的项目和素材存储。现有本机 STDIO 服务不能作为远程 MCP URL 使用，也不支持关闭网页后的新操作。

## 可以直接提出的任务

- “看看这张画布，解释节点之间的关系。”
- “在当前画布添加三张产品场景图节点，先写提示词，不生成。”
- “使用已启用模型生成第二个节点，完成后把原图给我。”
- “添加一个产品展示视频节点，先写镜头和动作提示词，不生成。”
- “把这张图连到视频节点，按已启用模型支持的规格生成，完成后取回视频文件。”
- “把工作区里的产品图放回画布，作为下一步参考。”

视频生成需要先在网页 API 设置启用可用的视频模型，并在 MCP 连接时授予生成权限。时长、画幅和参考方式取决于所选模型；生成后可查询原任务进度，并取回视频文件。视频和音频不保证在每个客户端中内嵌播放。单个素材最多 64 MB，超过时须从网页下载。

文本节点的 `body` 是正文，`prompt` 是模型指令；图片、视频、音频的 `body` / `prompt` 用作生成提示词。文本生成复用网页当前选择的对话模型；其他三种能力可用 `connection_id` / `model_id` 按节点选择已启用模型。

## 工具

| 工具 | 用途 |
| --- | --- |
| `disylab_connect` / `disylab_status` | 建立连接、检查授权 |
| `disylab_get_context` / `disylab_list_canvases` | 获取项目当前画布、列出项目内画布 |
| `disylab_get_canvas` / `disylab_get_node` | 读取节点、提示词与连线；支持大型画布和长文本分页 |
| `disylab_list_models` | 查看已启用模型、连接标识和公开价格 |
| `disylab_edit_canvas` | 按版本号原子地新增、修改节点、添加参考连线 |
| `disylab_start_generation` / `disylab_get_task` | 提交一次生成、查询原任务 |
| `disylab_cancel_task` | 停止本地等待；不能保证撤销厂商任务或退款 |
| `disylab_get_asset` | 取回节点原始素材，图片也作为 MCP 图片内容返回 |
| `disylab_import_asset` | 将已配置工作区内的真实媒体文件添加到画布 |

编辑、导入和生成使用唯一 `operation_id`。同一操作重试须复用原编号，网页会返回已有结果或任务，不重新付费生成。修改前需读取最新 `revision`；发生版本冲突应先重新读取画布。正在生成或已锁定的节点不能被覆盖。

## 文件与连接范围

- 默认导出到安装目录下的 `artifacts/disylab-mcp/`。文件通过标准 MCP 资源和本地路径返回；不大于 5 MB 的 PNG、JPEG、WebP 图片额外返回内嵌图片。更大的素材使用本地文件链接，避免超出客户端消息限制。视频、音频返回原文件，客户端能否内嵌播放取决于其能力。
- 单个素材上限 64 MB，每个服务进程最多导出 100 份。更大的文件可从网页下载。服务退出后已导出的文件仍保留。
- 导入限制在安装时配置的 `--workspace` 目录，解析真实路径后检查，拒绝目录穿越和指向范围外的链接。
- 只授权一个项目，修改和生成要求网页正打开目标画布；读取可以访问该授权项目内的其他画布。可以在“设置 → MCP 连接”中随时断开。
- API Key、完整连接配置和浏览器凭据不在 MCP 数据接口中。配对码一次性使用且绑定网页来源；本机服务仅监听 `127.0.0.1`，并校验 Host、Origin、会话令牌与权限。
- 会话令牌仅存当前网页会话；操作收据保留在本地，用于重载后的去重和结果查询。关闭网页时已被厂商受理的任务可能继续运行，可使用网页现有取回功能恢复。

这一版使用 **标准 STDIO MCP + 网页连接桥接**，不包含公网 OAuth、云端项目同步或关闭网页后的后台执行服务。后续可在保持工具接口的基础上替换传输与存储层。

## 验证

```sh
npm run test:mcp
npm test
npm run build
```

开发验收页是 `scripts/mcp/acceptance.html`，须使用独立的本地 1421 端口；页面明确拦截外部生成调用，只使用本地素材和模拟接口。它不包含在生产入口中。
