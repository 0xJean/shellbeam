use crate::ssh::forward::{ForwardKind, ForwardLease};
use crate::ssh::interactive::InteractiveSessionState;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(not(mobile))]
use tauri::webview::{PageLoadEvent, WebviewBuilder, WebviewWindowBuilder};
use tauri::{AppHandle, Manager, Runtime};
#[cfg(not(mobile))]
use tauri::{
    Emitter, LogicalPosition, LogicalSize, Webview, WebviewUrl, WebviewWindow, WindowEvent,
};

lazy_static::lazy_static! {
    static ref BROWSER_PORT_FORWARDS: Mutex<HashMap<String, ForwardLease>> = Mutex::new(HashMap::new());
    static ref BROWSER_HTTP_PROXIES: Mutex<HashMap<String, ForwardLease>> = Mutex::new(HashMap::new());
    static ref BROWSER_SOCKS_PROXIES: Mutex<HashMap<String, ForwardLease>> = Mutex::new(HashMap::new());
    static ref BROWSER_PROXY_CONFIGS: Mutex<HashMap<String, Option<String>>> = Mutex::new(HashMap::new());
    static ref BROWSER_LAST_PAGE_LOADS: Mutex<HashMap<String, BrowserPageLoadMarker>> = Mutex::new(HashMap::new());
}

#[cfg(not(mobile))]
const MAIN_WINDOW_LABEL: &str = "main";
#[cfg(not(mobile))]
const BROWSER_STATE_EVENT: &str = "shellbeam://browser-state";
#[cfg(not(mobile))]
const BROWSER_WINDOW_CLOSED_EVENT: &str = "shellbeam://browser-window-closed";
const PAGE_LOAD_DEDUPE_WINDOW_MS: u128 = 400;

