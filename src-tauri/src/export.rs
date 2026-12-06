use std::io::Write;
use std::path::{Component, Path};

pub fn validate_filename(filename: &str) -> Result<&str, String> {
    let path = Path::new(filename);
    if path.components().count() != 1
        || !matches!(path.components().next(), Some(Component::Normal(_)))
        || filename.contains('\\')
    {
        return Err("导出文件名不能包含路径".into());
    }
    allowed_extension(path)
}

fn allowed_extension(path: &Path) -> Result<&str, String> {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some(extension @ ("md" | "csv" | "json" | "txt")) => Ok(extension),
        _ => Err("仅允许导出 Markdown、CSV、JSON 或 TXT 文件".into()),
    }
}

pub fn write_selected_file(path: &Path, text: &str, protected_dir: &Path) -> Result<(), String> {
    allowed_extension(path)?;
    if !path.is_absolute() {
        return Err("导出目标必须为绝对路径".into());
    }
    let parent = path
        .parent()
        .ok_or("无效的导出目录")?
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let protected_dir = protected_dir
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if parent.starts_with(protected_dir) {
        return Err("请将导出文件保存在应用数据目录以外".into());
    }
    if let Ok(metadata) = path.symlink_metadata() {
        if !metadata.is_file() {
            return Err("不能覆盖符号链接或目录".into());
        }
    }
    atomic_write(path, text)
}

pub fn atomic_write(path: &Path, text: &str) -> Result<(), String> {
    let parent = path.parent().ok_or("无效的文件目录")?;
    let mut temporary =
        tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    temporary
        .write_all(text.as_bytes())
        .map_err(|error| error.to_string())?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    temporary.persist(path).map_err(|error| error.to_string())?;
    std::fs::File::open(parent)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_rejects_paths_links_and_internal_files() {
        let directory = tempfile::tempdir().unwrap();
        let protected = directory.path().join("app-data");
        std::fs::create_dir(&protected).unwrap();
        for filename in [
            "/tmp/data.json",
            "../data.json",
            "folder/data.json",
            "data.sqlite",
            "..",
        ] {
            assert!(validate_filename(filename).is_err());
        }
        assert!(write_selected_file(&protected.join("backup.json"), "{}", &protected).is_err());
        let target = directory.path().join("backup.json");
        write_selected_file(&target, "旧内容", &protected).unwrap();
        write_selected_file(&target, "中文备份", &protected).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "中文备份");
        #[cfg(unix)]
        {
            let link = directory.path().join("link.json");
            std::os::unix::fs::symlink(&target, &link).unwrap();
            assert!(write_selected_file(&link, "覆盖", &protected).is_err());
            assert_eq!(std::fs::read_to_string(&target).unwrap(), "中文备份");
        }
    }
}

pub fn external_url(value: &str) -> Result<String, String> {
    let url = tauri::Url::parse(value).map_err(|_| "链接地址无效")?;
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return Err("仅支持网页和邮件链接".into());
    }
    Ok(url.to_string())
}

#[cfg(test)]
mod external_tests {
    use super::external_url;

    #[test]
    fn system_links_accept_web_and_mail_but_reject_files_and_commands() {
        assert_eq!(
            external_url("https://example.com").unwrap(),
            "https://example.com/"
        );
        assert!(external_url("mailto:research@example.com").is_ok());
        for url in [
            "file:///tmp/research",
            "javascript:alert(1)",
            "--args",
            "data:text/html,test",
        ] {
            assert!(external_url(url).is_err());
        }
    }
}
