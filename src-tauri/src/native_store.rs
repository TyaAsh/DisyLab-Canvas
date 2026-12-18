use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    ipc::{InvokeBody, Request},
    Manager, State, WebviewWindow,
};

pub const BUCKETS: &[&str] = &[
    "projects",
    "assets",
    "workspace-projects",
    "canvases",
    "workspace-data",
    "agent-sessions",
    "history-media",
    "import-backups",
    "__meta",
];
static IMAGE_JOBS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
pub struct NativeStore {
    pub root: PathBuf,
    pub db: Mutex<Connection>,
    writes: Mutex<HashMap<String, PendingBlob>>,
}
struct PendingBlob {
    file: File,
    path: PathBuf,
    mime: String,
    size: u64,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BlobInfo {
    pub id: String,
    pub path: String,
    pub mime: String,
    pub size: u64,
}
#[derive(Deserialize)]
pub struct Operation {
    pub store: String,
    pub op: String,
    pub key: Option<String>,
    pub value: Option<Value>,
}

fn err(value: impl std::fmt::Display) -> String {
    value.to_string()
}
fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("请在主窗口访问本机工作区".into())
    }
}
fn bucket(name: &str) -> Result<(), String> {
    if BUCKETS.contains(&name) {
        Ok(())
    } else {
        Err("本机数据分类无效".into())
    }
}
fn blob_references(value: &Value, ids: &mut std::collections::HashSet<String>) {
    match value {
        Value::Object(row) => {
            if let Some(id) = row.get("__disylab_blob__").and_then(Value::as_str) {
                ids.insert(id.to_owned());
            }
            for v in row.values() {
                blob_references(v, ids)
            }
        }
        Value::Array(rows) => {
            for v in rows {
                blob_references(v, ids)
            }
        }
        _ => {}
    }
}
fn blob_id(id: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(id)
        .map(|_| ())
        .map_err(|_| "素材编号无效".into())
}