#[derive(Debug, Clone)]
struct BrowserPageLoadMarker {
    url: String,
    is_loading: bool,
    seen_at_ms: u128,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenBrowserWindowRequest {
    pub browser_id: String,
    pub session_id: String,
    pub proxy_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSourcePayload {
    pub kind: String,
    pub url: Option<String>,
    pub html: Option<String>,
    pub base_url: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBrowserSourceRequest {
    pub browser_id: String,
    pub session_id: String,
    pub source: BrowserSourcePayload,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserActionRequest {
    pub browser_id: String,
    pub session_id: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStatePayload {
    pub browser_id: String,
    pub session_id: String,
    pub url: Option<String>,
    pub title: Option<String>,
    pub is_loading: Option<bool>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserWindowClosedPayload {
    pub browser_id: String,
    pub session_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSshEndpoint {
    pub vault_id: Option<String>,
    pub host_id: Option<String>,
    pub accepted_host_key: Option<crate::ssh::transport::HostKeyAcceptance>,
    pub session_id: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_type: String,
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub jump_host: Option<String>,
    pub jump_port: Option<u16>,
    pub jump_user: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPortForwardRequest {
    #[serde(flatten)]
    pub endpoint: BrowserSshEndpoint,
    pub browser_id: String,
    pub remote_host: String,
    pub remote_port: u16,
}

pub type BrowserHttpProxyRequest = BrowserSshEndpoint;
pub type BrowserSocksProxyRequest = BrowserSshEndpoint;

#[cfg_attr(mobile, allow(dead_code))]
fn browser_window_label(browser_id: &str) -> String {
    format!("browser-window-{browser_id}")
}

#[cfg(not(mobile))]
fn browser_proxy_config(browser_id: &str) -> Option<Option<String>> {
    BROWSER_PROXY_CONFIGS
        .lock()
        .ok()
        .and_then(|configs| configs.get(browser_id).cloned())
}

#[cfg(not(mobile))]
fn set_browser_proxy_config(browser_id: &str, proxy_url: Option<String>) {
    if let Ok(mut configs) = BROWSER_PROXY_CONFIGS.lock() {
        configs.insert(browser_id.to_string(), proxy_url);
    }
}

fn clear_browser_proxy_config(browser_id: &str) {
    if let Ok(mut configs) = BROWSER_PROXY_CONFIGS.lock() {
        configs.remove(browser_id);
    }
}

#[cfg(not(mobile))]
fn browser_now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

#[cfg_attr(mobile, allow(dead_code))]
fn should_suppress_page_load_marker(
    previous: Option<&BrowserPageLoadMarker>,
    url: &str,
    is_loading: bool,
    now_ms: u128,
) -> bool {
    previous.is_some_and(|prev| {
        prev.url == url
            && prev.is_loading == is_loading
            && now_ms.saturating_sub(prev.seen_at_ms) < PAGE_LOAD_DEDUPE_WINDOW_MS
    })
}

#[cfg(not(mobile))]
fn should_suppress_page_load_event(browser_id: &str, url: &str, is_loading: bool) -> bool {
    let now_ms = browser_now_ms();
    let marker = BrowserPageLoadMarker {
        url: url.to_string(),
        is_loading,
        seen_at_ms: now_ms,
    };
    if let Ok(mut markers) = BROWSER_LAST_PAGE_LOADS.lock() {
        let suppress =
            should_suppress_page_load_marker(markers.get(browser_id), url, is_loading, now_ms);
        markers.insert(browser_id.to_string(), marker);
        return suppress;
    }
    false
}

fn clear_browser_page_load_state(browser_id: &str) {
    if let Ok(mut markers) = BROWSER_LAST_PAGE_LOADS.lock() {
        markers.remove(browser_id);
    }
}

#[cfg(not(mobile))]
fn browser_proxy_config_changed(browser_id: &str, requested_proxy_url: Option<&str>) -> bool {
    browser_proxy_config(browser_id)
        .is_some_and(|existing| existing.as_deref() != requested_proxy_url)
}

#[cfg(not(mobile))]
fn is_duplicate_browser_label_error(error: &str) -> bool {
    error.to_ascii_lowercase().contains("already exists")
}

#[cfg(not(mobile))]
fn normalize_url(url: &str) -> Result<url::Url, String> {
    url::Url::parse(url).map_err(|error| error.to_string())
}

#[cfg(not(mobile))]
fn webview_data_url(html: &str) -> Result<url::Url, String> {
    normalize_url(&format!(
        "data:text/html;charset=utf-8,{}",
        urlencoding::encode(html)
    ))
}

#[cfg_attr(mobile, allow(dead_code))]
fn blank_browser_html() -> String {
    "<!doctype html><html><head><meta charset=\"utf-8\" /><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" /><style>:root{color-scheme:dark;}html,body{margin:0;height:100%;background:#0f172a;}</style></head><body></body></html>".to_string()
}

#[cfg(not(mobile))]
mod native_nav {
    use tauri::{Runtime, Webview};

    #[cfg(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    fn query_bool<R: Runtime>(
        webview: &Webview<R>,
        read: impl FnOnce(tauri::webview::PlatformWebview) -> bool + Send + 'static,
    ) -> Result<bool, String> {
        use std::sync::{Arc, Mutex};
        let value = Arc::new(Mutex::new(false));
        let value_ref = value.clone();
        webview
            .with_webview(move |native| {
                let result = read(native);
                if let Ok(mut stored) = value_ref.lock() {
                    *stored = result;
                }
            })
            .map_err(|error| error.to_string())?;
        value
            .lock()
            .map(|stored| *stored)
            .map_err(|_| "Browser navigation state mutex poisoned".to_string())
    }

    #[cfg(target_os = "macos")]
    pub(super) fn can_go_back<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use objc::{msg_send, runtime::Object, sel, sel_impl};
        query_bool(webview, |native| unsafe {
            msg_send![native.inner() as *mut Object, canGoBack]
        })
    }

    #[cfg(target_os = "macos")]
    pub(super) fn can_go_forward<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use objc::{msg_send, runtime::Object, sel, sel_impl};
        query_bool(webview, |native| unsafe {
            msg_send![native.inner() as *mut Object, canGoForward]
        })
    }

    #[cfg(target_os = "macos")]
    pub(super) fn go_back<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use objc::{msg_send, runtime::Object, sel, sel_impl};
        webview
            .with_webview(|native| unsafe {
                let _: *mut Object = msg_send![native.inner() as *mut Object, goBack];
            })
            .map_err(|error| error.to_string())
    }

    #[cfg(target_os = "macos")]
    pub(super) fn go_forward<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use objc::{msg_send, runtime::Object, sel, sel_impl};
        webview
            .with_webview(|native| unsafe {
                let _: *mut Object = msg_send![native.inner() as *mut Object, goForward];
            })
            .map_err(|error| error.to_string())
    }

    #[cfg(any(
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    pub(super) fn can_go_back<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use webkit2gtk::WebViewExt;
        query_bool(webview, |native| native.inner().can_go_back())
    }

    #[cfg(any(
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    pub(super) fn can_go_forward<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use webkit2gtk::WebViewExt;
        query_bool(webview, |native| native.inner().can_go_forward())
    }

    #[cfg(any(
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    pub(super) fn go_back<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use webkit2gtk::WebViewExt;
        webview
            .with_webview(|native| native.inner().go_back())
            .map_err(|error| error.to_string())
    }

    #[cfg(any(
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    pub(super) fn go_forward<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use webkit2gtk::WebViewExt;
        webview
            .with_webview(|native| native.inner().go_forward())
            .map_err(|error| error.to_string())
    }

