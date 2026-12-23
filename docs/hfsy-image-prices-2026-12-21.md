# HFSY 图像型号与估价 · 2026-12-21

经项目现有 Cloudflare 转发读取 HFSY 同一官方 `/api/pricing`，实际返回 97 个型号、20 个图像报价；本机直连仅返回 61 个型号、3 个图像报价。此差异由网络地域造成，不能将局部结果解读为其他型号没有报价。此读取不携带 API Key，不改系统代理。

已将以下 20 个带价型号接入目录；网页显示账号有权限的交集。以下沿用应用的公开人民币估价口径，实际费用以账号分组、平台用量及账单为准。

| 型号 | 每张公开估价 |
| --- | ---: |
| `gpt-image-2` | ¥0.02 |
| `gpt-image-2.5` | ¥0.02 |
| `gpt-image-2.5-flare` | ¥0.08 |
| `gpt-image-2.5-sunburst` | ¥0.09 |
| `gpt-image-2.6` | ¥0.02 |
| `gpt-image-2.6-flare` | ¥0.08 |
| `gpt-image-2.6-sunburst` | ¥0.09 |
| `gpt-image-2pro` | ¥0.08 |
| `gpt-image-2pro-4k` | ¥0.15 |
| `nano-banana-2` | ¥0.07 |
| `nano-banana-2.1` | ¥0.07 |
| `nano-banana-3` | ¥0.10 |
| `nano-banana-3-8k` | ¥0.18 |
| `nano-banana-pro` | ¥0.12 |
| `gemini-3-pro-image-preview` | ¥0.12 |
| `gemini-3.1-flash-image-preview` | ¥0.07 |
| `seedream-5.5-1.5k` | ¥0.10 |
| `seedream-5.5-2k` | ¥0.20 |
| `seedream-5.5-3k` | ¥0.40 |
| `mj_imagine` | ¥0.40 |

生成入口按张数相乘；例如 Seedream 5.5 2K 三张约 ¥0.60、GPT Image 2.6 四张约 ¥0.08。多模型对比合计各模型单次费用。

另核对到生成接口 `seedream-5.0-pro`、`seedream-5.5`、`mj_blend`，但本次完整结果中没有对应报价，按用户要求暂不列入可选目录；这只描述此次结果，不认定上游不存在价格。`mj_action`、`mj_describe` 为辅助操作，不作为普通出图型号列入。

来源：[HFSY 官方价格页](https://www.hfsyapi.cn/pricing)、[官方接口文档](https://www.hfsyapi.cn/docs/api)、[项目现有公共价格转发](https://disylab.pages.dev/hfsy/__root__/api/pricing)。公共请求不含账号凭据。
