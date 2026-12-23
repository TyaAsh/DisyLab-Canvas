use crate::{native_credentials, native_store::NativeStore};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::{ipc::Channel, Manager, State, WebviewWindow};
use tokio::io::AsyncWriteExt;

pub struct Network {
    client: reqwest::Client,
    cancel: Mutex<HashMap<String, tokio::sync::watch::Sender<bool>>>,
}
impl Network {
    pub fn new() -> Result<Self, String> {
        Ok(Self {
            client: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(30))
                .timeout(Duration::from_secs(1200))
                .build()
                .map_err(|_| "无法启动原生网络服务")?,
            cancel: Mutex::new(HashMap::new()),
        })
    }
}

/// Local diagnostics never print a credential, account balance or upstream response body.
pub fn diagnose() -> serde_json::Value {
    let credentials = native_credentials::read().is_ok();
    let runtime = match tokio::runtime::Runtime::new() {
        Ok(v) => v,
        Err(_) => return serde_json::json!({"credentials_installed":credentials,"error":"runtime"}),
    };
    runtime.block_on(async {
        let network = match Network::new() {
            Ok(v) => v,
            Err(_) => {
                return serde_json::json!({"credentials_installed":credentials,"error":"network"})
            }
        };
        let mut result = serde_json::json!({"credentials_installed":credentials});
        for (name, path) in [
            ("balance", "/api/usage/token/fund"),
            ("models", "/v1/models"),
        ] {
            let url = tauri::Url::parse(&format!("https://www.hfsyapi.cn{path}")).unwrap();
            let answer = async {
                let request_headers = headers(&HashMap::new(), &url, trusted(&url, "GET")?)?;
                let response = network
                    .client
                    .get(url)
                    .headers(request_headers)
                    .timeout(Duration::from_secs(30))
                    .send()
                    .await
                    .map_err(|_| "连接失败")?;
                let status = response.status().as_u16();
                let payload = response
                    .json::<serde_json::Value>()
                    .await
                    .map_err(|_| "响应无效")?;
                Ok::<_, String>((status, payload))
            }
            .await;
            match answer {
                Ok((status, payload)) => {
                    result[format!("{name}_http")] = serde_json::json!(status);
                    result[format!("{name}_ok")] = serde_json::json!(
                        status == 200
                            && if name == "balance" {
                                payload["data"]["balance"].is_number()
                            } else {
                                payload["data"].is_array()
                            }
                    );
                    if name == "models" {
                        result["model_count"] = serde_json::json!(payload["data"]
                            .as_array()
                            .map(Vec::len)
                            .unwrap_or(0));
                    }
                }
                Err(message) => result[format!("{name}_error")] = serde_json::json!(message),
            }
        }
        result
    })
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRequest {
    id: String,
    url: String,
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body_text: Option<String>,
    body_blob: Option<String>,
    form: Option<Vec<FormPart>>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormPart {
    name: String,
    value: Option<String>,
    blob: Option<String>,
    file_name: Option<String>,
}
#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum NetworkEvent {
    Headers {
        status: u16,
        headers: HashMap<String, String>,
    },
    Chunk {
        data: String,
    },
    File {
        id: String,
        status: u16,
        headers: HashMap<String, String>,
        path: String,
        #[serde(rename = "blobId")]
        blob_id: Option<String>,
    },
    Done,
    Error {
        message: String,
    },
}

fn cdn(host: &str) -> bool {
    [
        "apiyi.com",
        "volces.com",
        "aliyuncs.com",
        "visionary.beer",
        "aixinai.net",
        "gptgod.online",
        "gptgod.com",
    ]
    .iter()
    .any(|suffix| host == *suffix || host.ends_with(&format!(".{suffix}")))
        || [
            "www.qixinai.net",
            "file.hfsyapi.cn",
            "vidgen.x.ai",
            "veo-video.gptkey.asia",
            "38c0cdaab27ccdf82263188fbcf94809.r2.cloudflarestorage.com",
            "pub-a98e4d27479c4297afc750e61fd14050.r2.dev",
            "pub-ff594ec3a397435b94c6fdc09d2ff442.r2.dev",
        ]
        .contains(&host)
        || numbered_family(host, "-dreamnia.jimeng.com")
        || numbered_family(host, "-octo-download.jianying.com")
        || host
            .strip_prefix("file")
            .and_then(|h| h.strip_suffix(".aitohumanize.com"))
            .map(|n| {
                n.parse::<u8>()
                    .map(|v| (1..=99).contains(&v))
                    .unwrap_or(false)
            })
            .unwrap_or(false)
}
fn numbered_family(host: &str, suffix: &str) -> bool {
    host.strip_prefix('v')
        .and_then(|h| h.strip_suffix(suffix))
        .map(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_digit()))
        .unwrap_or(false)
}
fn trusted(url: &tauri::Url, method: &str) -> Result<bool, String> {
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("原生服务只允许受支持的 HTTPS 地址".into());
    }
    let host = url.host_str().unwrap_or("");
    if ["www.hfsyapi.cn", "api.hfsyapi.cn", "apigo.hfsyapi.cn"].contains(&host) {
        let path = url.path();
        let root = [
            "/api/pricing",
            "/api/status",
            "/api/usage/token/",
            "/api/usage/token/fund",
            "/api/log/token",
            "/dashboard/billing/usage",
            "/dashboard/billing/subscription",
        ]
        .contains(&path)
            && method == "GET";
        let generation = (path.starts_with("/v1/") || path.starts_with("/v1beta/"))
            && ["GET", "POST", "HEAD"].contains(&method);
        let upload = [
            "/pg/creative-center/image-upload",
            "/pg/creative-center/video-upload",
        ]
        .contains(&path)
            && method == "POST";
        if root || generation || upload {
            return Ok(path != "/api/status" && path != "/api/pricing");
        }
    }
    if host == "disylab-hfsy-media.pages.dev"
        && url.path() == "/hfsy/reference-assets"
        && ["GET", "POST", "HEAD"].contains(&method)
    {
        return Ok(method == "POST");
    }
    if cdn(host) && ["GET", "HEAD"].contains(&method) {
        return Ok(host == "www.qixinai.net"
            || host == "aixinai.net"
            || host.ends_with(".aixinai.net"));
    }
    Err("此地址不在私人 HFSY 服务范围内".into())
}
fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("请在主窗口使用模型服务".into())
    }
}
fn headers(
    input: &HashMap<String, String>,
    url: &tauri::Url,
    authenticate: bool,
) -> Result<reqwest::header::HeaderMap, String> {
    let mut result = reqwest::header::HeaderMap::new();
    for (name, value) in input {
        let lower = name.to_ascii_lowercase();
        if [
            "authorization",
            "cookie",
            "host",
            "origin",
            "referer",
            "content-length",
            "connection",
        ]
        .contains(&lower.as_str())
            || lower.starts_with("x-disylab-")
        {
            continue;
        }
        let key =
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|_| "请求头无效")?;
        result.insert(
            key,
            reqwest::header::HeaderValue::from_str(value).map_err(|_| "请求头无效")?,
        );
    }
    result.insert(
        reqwest::header::ACCEPT_ENCODING,
        reqwest::header::HeaderValue::from_static("identity"),
    );
    let host = url.host_str().unwrap_or("");
    if numbered_family(host, "-dreamnia.jimeng.com") {
        result.insert(
            reqwest::header::REFERER,
            reqwest::header::HeaderValue::from_static("https://jimeng.jianying.com/"),
        );
        result.insert(
            reqwest::header::ORIGIN,
            reqwest::header::HeaderValue::from_static("https://jimeng.jianying.com"),
        );
    } else if host == "www.qixinai.net" || host == "aixinai.net" || host.ends_with(".aixinai.net") {
        result.insert(
            reqwest::header::REFERER,
            reqwest::header::HeaderValue::from_static("https://www.hfsyapi.cn/"),
        );
        result.insert(
            reqwest::header::ORIGIN,
            reqwest::header::HeaderValue::from_static("https://www.hfsyapi.cn"),
        );
    }
    result.insert(
        reqwest::header::USER_AGENT,
        reqwest::header::HeaderValue::from_static(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
        ),
    );
    if authenticate {
        let secret = native_credentials::read()?;
        let mut value =
            reqwest::header::HeaderValue::from_str(&format!("Bearer {}", secret.trim()))
                .map_err(|_| "系统凭据格式无效")?;
        value.set_sensitive(true);
        result.insert(reqwest::header::AUTHORIZATION, value);
    }
    Ok(result)
}

