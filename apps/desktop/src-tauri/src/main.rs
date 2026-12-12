fn discover_server_blocking() -> Result<String, String> {
    use std::net::UdpSocket;
    use std::time::Duration;

    let socket = UdpSocket::bind("0.0.0.0:53530").map_err(|e| e.to_string())?;
    socket
        .set_read_timeout(Some(Duration::from_millis(2200)))
        .map_err(|e| e.to_string())?;

    let mut buf = [0u8; 512];
    let (amt, src) = socket.recv_from(&mut buf).map_err(|e| e.to_string())?;
    let text = std::str::from_utf8(&buf[..amt]).map_err(|e| e.to_string())?;

    let parts: Vec<&str> = text.split_whitespace().collect();
    if parts.len() == 3 && parts[0] == "pricelens" && parts[1] == "1" {
        let port: u16 = parts[2].parse().map_err(|e: std::num::ParseIntError| e.to_string())?;
        let ip = src.ip();
        Ok(format!("http://{}:{}", ip, port))
    } else {
        Err("invalid beacon".to_string())
    }
}

#[tauri::command]
async fn discover_server() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(discover_server_blocking)
        .await
        .map_err(|err| err.to_string())
        .and_then(|result| result)
}

/// FR-UI-008: open a listing in the system browser. The webview does not open new windows itself,
/// so links from the results table come here. Only plain http(s) URLs are accepted.
fn is_listing_url(url: &str) -> bool {
    (url.starts_with("https://") || url.starts_with("http://"))
        && url.len() <= 4096
        && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !is_listing_url(&url) {
        return Err("invalid_url".to_string());
    }
    #[cfg(target_os = "windows")]
    let mut command = {
        // rundll32 hands the URL to the default browser without going through cmd.exe parsing.
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]);
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    command.spawn().map(|_| ()).map_err(|err| err.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![discover_server, open_external])
        .run(tauri::generate_context!())
        .expect("error while running PriceLens");
}
