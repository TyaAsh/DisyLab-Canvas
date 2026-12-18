use crate::native_store::NativeStore;
use std::{path::PathBuf, process::Command};
use tauri::{Manager, WebviewWindow};
static VIDEO_JOBS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
fn tool(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let filename = if cfg!(windows) {
        format!("bin/{name}.exe")
    } else {
        format!("bin/{name}")
    };
    app.path()
        .resolve(filename, tauri::path::BaseDirectory::Resource)
        .map_err(|_| "原生视频工具未安装".into())
}
fn command(path: PathBuf) -> Command {
    let mut process = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        process.creation_flags(0x08000000);
    }
    process
}
#[tauri::command]
pub async fn native_video_poster(
    window: WebviewWindow,
    app: tauri::AppHandle,
    media_id: String,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("请在主窗口读取视频".into());
    }
    let _permit = VIDEO_JOBS
        .acquire()
        .await
        .map_err(|_| "视频处理队列已关闭")?;
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<NativeStore>();
        let info = store.history_info(&media_id)?;
        if !info.mime.starts_with("video/") {
            return Err("此素材不是视频".into());
        }
        let target = store
            .root
            .join("thumbnails")
            .join(format!("{}-video.jpg", info.id));
        if target.exists() {
            return Ok(target.to_string_lossy().into_owned());
        }
        let temporary = store
            .root
            .join("pending")
            .join(format!("{}.jpg", uuid::Uuid::new_v4()));
        let output = command(tool(&app, "ffmpeg")?)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-threads",
                "2",
                "-ss",
                "0.1",
                "-i",
            ])
            .arg(&info.path)
            .args([
                "-frames:v",
                "1",
                "-vf",
                "scale=512:512:force_original_aspect_ratio=decrease",
                "-q:v",
                "4",
                "-y",
            ])
            .arg(&temporary)
            .output()
            .map_err(|_| "无法启动原生视频抽帧")?;
        if !output.status.success() {
            let _ = std::fs::remove_file(&temporary);
            return Err("无法解码视频，请检查原片格式".into());
        }
        std::fs::rename(&temporary, &target).map_err(|_| "无法保存视频预览")?;
        Ok(target.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "视频处理任务中断")?
}
#[tauri::command]
pub async fn native_video_info(
    window: WebviewWindow,
    app: tauri::AppHandle,
    media_id: String,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("请在主窗口读取视频".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let info = app.state::<NativeStore>().history_info(&media_id)?;
        let output = command(tool(&app, "ffprobe")?)
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration,size:stream=codec_type,width,height,avg_frame_rate",
                "-of",
                "json",
            ])
            .arg(&info.path)
            .output()
            .map_err(|_| "无法读取视频信息")?;
        if !output.status.success() {
            return Err("视频格式无法识别".into());
        }
        serde_json::from_slice(&output.stdout).map_err(|_| "视频信息无效".into())
    })
    .await
    .map_err(|_| "视频检查中断")?
}