impl NativeStore {
    pub fn open(root: PathBuf) -> Result<Self, String> {
        for child in ["media", "thumbnails", "pending", "http", "exports"] {
            fs::create_dir_all(root.join(child)).map_err(err)?;
        }
        let db = Connection::open(root.join("workspace.sqlite3")).map_err(err)?;
        db.busy_timeout(std::time::Duration::from_secs(10))
            .map_err(err)?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS records(bucket TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(bucket,id)); CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch()));").map_err(err)?;
        // Only stale temporary files are removed; durable media stays referenced by SQLite.
        for child in ["pending", "http"] {
            for entry in fs::read_dir(root.join(child)).map_err(err)?.flatten() {
                if entry
                    .file_type()
                    .map(|kind| kind.is_file())
                    .unwrap_or(false)
                    && entry
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.elapsed().ok())
                        .map(|age| age.as_secs() > 86_400)
                        .unwrap_or(false)
                {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        Ok(Self {
            root,
            db: Mutex::new(db),
            writes: Mutex::new(HashMap::new()),
        })
    }
    pub fn get(&self, store: &str, key: &str) -> Result<Option<Value>, String> {
        bucket(store)?;
        let db = self.db.lock().map_err(err)?;
        let mut stmt = db
            .prepare("SELECT value FROM records WHERE bucket=?1 AND id=?2")
            .map_err(err)?;
        let mut rows = stmt.query(params![store, key]).map_err(err)?;
        rows.next()
            .map_err(err)?
            .map(|row| {
                row.get::<_, String>(0)
                    .map_err(err)
                    .and_then(|json| serde_json::from_str(&json).map_err(err))
            })
            .transpose()
    }
    pub fn list(&self, store: &str) -> Result<Vec<Value>, String> {
        bucket(store)?;
        let db = self.db.lock().map_err(err)?;
        let mut stmt = db
            .prepare("SELECT value FROM records WHERE bucket=?1 ORDER BY id")
            .map_err(err)?;
        let rows = stmt
            .query_map([store], |row| row.get::<_, String>(0))
            .map_err(err)?;
        rows.map(|row| {
            row.map_err(err)
                .and_then(|json| serde_json::from_str(&json).map_err(err))
        })
        .collect()
    }
    pub fn batch(&self, operations: Vec<Operation>) -> Result<(), String> {
        if operations.len() > 100_000 {
            return Err("本次数据写入过多，请分批导入".into());
        }
        let mut db = self.db.lock().map_err(err)?;
        let tx = db.transaction().map_err(err)?;
        let mut candidates = std::collections::HashSet::new();
        for operation in operations {
            bucket(&operation.store)?;
            if operation.store == "history-media"
                && ["delete", "clear"].contains(&operation.op.as_str())
            {
                let mut stmt=tx.prepare("SELECT value FROM records WHERE bucket='history-media' AND (?1 IS NULL OR id=?1)").map_err(err)?;
                for row in stmt
                    .query_map([operation.key.as_deref()], |row| row.get::<_, String>(0))
                    .map_err(err)?
                {
                    if let Ok(value) = serde_json::from_str::<Value>(&row.map_err(err)?) {
                        blob_references(&value, &mut candidates);
                    }
                }
            }
            match operation.op.as_str() {
                "put" => {
                    let key = operation.key.ok_or("缺少记录编号")?;
                    let value = serde_json::to_string(&operation.value.ok_or("缺少记录内容")?)
                        .map_err(err)?;
                    tx.execute("INSERT INTO records(bucket,id,value) VALUES(?1,?2,?3) ON CONFLICT(bucket,id) DO UPDATE SET value=excluded.value",params![operation.store,key,value]).map_err(err)?;
                }
                "delete" => {
                    tx.execute(
                        "DELETE FROM records WHERE bucket=?1 AND id=?2",
                        params![operation.store, operation.key.ok_or("缺少记录编号")?],
                    )
                    .map_err(err)?;
                }
                "clear" => {
                    tx.execute("DELETE FROM records WHERE bucket=?1", [operation.store])
                        .map_err(err)?;
                }
                _ => return Err("无效的数据操作".into()),
            }
        }
        tx.commit().map_err(err)?;
        if !candidates.is_empty() {
            let mut referenced = std::collections::HashSet::new();
            let mut stmt = db.prepare("SELECT value FROM records").map_err(err)?;
            for row in stmt
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(err)?
            {
                let Ok(value) = serde_json::from_str::<Value>(&row.map_err(err)?) else {
                    return Ok(());
                };
                blob_references(&value, &mut referenced);
            }
            drop(stmt);
            for id in candidates.difference(&referenced) {
                if blob_id(id).is_err() {
                    continue;
                }
                let file = self.root.join("media").join(id);
                if fs::remove_file(&file).is_ok() || !file.exists() {
                    db.execute("DELETE FROM blobs WHERE id=?1", [id])
                        .map_err(err)?;
                    for suffix in ["-512.jpg", "-video.jpg"] {
                        let _ = fs::remove_file(
                            self.root.join("thumbnails").join(format!("{id}{suffix}")),
                        );
                    }
                }
            }
        }
        Ok(())
    }
    pub fn info(&self, id: &str) -> Result<BlobInfo, String> {
        blob_id(id)?;
        let db = self.db.lock().map_err(err)?;
        let (mime, size) = db
            .query_row("SELECT mime,size FROM blobs WHERE id=?1", [id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, u64>(1)?))
            })
            .map_err(|_| "本机素材不存在".to_string())?;
        Ok(BlobInfo {
            id: id.to_string(),
            path: self
                .root
                .join("media")
                .join(id)
                .to_string_lossy()
                .into_owned(),
            mime,
            size,
        })
    }
    pub fn history_info(&self, media_id: &str) -> Result<BlobInfo, String> {
        let value = self
            .get("history-media", media_id)?
            .ok_or("素材记录不存在")?;
        let id = value
            .get("blob")
            .and_then(|v| v.get("__disylab_blob__"))
            .and_then(Value::as_str)
            .ok_or("本机素材记录无效")?;
        self.info(id)
    }
    pub fn import_file(&self, source: &Path, mime: &str) -> Result<BlobInfo, String> {
        let id = uuid::Uuid::new_v4().to_string();
        let target = self.root.join("media").join(&id);
        fs::copy(source, &target).map_err(err)?;
        let size = fs::metadata(&target).map_err(err)?.len();
        self.db
            .lock()
            .map_err(err)?
            .execute(
                "INSERT INTO blobs(id,mime,size) VALUES(?1,?2,?3)",
                params![id, mime, size],
            )
            .map_err(err)?;
        self.info(&id)
    }
}