    #[cfg(windows)]
    pub(super) fn can_go_back<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use webview2_com_sys::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
        query_bool(webview, |native| unsafe {
            let controller: ICoreWebView2Controller = native.controller();
            let core = controller.CoreWebView2().unwrap();
            let mut raw = Default::default();
            core.CanGoBack(&mut raw).unwrap();
            raw.as_bool()
        })
    }

    #[cfg(windows)]
    pub(super) fn can_go_forward<R: Runtime>(webview: &Webview<R>) -> Result<bool, String> {
        use webview2_com_sys::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
        query_bool(webview, |native| unsafe {
            let controller: ICoreWebView2Controller = native.controller();
            let core = controller.CoreWebView2().unwrap();
            let mut raw = Default::default();
            core.CanGoForward(&mut raw).unwrap();
            raw.as_bool()
        })
    }

    #[cfg(windows)]
    pub(super) fn go_back<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use webview2_com_sys::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
        webview
            .with_webview(|native| unsafe {
                let controller: ICoreWebView2Controller = native.controller();
                controller.CoreWebView2().unwrap().GoBack().unwrap();
            })
            .map_err(|error| error.to_string())
    }

    #[cfg(windows)]
    pub(super) fn go_forward<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        use webview2_com_sys::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
        webview
            .with_webview(|native| unsafe {
                let controller: ICoreWebView2Controller = native.controller();
                controller.CoreWebView2().unwrap().GoForward().unwrap();
            })
            .map_err(|error| error.to_string())
    }

    #[cfg(not(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    )))]
    pub(super) fn can_go_back<R: Runtime>(_webview: &Webview<R>) -> Result<bool, String> {
        Ok(false)
    }

    #[cfg(not(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    )))]
    pub(super) fn can_go_forward<R: Runtime>(_webview: &Webview<R>) -> Result<bool, String> {
        Ok(false)
    }

    #[cfg(not(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    )))]
    pub(super) fn go_back<R: Runtime>(_webview: &Webview<R>) -> Result<(), String> {
        Ok(())
    }

    #[cfg(not(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    )))]
    pub(super) fn go_forward<R: Runtime>(_webview: &Webview<R>) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(not(mobile))]
fn browser_window<R: Runtime>(app: &AppHandle<R>, browser_id: &str) -> Option<WebviewWindow<R>> {
    app.get_webview_window(&browser_window_label(browser_id))
}

#[cfg(not(mobile))]
fn browser_webview<R: Runtime>(app: &AppHandle<R>, browser_id: &str) -> Option<Webview<R>> {
    app.get_webview(&browser_window_label(browser_id))
}

#[cfg(not(mobile))]
fn emit_browser_state<R: Runtime>(
    app: &AppHandle<R>,
    payload: BrowserStatePayload,
) -> Result<(), String> {
    app.emit_to(MAIN_WINDOW_LABEL, BROWSER_STATE_EVENT, payload)
        .map_err(|error| error.to_string())
}

#[cfg(not(mobile))]
fn emit_browser_window_closed<R: Runtime>(
    app: &AppHandle<R>,
    payload: BrowserWindowClosedPayload,
) -> Result<(), String> {
    app.emit_to(MAIN_WINDOW_LABEL, BROWSER_WINDOW_CLOSED_EVENT, payload)
        .map_err(|error| error.to_string())
}

