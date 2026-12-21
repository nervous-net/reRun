// ABOUTME: Entry point for the reRun desktop shell: starts the bundled Node server as a sidecar
// ABOUTME: Shows a splash window, loads the server URL once it answers, and kills the server on exit

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launcher;

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use launcher::Probe;
use tauri::{AppHandle, Manager, RunEvent, Url};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const READY_TIMEOUT: Duration = Duration::from_secs(30);
const POLL_INTERVAL: Duration = Duration::from_millis(150);
const PROBE_TIMEOUT: Duration = Duration::from_millis(500);

/// The running Node sidecar, held so it can be killed when the app exits.
struct Sidecar(Mutex<Option<CommandChild>>);

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Sidecar(Mutex::new(None)))
        .setup(|app| {
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if let Err(message) = start_server(&handle) {
                    eprintln!("[reRun] {message}");
                    show_error(&handle, &message);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the reRun desktop app");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop_server(handle);
        }
    });
}

fn start_server(app: &AppHandle) -> Result<(), String> {
    let paths = app.path();
    let port = launcher::choose_port(std::env::var("RERUN_PORT").ok().as_deref())?;
    let data_dir = launcher::data_dir(
        std::env::var("RERUN_DATA_DIR").ok(),
        paths.app_data_dir().map_err(|e| format!("no app data directory: {e}"))?,
    );
    let log_dir = paths.app_log_dir().map_err(|e| format!("no app log directory: {e}"))?;
    let server_dir = paths
        .resource_dir()
        .map_err(|e| format!("no resource directory: {e}"))?
        .join("server");
    for dir in [&data_dir, &log_dir] {
        fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    }

    let log_path = log_dir.join("server.log");
    let mut log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| format!("could not open {}: {e}", log_path.display()))?;
    let _ = writeln!(log, "[launcher] starting server on port {port}, data in {}", data_dir.display());

    let (mut events, child) = app
        .shell()
        .sidecar("node")
        .map_err(|e| format!("could not find the bundled Node runtime: {e}"))?
        .args(["server.mjs"])
        .current_dir(&server_dir)
        .envs(launcher::sidecar_env(port, &data_dir.join("rerun.db")))
        .spawn()
        .map_err(|e| format!("could not start the reRun server: {e}"))?;
    *app.state::<Sidecar>().0.lock().unwrap() = Some(child);

    // Copy server output to the log file and note if the server dies
    let exited = Arc::new(AtomicBool::new(false));
    let exited_flag = exited.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                    let _ = log.write_all(&line);
                    if !line.ends_with(b"\n") {
                        let _ = log.write_all(b"\n");
                    }
                }
                CommandEvent::Error(err) => {
                    let _ = writeln!(log, "[launcher] sidecar error: {err}");
                }
                CommandEvent::Terminated(status) => {
                    let _ = writeln!(log, "[launcher] server exited (code {:?}, signal {:?})", status.code, status.signal);
                    exited_flag.store(true, Ordering::SeqCst);
                }
                _ => {}
            }
        }
    });

    launcher::wait_until_ready(
        || {
            if exited.load(Ordering::SeqCst) {
                Probe::Failed("the reRun server stopped during startup".into())
            } else if launcher::http_status(port, "/", PROBE_TIMEOUT) == Some(200) {
                Probe::Ready
            } else {
                Probe::Waiting
            }
        },
        READY_TIMEOUT,
        POLL_INTERVAL,
    )
    .map_err(|reason| format!("{reason}. See the server log at {}", log_path.display()))?;

    let window = app.get_webview_window("main").ok_or("main window is missing")?;
    let url: Url = format!("http://127.0.0.1:{port}/").parse().map_err(|e| format!("bad server URL: {e}"))?;
    window.navigate(url).map_err(|e| format!("could not open the reRun window: {e}"))
}

/// Put the message in the splash page's URL hash, which it renders as an error.
fn show_error(app: &AppHandle, message: &str) {
    let Some(window) = app.get_webview_window("main") else { return };
    if let Ok(mut url) = window.url() {
        url.set_fragment(Some(message));
        let _ = window.navigate(url);
    }
}

fn stop_server(app: &AppHandle) {
    if let Some(child) = app.state::<Sidecar>().0.lock().unwrap().take() {
        let _ = child.kill();
    }
}