async fn execute(
    app: &tauri::AppHandle,
    network: &Network,
    request: NativeRequest,
    channel: &Channel<NetworkEvent>,
    mut cancellation: tokio::sync::watch::Receiver<bool>,
) -> Result<(), String> {
    let mut url = tauri::Url::parse(&request.url).map_err(|_| "请求地址无效")?;
    let method = request.method.to_ascii_uppercase();
    let parsed = reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| "请求方法无效")?;
    let mut response = None;
    for redirects in 0..=5 {
        let authenticate = trusted(&url, &method)?;
        let mut builder = network
            .client
            .request(parsed.clone(), url.clone())
            .headers(headers(&request.headers, &url, authenticate)?);
        if let Some(text) = &request.body_text {
            if text.len() > 128 * 1024 * 1024 {
                return Err("请求内容过大".into());
            }
            builder = builder.body(text.clone());
        }
        if let Some(id) = &request.body_blob {
            let info = app.state::<NativeStore>().info(id)?;
            let file = tokio::fs::File::open(&info.path)
                .await
                .map_err(|_| "无法读取上传素材")?;
            builder = builder.body(reqwest::Body::wrap_stream(
                tokio_util::io::ReaderStream::new(file),
            ));
        }
        if let Some(parts) = &request.form {
            let mut form = reqwest::multipart::Form::new();
            for item in parts {
                if let Some(id) = &item.blob {
                    let info = app.state::<NativeStore>().info(id)?;
                    let file = tokio::fs::File::open(&info.path)
                        .await
                        .map_err(|_| "无法读取上传素材")?;
                    let body = reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::new(file));
                    let part = reqwest::multipart::Part::stream_with_length(body, info.size)
                        .mime_str(&info.mime)
                        .map_err(|_| "上传格式无效")?
                        .file_name(item.file_name.clone().unwrap_or_else(|| "asset".into()));
                    form = form.part(item.name.clone(), part);
                } else {
                    form = form.text(item.name.clone(), item.value.clone().unwrap_or_default());
                }
            }
            builder = builder.multipart(form);
        }
        let current = tokio::select! { result=builder.send()=>result.map_err(|_|"原生网络请求失败，请检查网络或稍后重试")?, _=cancellation.changed()=>return Err("请求已取消".into()) };
        if current.status().is_redirection() {
            if method != "GET" || redirects == 5 {
                return Err("上游返回了不支持的重定向，未重复提交请求".into());
            }
            let location = current
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .ok_or("重定向地址无效")?;
            url = url.join(location).map_err(|_| "重定向地址无效")?;
        } else {
            response = Some(current);
            break;
        }
    }
    let mut response = response.ok_or("上游未返回结果")?;
    let status = response.status().as_u16();
    let output: HashMap<String, String> = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            if [
                "content-type",
                "content-length",
                "x-request-id",
                "cache-control",
                "content-range",
            ]
            .contains(&name.as_str())
            {
                value
                    .to_str()
                    .ok()
                    .map(|v| (name.to_string(), v.to_string()))
            } else {
                None
            }
        })
        .collect();
    let streaming = output
        .get("content-type")
        .map(|v| v.contains("text/event-stream"))
        .unwrap_or(false);
    if streaming {
        channel
            .send(NetworkEvent::Headers {
                status,
                headers: output,
            })
            .map_err(|_| "窗口已关闭")?;
        loop {
            let chunk = tokio::select! {value=response.chunk()=>value.map_err(|_|"流式结果读取中断")?,_=cancellation.changed()=>return Err("请求已取消".into())};
            match chunk {
                Some(bytes) => channel
                    .send(NetworkEvent::Chunk {
                        data: base64::engine::general_purpose::STANDARD.encode(bytes),
                    })
                    .map_err(|_| "窗口已关闭")?,
                None => break,
            }
        }
        channel.send(NetworkEvent::Done).map_err(|_| "窗口已关闭")?;
    } else {
        let path = app
            .state::<NativeStore>()
            .root
            .join("http")
            .join(&request.id);
        let mut file = tokio::fs::File::create(&path)
            .await
            .map_err(|_| "无法写入本机下载目录")?;
        loop {
            let chunk = tokio::select! {value=response.chunk()=>value.map_err(|_|"下载中断，可继续取回原任务")?,_=cancellation.changed()=>{let _=tokio::fs::remove_file(&path).await;return Err("请求已取消".into())}};
            match chunk {
                Some(bytes) => file
                    .write_all(&bytes)
                    .await
                    .map_err(|_| "本机下载写入失败")?,
                None => break,
            }
        }
        file.flush().await.map_err(|_| "本机下载保存失败")?;
        drop(file);
        let mime = output
            .get("content-type")
            .map(|s| s.split(';').next().unwrap_or(s).trim())
            .unwrap_or("application/octet-stream");
        let media = status == 200
            && (mime.starts_with("image/")
                || mime.starts_with("video/")
                || mime.starts_with("audio/")
                || mime == "application/octet-stream");
        let (body_path, blob_id) = if media {
            let info = app.state::<NativeStore>().import_file(&path, mime)?;
            let _ = tokio::fs::remove_file(&path).await;
            (info.path, Some(info.id))
        } else {
            (path.to_string_lossy().into_owned(), None)
        };
        channel
            .send(NetworkEvent::File {
                id: request.id,
                status,
                headers: output,
                path: body_path,
                blob_id,
            })
            .map_err(|_| "窗口已关闭")?;
    }
    Ok(())
}