#[cfg(not(mobile))]
fn emit_navigation_capabilities<R: Runtime>(
    app: &AppHandle<R>,
    webview: &Webview<R>,
    browser_id: String,
    session_id: String,
) -> Result<(), String> {
    let can_go_back = native_nav::can_go_back(webview)?;
    let can_go_forward = native_nav::can_go_forward(webview)?;
    app.emit_to(
        MAIN_WINDOW_LABEL,
        BROWSER_STATE_EVENT,
        serde_json::json!({
            "browserId": browser_id,
            "sessionId": session_id,
            "canGoBack": can_go_back,
            "canGoForward": can_go_forward,
        }),
    )
    .map_err(|error| error.to_string())
}

#[cfg(not(mobile))]
fn handle_document_title_changed<R: Runtime>(
    app: &AppHandle<R>,
    webview: Option<&Webview<R>>,
    browser_id: &str,
    session_id: &str,
    title: String,
) {
    let _ = emit_browser_state(
        app,
        BrowserStatePayload {
            browser_id: browser_id.to_string(),
            session_id: session_id.to_string(),
            url: None,
            title: Some(title),
            is_loading: None,
            error: None,
        },
    );
    let owned_webview;
    let target = match webview {
        Some(view) => Some(view),
        None => {
            owned_webview = browser_webview(app, browser_id);
            owned_webview.as_ref()
        }
    };
    if let Some(view) = target {
        let _ =
            emit_navigation_capabilities(app, view, browser_id.to_string(), session_id.to_string());
    }
}

#[cfg(not(mobile))]
fn handle_page_load_event<R: Runtime>(
    app: &AppHandle<R>,
    webview: Option<&Webview<R>>,
    browser_id: &str,
    session_id: &str,
    surface: &str,
    payload: &tauri::webview::PageLoadPayload<'_>,
) {
    let raw_url = payload.url().to_string();
    // Suppress events for the synthetic blank data: page used only to initialize the webview.
    if raw_url.starts_with("data:") {
        return;
    }
    let is_loading = matches!(payload.event(), PageLoadEvent::Started);
    if should_suppress_page_load_event(browser_id, &raw_url, is_loading) {
        return;
    }
    let event_type = if is_loading { "Started" } else { "Finished" };
    log::info!(
        "[Browser] on_page_load({}): id={} {} url={}",
        surface,
        browser_id,
        event_type,
        &raw_url[..raw_url.len().min(120)],
    );
    let _ = emit_browser_state(
        app,
        BrowserStatePayload {
            browser_id: browser_id.to_string(),
            session_id: session_id.to_string(),
            url: Some(raw_url),
            title: None,
            is_loading: Some(is_loading),
            error: None,
        },
    );
    let owned_webview;
    let target = match webview {
        Some(view) => Some(view),
        None => {
            owned_webview = browser_webview(app, browser_id);
            owned_webview.as_ref()
        }
    };
    if let Some(view) = target {
        let _ =
            emit_navigation_capabilities(app, view, browser_id.to_string(), session_id.to_string());
    }
}

#[cfg(not(mobile))]
fn build_embedded_browser<R: Runtime>(
    app: &AppHandle<R>,
    request: &OpenBrowserWindowRequest,
) -> Result<Webview<R>, String> {
    let initial_url = webview_data_url(&blank_browser_html())?;
    let label = browser_window_label(&request.browser_id);
    let (id_title, sess_title) = (request.browser_id.clone(), request.session_id.clone());
    let (id_load, sess_load) = (request.browser_id.clone(), request.session_id.clone());
    let main_window = app
        .get_window(MAIN_WINDOW_LABEL)
        .ok_or("Main window not found")?;

    let mut builder = WebviewBuilder::new(&label, WebviewUrl::External(initial_url))
        .zoom_hotkeys_enabled(true)
        .on_document_title_changed(move |webview, title| {
            handle_document_title_changed(
                webview.app_handle(),
                Some(&webview),
                &id_title,
                &sess_title,
                title,
            );
        })
        .on_page_load(move |webview, payload| {
            handle_page_load_event(
                webview.app_handle(),
                Some(&webview),
                &id_load,
                &sess_load,
                "embedded",
                &payload,
            );
        });

    if let Some(parsed) = request
        .proxy_url
        .as_deref()
        .and_then(|proxy| normalize_url(proxy).ok())
    {
        builder = builder.proxy_url(parsed);
    }

    let webview = main_window
        .add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(800.0, 600.0),
        )
        .map_err(|error| error.to_string())?;
    webview.hide().map_err(|error| error.to_string())?;
    set_browser_proxy_config(&request.browser_id, request.proxy_url.clone());
    Ok(webview)
}

