# 在 Codex 中使用 DisyLab

这一版连接已打开的 DisyLab 网页，可读取和编辑画布，生成文字、图片、视频、音频，并把素材取回 Codex 工作区或从工作区导入画布。DisyLab 无须安装桌面端。

## 首次连接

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

## 可以直接提出的任务

- “看看这张画布，解释节点之间的关系。”
- “在当前画布添加三张产品场景图节点，先写提示词，不生成。”
- “使用已启用模型生成第二个节点，完成后把原图给我。”
- “把这张图连到视频节点，生成一条 6 秒视频，取回视频文件。”
- “把工作区里的产品图放回画布，作为下一步参考。”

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
- 只授权一个项目，修改和生成要求网页正打开目标画布；读取可以访问该授权项目内的其他画布。可以在“连接 Codex”弹窗随时断开。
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
