#[cfg(desktop)]
mod desktop;

#[cfg(mobile)]
fn allowed_mobile_url(url: &tauri::Url) -> bool {
    use std::net::IpAddr;

    // 手机只显示连接页、用户自己的局域网主机和 HTTPS 站点。
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    match url.scheme() {
        "tauri" => host == "localhost",
        "https" => !host.is_empty(),
        "http" => {
            if matches!(host, "tauri.localhost" | "localhost") {
                return true;
            }
            match host.trim_matches(&['[', ']'][..]).parse::<IpAddr>() {
                Ok(IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
                Ok(IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
                Err(_) => host.ends_with(".local"),
            }
        }
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            #[cfg(desktop)]
            desktop::open(app)?;
            #[cfg(mobile)]
            tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html#mobile".into()),
            )
            .title("Waiter")
            .on_navigation(allowed_mobile_url)
            .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("启动 Waiter 失败");

    app.run(|_app, _event| {
        #[cfg(desktop)]
        if matches!(_event, tauri::RunEvent::Exit) {
            use tauri::Manager;
            if let Some(server) = _app.try_state::<desktop::Server>() {
                server.stop();
            }
        }
    });
}