#[cfg(not(mobile))]
fn build_browser_window<R: Runtime>(
    app: &AppHandle<R>,
    request: &OpenBrowserWindowRequest,
) -> Result<WebviewWindow<R>, String> {
    let initial_url = webview_data_url(&blank_browser_html())?;
    let label = browser_window_label(&request.browser_id);
    let (id_title, sess_title) = (request.browser_id.clone(), request.session_id.clone());
    let (id_load, sess_load) = (request.browser_id.clone(), request.session_id.clone());

    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(initial_url))
        .title("ShellBeam Browser")
        .inner_size(1200.0, 820.0)
        .visible(true)
        .on_document_title_changed(move |window, title| {
            handle_document_title_changed(window.app_handle(), None, &id_title, &sess_title, title);
        })
        .on_page_load(move |window, payload| {
            handle_page_load_event(
                window.app_handle(),
                None,
                &id_load,
                &sess_load,
                "window",
                &payload,
            );
        });

    if let Some(parsed) = request
        .proxy_url
        .as_deref()
        .and_then(|proxy| normalize_url(proxy).ok())
    {
        builder = builder.proxy_url(parsed);
    }

    let window = builder.build().map_err(|error| error.to_string())?;
    set_browser_proxy_config(&request.browser_id, request.proxy_url.clone());

    let app_handle = app.clone();
    let (id_close, sess_close) = (request.browser_id.clone(), request.session_id.clone());
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            let _ = emit_browser_window_closed(
                &app_handle,
                BrowserWindowClosedPayload {
                    browser_id: id_close.clone(),
                    session_id: sess_close.clone(),
                },
            );
        }
    });
    Ok(window)
}

