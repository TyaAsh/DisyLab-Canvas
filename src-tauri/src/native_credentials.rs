use std::path::Path;

const TARGET: &str = "DisyLab/HFSY/Personal";

#[cfg(windows)]
pub fn read() -> Result<String, String> {
    use windows::{
        core::PCWSTR,
        Win32::Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC},
    };
    let target: Vec<u16> = TARGET.encode_utf16().chain(Some(0)).collect();
    let mut entry: *mut CREDENTIALW = std::ptr::null_mut();
    unsafe {
        CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, None, &mut entry)
            .map_err(|_| "私人 HFSY 凭据尚未安装，请使用私人直装包".to_string())?;
        let bytes = std::slice::from_raw_parts(
            (*entry).CredentialBlob,
            (*entry).CredentialBlobSize as usize,
        );
        let result = String::from_utf8(bytes.to_vec()).map_err(|_| "系统凭据格式无效".to_string());
        CredFree(entry.cast());
        result
    }
}

#[cfg(windows)]
pub fn provision(path: &Path) -> Result<(), String> {
    use windows::{
        core::PWSTR,
        Win32::{
            Foundation::LocalFree,
            Security::{
                Credentials::{
                    CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
                },
                Cryptography::{CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
            },
        },
    };
    let sealed = std::fs::read(path).map_err(|_| "无法读取私人安装凭据".to_string())?;
    if sealed.len() > 16_384 {
        return Err("私人凭据文件无效".into());
    }
    let entropy = b"DisyLab:HFSY:bootstrap:v1";
    let input = CRYPT_INTEGER_BLOB {
        cbData: sealed.len() as u32,
        pbData: sealed.as_ptr() as *mut u8,
    };
    let salt = CRYPT_INTEGER_BLOB {
        cbData: entropy.len() as u32,
        pbData: entropy.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(
            &input,
            None,
            Some(&salt),
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|_| "此私人安装凭据只适用于制作安装包时的 Windows 用户".to_string())?;
        let bytes = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let valid = std::str::from_utf8(bytes)
            .map(|v| v.starts_with("sk-") && v.len() >= 16)
            .unwrap_or(false);
        if !valid {
            bytes.fill(0);
            let _ = LocalFree(Some(windows::Win32::Foundation::HLOCAL(
                output.pbData.cast(),
            )));
            return Err("私人凭据格式无效".into());
        }
        let mut target: Vec<u16> = TARGET.encode_utf16().chain(Some(0)).collect();
        let mut user: Vec<u16> = "personal".encode_utf16().chain(Some(0)).collect();
        let entry = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(target.as_mut_ptr()),
            CredentialBlobSize: bytes.len() as u32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            UserName: PWSTR(user.as_mut_ptr()),
            ..Default::default()
        };
        let result = CredWriteW(&entry, 0).map_err(|_| "无法写入 Windows 凭据管理器".to_string());
        bytes.fill(0);
        let _ = LocalFree(Some(windows::Win32::Foundation::HLOCAL(
            output.pbData.cast(),
        )));
        result
    }
}

#[cfg(target_os = "macos")]
pub fn read() -> Result<String, String> {
    let result = std::process::Command::new("/usr/bin/security")
        .args([
            "find-generic-password",
            "-s",
            TARGET,
            "-a",
            "personal",
            "-w",
        ])
        .output()
        .map_err(|_| "无法读取系统钥匙串".to_string())?;
    if !result.status.success() {
        return Err("私人 HFSY 凭据尚未安装到钥匙串".into());
    }
    String::from_utf8(result.stdout)
        .map(|v| v.trim_end().to_string())
        .map_err(|_| "系统凭据格式无效".into())
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn read() -> Result<String, String> {
    Err("当前平台尚未配置私人凭据存储".into())
}

#[cfg(not(windows))]
pub fn provision(_path: &Path) -> Result<(), String> {
    Err("请使用此平台的系统凭据安装流程".into())
}
