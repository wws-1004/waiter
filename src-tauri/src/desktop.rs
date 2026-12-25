use std::{
    io::{self, BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{App, Manager, Url, WebviewUrl, WebviewWindowBuilder};

pub struct Server(Mutex<Option<Child>>);

impl Server {
    fn launch(app: &App) -> io::Result<(Self, Url)> {
        let resources = app.path().resource_dir().map_err(io::Error::other)?;
        let (node, host, web) = paths(resources);
        if !host.join("server.js").is_file() || !web.join("index.html").is_file() {
            return Err(io::Error::other("无法加载 Waiter 运行文件"));
        }

        let mut cmd = Command::new(node);
        cmd.current_dir(&host)
            .arg("server.js")
            .env("HOST", "127.0.0.1")
            .env("PORT", "0")
            .env("WAITER_WEB_ROOT", web)
            .env("NODE_ENV", "production")
            .env("WAITER_PARENT_PID", std::process::id().to_string())
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .stdin(Stdio::null())
            .stdout(Stdio::piped());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd.spawn()?;
        let stdout = child.stdout.take().expect("stdout pipe");
        let server = Self(Mutex::new(Some(child)));
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            // 握手结束后继续读取，避免后端写满管道被阻塞。
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Some(url) = line.strip_prefix("WAITER_URL=").and_then(loopback) {
                    let _ = tx.send(url);
                }
            }
        });
        let url = rx
            .recv_timeout(Duration::from_secs(30))
            .map_err(io::Error::other)?;
        Ok((server, url))
    }

    pub fn stop(&self) {
        let Some(mut child) = self.0.lock().expect("server mutex").take() else {
            return;
        };
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        #[cfg(unix)]
        {
            // 进程组只包含自己启动的服务和其子进程。
            let pid = child.id() as libc::pid_t;
            unsafe { libc::kill(-pid, libc::SIGTERM); }
            let deadline = Instant::now() + Duration::from_secs(4);
            while Instant::now() < deadline {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    return;
                }
                thread::sleep(Duration::from_millis(50));
            }
            unsafe { libc::kill(-pid, libc::SIGKILL); }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

fn loopback(s: &str) -> Option<Url> {
    let url = Url::parse(s).ok()?;
    (url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_some_and(|p| p != 0))
        .then_some(url)
}

fn paths(resources: PathBuf) -> (PathBuf, PathBuf, PathBuf) {
    #[cfg(debug_assertions)]
    {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        if !resources.join("host/server.js").is_file() {
            return ("node".into(), root.join("dist/runtime"), root.join("apps/web/dist"));
        }
    }
    let host = resources.join("host");
    let node = host.join(if cfg!(windows) { "node.exe" } else { "node" });
    (node, host, resources.join("web"))
}

pub fn open(app: &App) -> tauri::Result<()> {
    let (initial_url, origin) = match Server::launch(app) {
        Ok((server, url)) => {
            app.manage(server);
            let origin = url.origin();
            println!("Waiter local service: {url}");
            (WebviewUrl::External(url), Some(origin))
        }
        Err(error) => {
            eprintln!("Waiter: {error}");
            (WebviewUrl::App("index.html".into()), None)
        }
    };

    WebviewWindowBuilder::new(app, "main", initial_url)
        .title("Waiter")
        .inner_size(1260.0, 820.0)
        .min_inner_size(800.0, 560.0)
        .center()
        .on_navigation(move |url| match &origin {
            Some(origin) => &url.origin() == origin,
            None => matches!(url.host_str(), Some("localhost" | "tauri.localhost")),
        })
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn accepts_only_local_host_process_urls() {
        assert!(super::loopback("http://127.0.0.1:40001").is_some());
        for url in [
            "http://example.org:5000",
            "http://127.0.0.1:3000@evil.test",
            "http://127.0.0.1",
            "http://127.0.0.1:0",
            "file:///etc/passwd",
        ] {
            assert!(super::loopback(url).is_none());
        }
    }
}
