// ABOUTME: Pure launcher logic for the reRun desktop shell: port choice, sidecar env, readiness polling
// ABOUTME: Free of Tauri types so it can be unit tested with `cargo test`

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// Use RERUN_PORT when given, otherwise ask the OS for a free loopback port.
pub fn choose_port(requested: Option<&str>) -> Result<u16, String> {
    match requested {
        Some(raw) => raw
            .trim()
            .parse::<u16>()
            .ok()
            .filter(|port| *port != 0)
            .ok_or_else(|| format!("RERUN_PORT must be a port number from 1 to 65535, got {raw:?}")),
        None => {
            let listener = TcpListener::bind("127.0.0.1:0")
                .map_err(|e| format!("could not find a free port: {e}"))?;
            listener
                .local_addr()
                .map(|addr| addr.port())
                .map_err(|e| format!("could not find a free port: {e}"))
        }
    }
}

/// Use RERUN_DATA_DIR when given (tests, power users), otherwise the OS app-data dir.
pub fn data_dir(override_dir: Option<String>, default_dir: PathBuf) -> PathBuf {
    match override_dir {
        Some(dir) if !dir.is_empty() => PathBuf::from(dir),
        _ => default_dir,
    }
}

/// Environment for the Node sidecar running the reRun server.
pub fn sidecar_env(port: u16, db_path: &Path) -> Vec<(String, String)> {
    vec![
        ("PORT".into(), port.to_string()),
        ("DB_PATH".into(), db_path.to_string_lossy().into_owned()),
        ("NODE_ENV".into(), "production".into()),
        ("RERUN_DESKTOP".into(), "1".into()),
    ]
}

/// Extract the status code from an HTTP response's first line.
pub fn parse_status_code(response: &str) -> Option<u16> {
    let mut parts = response.lines().next()?.split_whitespace();
    if !parts.next()?.starts_with("HTTP/") {
        return None;
    }
    parts.next()?.parse().ok()
}

/// GET a path on the loopback server and return the HTTP status, or None if unreachable.
pub fn http_status(port: u16, path: &str, timeout: Duration) -> Option<u16> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, timeout).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    let request = format!("GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).ok()?;
    let mut buf = [0u8; 64];
    let n = stream.read(&mut buf).ok()?;
    parse_status_code(&String::from_utf8_lossy(&buf[..n]))
}

pub enum Probe {
    Ready,
    Waiting,
    Failed(String),
}

/// Call `probe` every `interval` until it is ready, fails, or `timeout` passes.
pub fn wait_until_ready<F: FnMut() -> Probe>(
    probe: F,
    timeout: Duration,
    interval: Duration,
) -> Result<(), String> {
    let mut probe = probe;
    let started = Instant::now();
    loop {
        match probe() {
            Probe::Ready => return Ok(()),
            Probe::Failed(reason) => return Err(reason),
            Probe::Waiting if started.elapsed() >= timeout => {
                return Err(format!("the reRun server did not respond within {} seconds", timeout.as_secs()));
            }
            Probe::Waiting => std::thread::sleep(interval),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn choose_port_honors_requested_port() {
        assert_eq!(choose_port(Some("4242")), Ok(4242));
        assert_eq!(choose_port(Some(" 1987 ")), Ok(1987));
    }

    #[test]
    fn choose_port_rejects_invalid_ports() {
        for bad in ["abc", "0", "70000", ""] {
            let err = choose_port(Some(bad)).unwrap_err();
            assert!(err.contains("RERUN_PORT"), "{err}");
        }
    }

    #[test]
    fn choose_port_picks_a_free_port_when_unset() {
        let port = choose_port(None).unwrap();
        assert_ne!(port, 0);
        TcpListener::bind(("127.0.0.1", port)).expect("chosen port should be bindable");
    }

    #[test]
    fn data_dir_prefers_override() {
        let default = PathBuf::from("/default");
        assert_eq!(data_dir(Some("/tmp/x".into()), default.clone()), PathBuf::from("/tmp/x"));
        assert_eq!(data_dir(Some("".into()), default.clone()), default);
        assert_eq!(data_dir(None, default.clone()), default);
    }

    #[test]
    fn sidecar_env_sets_server_config_and_desktop_flag() {
        let env = sidecar_env(5150, Path::new("/data/rerun.db"));
        let get = |k: &str| env.iter().find(|(key, _)| key == k).map(|(_, v)| v.as_str());
        assert_eq!(get("PORT"), Some("5150"));
        assert_eq!(get("DB_PATH"), Some("/data/rerun.db"));
        assert_eq!(get("NODE_ENV"), Some("production"));
        assert_eq!(get("RERUN_DESKTOP"), Some("1"));
    }

    #[test]
    fn parse_status_code_reads_first_line() {
        assert_eq!(parse_status_code("HTTP/1.1 200 OK\r\nX: y\r\n"), Some(200));
        assert_eq!(parse_status_code("HTTP/1.0 503 Service Unavailable"), Some(503));
        assert_eq!(parse_status_code("garbage"), None);
        assert_eq!(parse_status_code(""), None);
    }

    #[test]
    fn http_status_reads_a_live_response() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 512];
            let n = stream.read(&mut buf).unwrap();
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n").unwrap();
            request
        });
        assert_eq!(http_status(port, "/api/health", Duration::from_secs(2)), Some(200));
        assert!(server.join().unwrap().starts_with("GET /api/health HTTP/1."));
    }

    #[test]
    fn http_status_is_none_when_nothing_listens() {
        let port = choose_port(None).unwrap();
        assert_eq!(http_status(port, "/", Duration::from_millis(200)), None);
    }

    #[test]
    fn wait_until_ready_returns_once_probe_is_ready() {
        let mut calls = 0;
        let result = wait_until_ready(
            || {
                calls += 1;
                if calls >= 3 { Probe::Ready } else { Probe::Waiting }
            },
            Duration::from_secs(2),
            Duration::from_millis(1),
        );
        assert_eq!(result, Ok(()));
        assert_eq!(calls, 3);
    }

    #[test]
    fn wait_until_ready_times_out() {
        let err = wait_until_ready(|| Probe::Waiting, Duration::from_millis(30), Duration::from_millis(5))
            .unwrap_err();
        assert!(err.contains("did not respond"), "{err}");
    }

    #[test]
    fn wait_until_ready_stops_on_failure() {
        let started = Instant::now();
        let err = wait_until_ready(
            || Probe::Failed("server exited with code 1".into()),
            Duration::from_secs(5),
            Duration::from_millis(5),
        )
        .unwrap_err();
        assert_eq!(err, "server exited with code 1");
        assert!(started.elapsed() < Duration::from_secs(1));
    }
}