#[tauri::command]
pub async fn native_db_get(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    store: String,
    key: String,
) -> Result<Option<Value>, String> {
    main_only(&window)?;
    state.get(&store, &key)
}
#[tauri::command]
pub async fn native_db_list(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    store: String,
) -> Result<Vec<Value>, String> {
    main_only(&window)?;
    state.list(&store)
}
#[tauri::command]
pub async fn native_db_batch(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    operations: Vec<Operation>,
) -> Result<(), String> {
    main_only(&window)?;
    state.batch(operations)
}
#[tauri::command]
pub async fn native_storage_info(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
) -> Result<Value, String> {
    main_only(&window)?;
    let root = state.root.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let mut usage=0u64;
        for folder in [root.clone(),root.join("media"),root.join("thumbnails"),root.join("http"),root.join("pending"),root.join("exports")] {
            for entry in fs::read_dir(folder).map_err(err)?.flatten(){if entry.file_type().map(|kind|kind.is_file()).unwrap_or(false){usage+=entry.metadata().map_err(err)?.len();}}
        }
        Ok(serde_json::json!({"path":root,"usage":usage,"database":"SQLite","media":"native-files"}))
    }).await.map_err(err)?
}

#[tauri::command]
pub fn native_blob_start(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    mime: String,
) -> Result<String, String> {
    main_only(&window)?;
    if mime.len() > 150 || mime.contains(['\r', '\n']) {
        return Err("素材类型无效".into());
    }
    let id = uuid::Uuid::new_v4().to_string();
    let path = state.root.join("pending").join(&id);
    let file = File::create(&path).map_err(err)?;
    state.writes.lock().map_err(err)?.insert(
        id.clone(),
        PendingBlob {
            file,
            path,
            mime,
            size: 0,
        },
    );
    Ok(id)
}
#[tauri::command]
pub fn native_blob_chunk(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    request: Request<'_>,
) -> Result<(), String> {
    main_only(&window)?;
    let id = request
        .headers()
        .get("x-disy-blob")
        .and_then(|v| v.to_str().ok())
        .ok_or("缺少素材写入编号")?;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes,
        _ => return Err("素材分块格式无效".into()),
    };
    if bytes.len() > 4 * 1024 * 1024 {
        return Err("素材分块超过4MB".into());
    }
    let mut writes = state.writes.lock().map_err(err)?;
    let pending = writes.get_mut(id).ok_or("素材写入已结束")?;
    if pending.size + bytes.len() as u64 > 16 * 1024 * 1024 * 1024 {
        return Err("单个素材超过16GB".into());
    }
    pending.file.write_all(bytes).map_err(err)?;
    pending.size += bytes.len() as u64;
    Ok(())
}
#[tauri::command]
pub fn native_blob_finish(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    id: String,
    commit: bool,
) -> Result<Option<BlobInfo>, String> {
    main_only(&window)?;
    let mut pending = state
        .writes
        .lock()
        .map_err(err)?
        .remove(&id)
        .ok_or("素材写入已结束")?;
    pending.file.flush().map_err(err)?;
    drop(pending.file);
    if !commit {
        fs::remove_file(pending.path).map_err(err)?;
        return Ok(None);
    }
    fs::rename(&pending.path, state.root.join("media").join(&id)).map_err(err)?;
    state
        .db
        .lock()
        .map_err(err)?
        .execute(
            "INSERT INTO blobs(id,mime,size) VALUES(?1,?2,?3)",
            params![id, pending.mime, pending.size],
        )
        .map_err(err)?;
    state.info(&id).map(Some)
}
#[tauri::command]
pub fn native_blob_info(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    id: String,
) -> Result<BlobInfo, String> {
    main_only(&window)?;
    state.info(&id)
}
#[tauri::command]
pub fn native_history_paths(
    window: WebviewWindow,
    state: State<'_, NativeStore>,
    ids: Vec<String>,
) -> Result<HashMap<String, String>, String> {
    main_only(&window)?;
    if ids.len() > 20_000 {
        return Err("素材数量过多".into());
    }
    Ok(ids
        .into_iter()
        .filter_map(|id| state.history_info(&id).ok().map(|info| (id, info.path)))
        .collect())
}
#[tauri::command]
pub async fn native_history_thumbnail(
    window: WebviewWindow,
    app: tauri::AppHandle,
    media_id: String,
) -> Result<String, String> {
    main_only(&window)?;
    let _permit = IMAGE_JOBS.acquire().await.map_err(|_| "缩略图队列已关闭")?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<NativeStore>();
        let info = state.history_info(&media_id)?;
        let target = state
            .root
            .join("thumbnails")
            .join(format!("{}-512.jpg", info.id));
        if target.exists() {
            return Ok(target.to_string_lossy().into_owned());
        }
        let decoded = image::ImageReader::open(&info.path)
            .map_err(err)?
            .with_guessed_format()
            .map_err(err)?
            .decode();
        match decoded {
            Ok(image) => {
                image
                    .thumbnail(512, 512)
                    .to_rgb8()
                    .save_with_format(&target, image::ImageFormat::Jpeg)
                    .map_err(err)?;
                Ok(target.to_string_lossy().into_owned())
            }
            Err(_) => Ok(info.path),
        }
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn media_cleanup_keeps_shared_files_until_last_record_is_deleted() {
        let root = std::env::temp_dir().join(format!("disylab-test-{}", uuid::Uuid::new_v4()));
        let store = NativeStore::open(root.clone()).unwrap();
        let source = root.join("sample.png");
        fs::write(&source, b"sample").unwrap();
        let blob = store.import_file(&source, "image/png").unwrap();
        let put = |id: &str| Operation {
            store: "history-media".into(),
            op: "put".into(),
            key: Some(id.into()),
            value: Some(serde_json::json!({"id":id,"blob":{"__disylab_blob__":blob.id}})),
        };
        store.batch(vec![put("one"), put("two")]).unwrap();
        let delete = |id: &str| Operation {
            store: "history-media".into(),
            op: "delete".into(),
            key: Some(id.into()),
            value: None,
        };
        store.batch(vec![delete("one")]).unwrap();
        assert!(Path::new(&blob.path).exists());
        store.batch(vec![delete("two")]).unwrap();
        assert!(!Path::new(&blob.path).exists());
        assert!(store.info(&blob.id).is_err());
        drop(store);
        let _ = fs::remove_dir_all(root);
    }
    #[test]
    fn batch_is_atomic_and_buckets_are_scoped() {
        let root = std::env::temp_dir().join(format!("disylab-test-{}", uuid::Uuid::new_v4()));
        let store = NativeStore::open(root.clone()).unwrap();
        let put = Operation {
            store: "canvases".into(),
            op: "put".into(),
            key: Some("one".into()),
            value: Some(serde_json::json!({"id":"one","nodes":[]})),
        };
        let bad = Operation {
            store: "private-credentials".into(),
            op: "clear".into(),
            key: None,
            value: None,
        };
        assert!(store.batch(vec![put, bad]).is_err());
        assert!(store.get("canvases", "one").unwrap().is_none());
        assert!(store.info("../secret").is_err());
        drop(store);
        let _ = fs::remove_dir_all(root);
    }
}