#[tauri::command]
pub async fn open_embedded_browser<R: Runtime>(
    app: AppHandle<R>,
    request: OpenBrowserWindowRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Err("Embedded browser is not supported on mobile builds".to_string())
    }
    #[cfg(not(mobile))]
    {
        if browser_webview(&app, &request.browser_id).is_some() {
            if browser_proxy_config_changed(&request.browser_id, request.proxy_url.as_deref()) {
                close_browser_window(
                    app.clone(),
                    request.browser_id.clone(),
                    request.session_id.clone(),
                )
                .await?;
            } else {
                return Ok(());
            }
        }
        if let Err(error) = build_embedded_browser(&app, &request) {
            if is_duplicate_browser_label_error(&error)
                && browser_webview(&app, &request.browser_id).is_some()
            {
                return Ok(());
            }
            return Err(error);
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn open_browser_window<R: Runtime>(
    app: AppHandle<R>,
    request: OpenBrowserWindowRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Err("Browser windows are not supported on mobile builds".to_string())
    }
    #[cfg(not(mobile))]
    {
        if let Some(window) = browser_window(&app, &request.browser_id) {
            if browser_proxy_config_changed(&request.browser_id, request.proxy_url.as_deref()) {
                window.close().map_err(|e| e.to_string())?;
                clear_browser_proxy_config(&request.browser_id);
            } else {
                let _ = window.show();
                let _ = window.set_focus();
                return Ok(());
            }
        }
        let window = build_browser_window(&app, &request)?;
        let _ = window.show();
        let _ = window.set_focus();
        Ok(())
    }
}

#[tauri::command]
pub async fn update_browser_bounds<R: Runtime>(
    app: AppHandle<R>,
    browser_id: String,
    bounds: serde_json::Value,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, browser_id, bounds);
        Ok(())
    }
    #[cfg(not(mobile))]
    {
        if let Some(webview) = browser_webview(&app, &browser_id) {
            let f = |key| bounds.get(key).and_then(|v| v.as_f64()).unwrap_or_default();
            // One atomic update: separate position and size calls can interleave with the next update.
            webview
                .set_bounds(tauri::Rect {
                    position: LogicalPosition::new(f("x"), f("y")).into(),
                    size: LogicalSize::new(f("width"), f("height")).into(),
                })
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn show_browser_webview<R: Runtime>(
    app: AppHandle<R>,
    browser_id: String,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, browser_id);
        Ok(())
    }
    #[cfg(not(mobile))]
    {
        if let Some(webview) = browser_webview(&app, &browser_id) {
            webview.show().map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn hide_browser_webview<R: Runtime>(
    app: AppHandle<R>,
    browser_id: String,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, browser_id);
        Ok(())
    }
    #[cfg(not(mobile))]
    {
        if let Some(webview) = browser_webview(&app, &browser_id) {
            webview.hide().map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn close_browser_window<R: Runtime>(
    app: AppHandle<R>,
    browser_id: String,
    session_id: String,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, session_id);
        clear_browser_proxy_config(&browser_id);
        clear_browser_page_load_state(&browser_id);
        Ok(())
    }
    #[cfg(not(mobile))]
    {
        if let Some(window) = browser_window(&app, &browser_id) {
            window.close().map_err(|e| e.to_string())?;
            clear_browser_proxy_config(&browser_id);
            clear_browser_page_load_state(&browser_id);
        } else {
            if let Some(webview) = browser_webview(&app, &browser_id) {
                webview.close().map_err(|e| e.to_string())?;
            }
            clear_browser_proxy_config(&browser_id);
            clear_browser_page_load_state(&browser_id);
            let _ = emit_browser_window_closed(
                &app,
                BrowserWindowClosedPayload {
                    browser_id,
                    session_id,
                },
            );
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn load_browser_source<R: Runtime>(
    app: AppHandle<R>,
    request: LoadBrowserSourceRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Err("Browser source loading is not supported on mobile builds".to_string())
    }
    #[cfg(not(mobile))]
    {
        let Some(webview) = browser_webview(&app, &request.browser_id) else {
            return Err(format!(
                "Browser webview {} is not open yet",
                request.browser_id
            ));
        };
        emit_browser_state(
            &app,
            BrowserStatePayload {
                browser_id: request.browser_id.clone(),
                session_id: request.session_id.clone(),
                url: None,
                title: request.source.title.clone(),
                is_loading: Some(true),
                error: None,
            },
        )?;

        match request.source.kind.as_str() {
            "url" => {
                let url = request
                    .source
                    .url
                    .as_deref()
                    .ok_or_else(|| "Missing browser URL".to_string())?;
                clear_browser_page_load_state(&request.browser_id);
                webview
                    .navigate(normalize_url(url)?)
                    .map_err(|error| error.to_string())?;
                if let Some(window) = browser_window(&app, &request.browser_id) {
                    let _ = window.set_title(url);
                }
            }
            kind @ ("html" | "markdown") => {
                let missing = if kind == "html" {
                    "Missing HTML payload"
                } else {
                    "Missing rendered markdown HTML payload"
                };
                let html = request
                    .source
                    .html
                    .as_deref()
                    .ok_or_else(|| missing.to_string())?;
                webview
                    .navigate(webview_data_url(html)?)
                    .map_err(|error| error.to_string())?;
                let title = request.source.title.clone();
                emit_browser_state(
                    &app,
                    BrowserStatePayload {
                        browser_id: request.browser_id.clone(),
                        session_id: request.session_id.clone(),
                        url: request.source.base_url.clone(),
                        title: title.clone(),
                        is_loading: Some(false),
                        error: None,
                    },
                )?;
                if let Some(window) = browser_window(&app, &request.browser_id) {
                    let _ = window.set_title(title.as_deref().unwrap_or("ShellBeam Browser"));
                }
            }
            other => return Err(format!("Unsupported browser source kind: {other}")),
        }
        Ok(())
    }
}

#[cfg(not(mobile))]
fn run_browser_action<R: Runtime>(
    app: &AppHandle<R>,
    request: BrowserActionRequest,
    emit_nav: bool,
    action: impl FnOnce(&Webview<R>) -> Result<(), String>,
) -> Result<(), String> {
    if let Some(webview) = browser_webview(app, &request.browser_id) {
        emit_browser_state(
            app,
            BrowserStatePayload {
                browser_id: request.browser_id.clone(),
                session_id: request.session_id.clone(),
                url: None,
                title: None,
                is_loading: Some(true),
                error: None,
            },
        )?;
        action(&webview)?;
        if emit_nav {
            emit_navigation_capabilities(app, &webview, request.browser_id, request.session_id)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn reload_browser_window<R: Runtime>(
    app: AppHandle<R>,
    request: BrowserActionRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Ok(())
    }
    #[cfg(not(mobile))]
    run_browser_action(&app, request, false, |webview| {
        webview
            .eval("location.reload()")
            .map_err(|error| error.to_string())
    })
}

#[tauri::command]
pub async fn go_back_browser_window<R: Runtime>(
    app: AppHandle<R>,
    request: BrowserActionRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Ok(())
    }
    #[cfg(not(mobile))]
    run_browser_action(&app, request, true, native_nav::go_back)
}

#[tauri::command]
pub async fn go_forward_browser_window<R: Runtime>(
    app: AppHandle<R>,
    request: BrowserActionRequest,
) -> Result<(), String> {
    #[cfg(mobile)]
    {
        let _ = (app, request);
        Ok(())
    }
    #[cfg(not(mobile))]
    run_browser_action(&app, request, true, native_nav::go_forward)
}

fn verified_browser_connection(
    app: &AppHandle,
    endpoint: &BrowserSshEndpoint,
) -> Result<crate::ssh::transport::Connection, String> {
    let vault_id = endpoint.vault_id.as_deref();
    crate::ssh::transport::ensure_vault_unlocked(app, vault_id)?;
    // Saved hosts always resolve the selected vault's current route. Manual
    // terminal sessions may reuse their verified transport without credentials.
    if endpoint.host_id.is_none() && vault_id.is_none() {
        if let Some(connection) = app
            .state::<InteractiveSessionState>()
            .clone_verified_connection(app, &endpoint.session_id)?
        {
            return Ok(connection);
        }
    }
    let route = if let (Some(host_id), Some(vault_id)) = (endpoint.host_id.as_deref(), vault_id) {
        crate::ssh::transport::resolve_host_route(app, vault_id, host_id)?
    } else {
        crate::ssh::transport::legacy_route(
            vault_id,
            &endpoint.host,
            endpoint.port,
            &endpoint.username,
            &endpoint.auth_type,
            endpoint.password.as_deref(),
            endpoint.private_key.as_deref(),
            None,
            endpoint.jump_host.as_deref(),
            endpoint.jump_port,
            endpoint.jump_user.as_deref(),
        )
    };
    let connection = crate::ssh::transport::connect_accepting_fingerprint(
        app,
        &route,
        endpoint.accepted_host_key.as_ref(),
    )?;
    crate::ssh::transport::ensure_vault_unlocked(app, vault_id)?;
    Ok(connection)
}

fn stop_browser_tunnel(registry: &Mutex<HashMap<String, ForwardLease>>, key: &str) {
    if let Ok(mut map) = registry.lock() {
        map.remove(key);
    }
}

async fn start_browser_tunnel(
    registry: &'static Mutex<HashMap<String, ForwardLease>>,
    key: String,
    app: AppHandle,
    endpoint: BrowserSshEndpoint,
    kind: ForwardKind,
) -> Result<u16, String> {
    stop_browser_tunnel(registry, &key);
    tauri::async_runtime::spawn_blocking(move || {
        let connection = verified_browser_connection(&app, &endpoint)?;
        let lease = crate::ssh::forward::start(connection, "127.0.0.1", 0, kind)?;
        let port = lease.port;
        registry
            .lock()
            .map_err(|_| "Browser forwarding registry unavailable")?
            .insert(key, lease);
        Ok(port)
    })
    .await
    .map_err(|_| "Browser forwarding task failed")?
}

#[tauri::command]
pub async fn start_browser_port_forward(
    app: AppHandle,
    request: BrowserPortForwardRequest,
) -> Result<u16, String> {
    start_browser_tunnel(
        &BROWSER_PORT_FORWARDS,
        request.browser_id,
        app,
        request.endpoint,
        ForwardKind::Local {
            host: request.remote_host,
            port: request.remote_port,
        },
    )
    .await
}

#[tauri::command]
pub async fn stop_browser_port_forward(browser_id: String) -> Result<(), String> {
    stop_browser_tunnel(&BROWSER_PORT_FORWARDS, &browser_id);
    Ok(())
}

#[tauri::command]
pub async fn start_browser_http_proxy(
    app: AppHandle,
    request: BrowserHttpProxyRequest,
) -> Result<u16, String> {
    start_browser_tunnel(
        &BROWSER_HTTP_PROXIES,
        request.session_id.clone(),
        app,
        request,
        ForwardKind::Http,
    )
    .await
}

#[tauri::command]
pub async fn stop_browser_http_proxy(session_id: String) -> Result<(), String> {
    stop_browser_tunnel(&BROWSER_HTTP_PROXIES, &session_id);
    Ok(())
}

#[tauri::command]
pub async fn start_browser_socks_proxy(
    app: AppHandle,
    request: BrowserSocksProxyRequest,
) -> Result<u16, String> {
    start_browser_tunnel(
        &BROWSER_SOCKS_PROXIES,
        request.session_id.clone(),
        app,
        request,
        ForwardKind::Socks,
    )
    .await
}

#[tauri::command]
pub async fn stop_browser_socks_proxy(session_id: String) -> Result<(), String> {
    stop_browser_tunnel(&BROWSER_SOCKS_PROXIES, &session_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        blank_browser_html, browser_window_label, should_suppress_page_load_marker,
        BrowserHttpProxyRequest, BrowserPageLoadMarker, BrowserPortForwardRequest,
    };
    use std::net::TcpListener;

    #[test]
    fn blank_browser_html_uses_dark_shell_background() {
        let html = blank_browser_html();
        assert!(html.contains("color-scheme:dark;"));
        assert!(html.contains("background:#0f172a;"));
        assert!(html.contains("<body></body>"));
    }

    #[test]
    fn browser_window_label_uses_distinct_window_namespace() {
        assert_eq!(
            browser_window_label("session-1"),
            "browser-window-session-1"
        );
    }

    #[test]
    fn find_free_port_binds_a_usable_port() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test listener");
        let port = listener.local_addr().expect("listener addr").port();
        std::net::TcpStream::connect(format!("127.0.0.1:{port}"))
            .expect("port should be reachable");
    }

    #[test]
    fn suppresses_duplicate_page_load_markers_for_same_url_and_phase() {
        let previous = BrowserPageLoadMarker {
            url: "https://www.baidu.com/".to_string(),
            is_loading: true,
            seen_at_ms: 1_000,
        };
        assert!(should_suppress_page_load_marker(
            Some(&previous),
            "https://www.baidu.com/",
            true,
            1_200,
        ));
        assert!(!should_suppress_page_load_marker(
            Some(&previous),
            "https://www.baidu.com/",
            false,
            1_200,
        ));
        assert!(!should_suppress_page_load_marker(
            Some(&previous),
            "https://www.baidu.com/",
            true,
            1_500,
        ));
    }

    #[test]
    fn flattened_browser_tunnel_requests_preserve_camel_case_ipc_schema() {
        let pf: BrowserPortForwardRequest = serde_json::from_value(serde_json::json!({
            "vaultId": "personal",
            "hostId": "h-1",
            "browserId": "b-1",
            "sessionId": "s-1",
            "host": "10.0.0.5",
            "port": 22,
            "username": "root",
            "authType": "password",
            "remoteHost": "127.0.0.1",
            "remotePort": 8080
        }))
        .unwrap();
        assert_eq!(pf.browser_id, "b-1");
        assert_eq!(pf.endpoint.session_id, "s-1");
        assert_eq!(pf.endpoint.vault_id.as_deref(), Some("personal"));
        assert_eq!(pf.remote_port, 8080);

        let proxy: BrowserHttpProxyRequest = serde_json::from_value(serde_json::json!({
            "sessionId": "s-2",
            "host": "10.0.0.6",
            "port": 22,
            "username": "ops",
            "authType": "agent"
        }))
        .unwrap();
        assert_eq!(proxy.session_id, "s-2");
        assert_eq!(proxy.auth_type, "agent");
    }
}
