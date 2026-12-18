# DisyLab 私人桌面版

桌面界面延续网页画布，数据库、素材文件、模型请求与下载、视频抽帧以及 MCP 服务在本机 Rust 进程执行。Windows 使用系统 WebView2 显示界面，无须安装 Node.js。

## 个人构建

`npm run desktop:private` 生成 Windows NSIS 安装包。个人构建需要本机 `.local/private-desktop/hfsy-bootstrap.dpapi`，它仅能由创建时的 Windows 用户解密。该文件、个人构建配置和安装包都不能提交公开仓库。公共源码和网站构建不包含 API 密钥。

Windows 首次运行把个人密钥写入 Windows 凭据管理器；前端只持有无权限的占位符。原生请求仅在允许的 HFSY 地址注入凭据，重定向逐次检查。账户余额、密钥用量和调用日志只出现在私人桌面版。

`npm run desktop:dev` 用于开发，`npm run desktop:build` 构建无私人凭据的普通应用。macOS 源码包含 Keychain 读取适配，但本次 Windows 构建不产出或验证 macOS 安装包。macOS 还需要在 Mac 上设置凭据、构建、签名并公证。

## MCP

打开设置 → MCP 连接，选择 Codex、Grok Build、WorkBuddy，点击配置。程序备份并合并客户端配置，只添加 `disylab-desktop`，保留已有连接器。客户端启用后新建对话，再在 DisyLab 授权当前项目。修改和模型生成是独立权限。

桌面端必须保持打开。内置 MCP 使用同一个可执行文件的 `--mcp` 模式，不依赖源码或 Node。仅监听本机随机端口，使用本机随机凭据；网站不能直接访问此内置服务。

普通窗口通过 Tauri 官方[单实例插件](https://v2.tauri.app/plugin/single-instance/)限制为一个；再次启动会显示并聚焦已有窗口。`--mcp` 和 `--diagnose` 是独立命令模式，不创建第二个画布窗口。

图片尽可能直接返回对话，视频和音频返回本地文件路径。MCP 素材交换目录在设置内显示。导入仅允许这个目录内的文件，不允许任意读取磁盘。生成和导入必须使用稳定的 `operation_id`；超时后查询原任务，不能自动再次付费生成。

## 数据与性能

元数据写入 SQLite WAL；素材使用本地文件，数据库仅记录引用。旧桌面 WebView 中的 IndexedDB 会迁移并保留原数据作为备份。网页浏览器中的项目不会自动跨浏览器搬迁；请导出完整工作区，再在桌面版导入。

桌面画布仅挂载视野内节点；生成进度按节点订阅，动作回调保持稳定；图片节点优先加载原生缩略图，生成、预览和导出保留原文件。FFmpeg 在后台进程读取本地视频预览，最多同时进行两项抽帧。

FFmpeg 为独立随包工具，许可证和构建来源位于安装目录的 `licenses` 中。模型生成依赖网络与 HFSY 可用额度，画布和本地素材可离线使用。