#[tauri::command]
pub async fn native_http_request(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, Network>,
    request: NativeRequest,
    channel: Channel<NetworkEvent>,
) -> Result<(), String> {
    main_only(&window)?;
    uuid::Uuid::parse_str(&request.id).map_err(|_| "请求编号无效")?;
    let (send, receive) = tokio::sync::watch::channel(false);
    let id = request.id.clone();
    state
        .cancel
        .lock()
        .map_err(|_| "网络队列不可用")?
        .insert(id.clone(), send);
    let result = execute(&app, &state, request, &channel, receive).await;
    if let Ok(mut pending) = state.cancel.lock() {
        pending.remove(&id);
    }
    if let Err(message) = &result {
        let _ = channel.send(NetworkEvent::Error {
            message: message.clone(),
        });
    }
    result
}
#[tauri::command]
pub fn native_http_cancel(
    window: WebviewWindow,
    state: State<'_, Network>,
    id: String,
) -> Result<(), String> {
    main_only(&window)?;
    if let Some(send) = state.cancel.lock().map_err(|_| "网络队列不可用")?.get(&id) {
        let _ = send.send(true);
    }
    Ok(())
}
#[tauri::command]
pub fn native_http_release(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    id: String,
) -> Result<(), String> {
    main_only(&window)?;
    uuid::Uuid::parse_str(&id).map_err(|_| "请求编号无效")?;
    let _ = std::fs::remove_file(state.root.join("http").join(id));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn secret_hosts_and_roots_are_scoped() {
        assert_eq!(
            trusted(
                &tauri::Url::parse("https://www.hfsyapi.cn/api/usage/token/fund").unwrap(),
                "GET"
            )
            .unwrap(),
            true
        );
        assert!(trusted(
            &tauri::Url::parse("https://www.hfsyapi.cn/api/user/self").unwrap(),
            "GET"
        )
        .is_err());
        assert!(trusted(
            &tauri::Url::parse("https://www.hfsyapi.cn.attacker.test/v1/models").unwrap(),
            "GET"
        )
        .is_err());
        assert_eq!(
            trusted(
                &tauri::Url::parse("https://v3-dreamnia.jimeng.com/video.mp4").unwrap(),
                "GET"
            )
            .unwrap(),
            false
        );
        assert!(trusted(
            &tauri::Url::parse("http://127.0.0.1/private").unwrap(),
            "GET"
        )
        .is_err());
    }
}
