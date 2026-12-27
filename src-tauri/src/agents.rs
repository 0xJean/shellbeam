//! Unified registry of local AI Agents shared by AI Assistant CLIs and MCP auto-configuration.
//!
//! Each entry declares a single source of truth for an agent's identity, optional AI CLI backend,
//! and local MCP configuration file path & format so ShellBeam can auto-detect installed agents
//! and safely merge/remove only its own `shellbeam` entry without touching other user config.

use serde::Serialize;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

use crate::ai_cli::{self, Backend};
use crate::mcp::policy::Settings as McpSettings;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum McpConfigFormat {
    /// Standard JSON `{ "mcpServers": { "shellbeam": { command, args, env } } }`.
    JsonMcpServers,
    /// Claude Code JSON `{ "mcpServers": { "shellbeam": { type: "stdio", command, args, env } } }`.
    JsonMcpServersStdio,
    /// Codex TOML `[mcp_servers.shellbeam]` + `[mcp_servers.shellbeam.env]`.
    CodexToml,
    /// OpenCode JSON `{ "mcp": { "shellbeam": { type: "local", command: [...], environment: {...}, enabled: true } } }`.
    OpenCodeJson,
}

#[derive(Clone, Copy)]
pub struct LocalAgentSpec {
    pub id: &'static str,
    pub name: &'static str,
    pub cli_backend: Option<Backend>,
    pub mcp_format: McpConfigFormat,
}

/// Canonical order of supported local agents. Both AI CLI probing and MCP auto-setup read from here.
pub const LOCAL_AGENTS: &[LocalAgentSpec] = &[
    LocalAgentSpec {
        id: "claude-code",
        name: "Claude Code",
        cli_backend: Some(Backend::ClaudeCode),
        mcp_format: McpConfigFormat::JsonMcpServersStdio,
    },
    LocalAgentSpec {
        id: "codex-cli",
        name: "Codex",
        cli_backend: Some(Backend::CodexCli),
        mcp_format: McpConfigFormat::CodexToml,
    },
    LocalAgentSpec {
        id: "antigravity",
        name: "Antigravity",
        cli_backend: None,
        mcp_format: McpConfigFormat::JsonMcpServers,
    },
    LocalAgentSpec {
        id: "cursor-cli",
        name: "Cursor",
        cli_backend: Some(Backend::CursorCli),
        mcp_format: McpConfigFormat::JsonMcpServers,
    },
    LocalAgentSpec {
        id: "gemini-cli",
        name: "Gemini CLI",
        cli_backend: Some(Backend::GeminiCli),
        mcp_format: McpConfigFormat::JsonMcpServers,
    },
    LocalAgentSpec {
        id: "opencode-cli",
        name: "OpenCode",
        cli_backend: Some(Backend::OpencodeCli),
        mcp_format: McpConfigFormat::OpenCodeJson,
    },
    LocalAgentSpec {
        id: "devin-cli",
        name: "Devin CLI",
        cli_backend: Some(Backend::DevinCli),
        mcp_format: McpConfigFormat::JsonMcpServers,
    },
    LocalAgentSpec {
        id: "claude-desktop",
        name: "Claude Desktop",
        cli_backend: None,
        mcp_format: McpConfigFormat::JsonMcpServers,
    },
];

pub fn find_agent(id: &str) -> Option<&'static LocalAgentSpec> {
    LOCAL_AGENTS.iter().find(|spec| spec.id == id)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedLocalAgent {
    pub id: String,
    pub name: String,
    pub supports_ai_cli: bool,
    pub mcp_format: McpConfigFormat,
    pub installed: bool,
    pub config_path: Option<String>,
    pub mcp_configured: bool,
    pub configured_client_id: Option<String>,
    pub active_client_id: Option<String>,
}

pub fn resolve_config_path(agent_id: &str) -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    match agent_id {
        "claude-code" => Some(home.join(".claude.json")),
        "codex-cli" => {
            if let Ok(codex_home) = std::env::var("CODEX_HOME") {
                let trimmed = codex_home.trim();
                if !trimmed.is_empty() {
                    return Some(PathBuf::from(trimmed).join("config.toml"));
                }
            }
            Some(home.join(".codex").join("config.toml"))
        }
        "antigravity" => Some(
            home.join(".gemini")
                .join("antigravity")
                .join("mcp_config.json"),
        ),
        "cursor-cli" => Some(home.join(".cursor").join("mcp.json")),
        "gemini-cli" => Some(home.join(".gemini").join("settings.json")),
        "opencode-cli" => Some(home.join(".config").join("opencode").join("opencode.json")),
        "devin-cli" => Some(home.join(".config").join("devin").join("mcp.json")),
        "claude-desktop" => {
            dirs::config_dir().map(|dir| dir.join("Claude").join("claude_desktop_config.json"))
        }
        _ => None,
    }
}

fn config_dir_exists(agent_id: &str, config_path: &Path) -> bool {
    if config_path.exists() {
        return true;
    }
    match agent_id {
        // `~/.claude.json` lives directly in `$HOME`, so check `~/.claude` instead of `$HOME`.
        "claude-code" => dirs::home_dir().is_some_and(|h| h.join(".claude").is_dir()),
        _ => config_path.parent().is_some_and(Path::is_dir),
    }
}

pub fn detect_local_agents(settings: &McpSettings) -> Vec<DetectedLocalAgent> {
    LOCAL_AGENTS
        .iter()
        .map(|spec| {
            let path = resolve_config_path(spec.id);
            let has_binary = spec.cli_backend.is_some_and(ai_cli::has_cli_binary);
            let has_dir_or_file = path
                .as_deref()
                .is_some_and(|p| config_dir_exists(spec.id, p));
            let (mcp_configured, configured_client_id) = path
                .as_deref()
                .map(|p| inspect_configured_entry(p, spec.mcp_format))
                .unwrap_or((false, None));
            let active_client_id = settings
                .clients
                .iter()
                .find(|c| {
                    c.agent_id.as_deref() == Some(spec.id)
                        || configured_client_id
                            .as_deref()
                            .is_some_and(|cid| cid == c.connection())
                })
                .map(|c| c.connection().to_owned());

            DetectedLocalAgent {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                supports_ai_cli: spec.cli_backend.is_some(),
                mcp_format: spec.mcp_format,
                installed: has_binary || has_dir_or_file,
                config_path: path.map(|p| p.to_string_lossy().into_owned()),
                mcp_configured,
                configured_client_id,
                active_client_id,
            }
        })
        .collect()
}

fn inspect_configured_entry(path: &Path, format: McpConfigFormat) -> (bool, Option<String>) {
    let Ok(raw) = fs::read_to_string(path) else {
        return (false, None);
    };
    inspect_entry(&raw, format)
}

fn inspect_entry(raw: &str, format: McpConfigFormat) -> (bool, Option<String>) {
    if raw.trim().is_empty() {
        return (false, None);
    }
    match format {
        McpConfigFormat::JsonMcpServers | McpConfigFormat::JsonMcpServersStdio => {
            let Ok(Value::Object(root)) = serde_json::from_str::<Value>(raw) else {
                return (false, None);
            };
            let Some(entry) = root
                .get("mcpServers")
                .and_then(Value::as_object)
                .and_then(|m| m.get("shellbeam"))
            else {
                return (false, None);
            };
            (true, extract_client_id_from_json_entry(entry))
        }
        McpConfigFormat::OpenCodeJson => {
            let Ok(Value::Object(root)) = serde_json::from_str::<Value>(raw) else {
                return (false, None);
            };
            let Some(entry) = root
                .get("mcp")
                .and_then(Value::as_object)
                .and_then(|m| m.get("shellbeam"))
            else {
                return (false, None);
            };
            (true, extract_client_id_from_opencode_entry(entry))
        }
        McpConfigFormat::CodexToml => inspect_codex_toml_entry(raw),
    }
}

fn extract_client_id_from_args_array(arr: &[Value]) -> Option<String> {
    let idx = arr.iter().position(|v| v.as_str() == Some("--mcp-stdio"))?;
    arr.get(idx + 2).and_then(Value::as_str).map(String::from)
}

fn extract_client_id_from_json_entry(entry: &Value) -> Option<String> {
    let args = entry.get("args").and_then(Value::as_array)?;
    extract_client_id_from_args_array(args)
}

fn extract_client_id_from_opencode_entry(entry: &Value) -> Option<String> {
    let cmd = entry.get("command").and_then(Value::as_array)?;
    extract_client_id_from_args_array(cmd)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TomlMultiline {
    None,
    Basic,
    Literal,
}

fn advance_toml_multiline_state(line: &str, state: &mut TomlMultiline) {
    let bytes = line.as_bytes();
    let mut i = 0;
    let mut in_double = false;
    let mut in_single = false;
    while i < bytes.len() {
        match *state {
            TomlMultiline::Basic => {
                if bytes[i] == b'\\' {
                    i += 2;
                    continue;
                }
                if bytes[i..].starts_with(b"\"\"\"") {
                    let mut quotes = 3;
                    while i + quotes < bytes.len() && bytes[i + quotes] == b'"' && quotes < 5 {
                        quotes += 1;
                    }
                    *state = TomlMultiline::None;
                    i += quotes;
                    continue;
                }
                i += 1;
            }
            TomlMultiline::Literal => {
                if bytes[i..].starts_with(b"'''") {
                    let mut quotes = 3;
                    while i + quotes < bytes.len() && bytes[i + quotes] == b'\'' && quotes < 5 {
                        quotes += 1;
                    }
                    *state = TomlMultiline::None;
                    i += quotes;
                    continue;
                }
                i += 1;
            }
            TomlMultiline::None => {
                if in_double {
                    if bytes[i] == b'\\' {
                        i += 2;
                        continue;
                    }
                    if bytes[i] == b'"' {
                        in_double = false;
                    }
                    i += 1;
                } else if in_single {
                    if bytes[i] == b'\'' {
                        in_single = false;
                    }
                    i += 1;
                } else if bytes[i] == b'#' {
                    break;
                } else if bytes[i..].starts_with(b"\"\"\"") {
                    *state = TomlMultiline::Basic;
                    i += 3;
                } else if bytes[i..].starts_with(b"'''") {
                    *state = TomlMultiline::Literal;
                    i += 3;
                } else if bytes[i] == b'"' {
                    in_double = true;
                    i += 1;
                } else if bytes[i] == b'\'' {
                    in_single = true;
                    i += 1;
                } else {
                    i += 1;
                }
            }
        }
    }
}

/// Parses a TOML array of basic (`"..."`) or literal (`'...'`) strings, supporting
/// trailing commas and inline comments.
fn parse_toml_string_array(raw: &str) -> Option<Vec<String>> {
    let trimmed = raw.trim();
    let inner = trimmed.strip_prefix('[')?.strip_suffix(']')?;
    let mut items = Vec::new();
    let chars: Vec<char> = inner.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        while i < chars.len() && (chars[i].is_whitespace() || chars[i] == ',') {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        if chars[i] == '#' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        match chars[i] {
            '"' => {
                i += 1;
                let mut s = String::new();
                let mut closed = false;
                while i < chars.len() {
                    if chars[i] == '\\' {
                        i += 1;
                        if i >= chars.len() {
                            return None;
                        }
                        match chars[i] {
                            '"' => s.push('"'),
                            '\\' => s.push('\\'),
                            'n' => s.push('\n'),
                            'r' => s.push('\r'),
                            't' => s.push('\t'),
                            other => s.push(other),
                        }
                        i += 1;
                    } else if chars[i] == '"' {
                        closed = true;
                        i += 1;
                        break;
                    } else {
                        s.push(chars[i]);
                        i += 1;
                    }
                }
                if !closed {
                    return None;
                }
                items.push(s);
            }
            '\'' => {
                i += 1;
                let mut s = String::new();
                let mut closed = false;
                while i < chars.len() {
                    if chars[i] == '\'' {
                        closed = true;
                        i += 1;
                        break;
                    }
                    s.push(chars[i]);
                    i += 1;
                }
                if !closed {
                    return None;
                }
                items.push(s);
            }
            _ => return None,
        }
    }
    Some(items)
}

fn extract_client_id_from_string_slice(items: &[String]) -> Option<String> {
    let idx = items.iter().position(|v| v == "--mcp-stdio")?;
    items.get(idx + 2).cloned()
}

fn parse_toml_key_path(lhs: &str) -> Option<Vec<String>> {
    let fake_header = format!("[{}]", lhs.trim());
    parse_toml_table_header(&fake_header)
}

fn extract_args_from_inline_table(val: &str) -> Option<Vec<String>> {
    let trimmed = val.trim();
    let inner = trimmed.strip_prefix('{')?.strip_suffix('}')?;
    let mut in_double = false;
    let mut in_single = false;
    let mut escaped = false;
    let mut depth = 0usize;
    let mut start = 0usize;
    let mut entries = Vec::new();
    for (idx, ch) in inner.char_indices() {
        if in_double {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_double = false;
            }
        } else if in_single {
            if ch == '\'' {
                in_single = false;
            }
        } else {
            match ch {
                '"' => in_double = true,
                '\'' => in_single = true,
                '[' | '{' => depth += 1,
                ']' | '}' => depth = depth.saturating_sub(1),
                ',' if depth == 0 => {
                    entries.push(inner[start..idx].trim());
                    start = idx + 1;
                }
                _ => {}
            }
        }
    }
    entries.push(inner[start..].trim());
    for entry in entries {
        if let Some((k, v)) = entry.split_once('=') {
            if parse_toml_key_path(k).as_deref() == Some(&["args".to_string()]) {
                return parse_toml_string_array(v);
            }
        }
    }
    None
}

fn toml_bracket_delta(line: &str) -> i32 {
    let mut delta = 0i32;
    let mut in_double = false;
    let mut in_single = false;
    let mut escaped = false;
    for ch in strip_toml_inline_comment(line).chars() {
        if in_double {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_double = false;
            }
        } else if in_single {
            if ch == '\'' {
                in_single = false;
            }
        } else {
            match ch {
                '"' => in_double = true,
                '\'' => in_single = true,
                '[' | '{' => delta += 1,
                ']' | '}' => delta -= 1,
                _ => {}
            }
        }
    }
    delta
}

fn inspect_codex_toml_entry(raw: &str) -> (bool, Option<String>) {
    let mut ml_state = TomlMultiline::None;
    let mut current_table: Vec<String> = Vec::new();
    let mut found = false;
    let mut client_id = None;
    let mut collecting_args: Option<(String, i32)> = None;

    for line in raw.lines() {
        let was_multiline = ml_state != TomlMultiline::None;
        advance_toml_multiline_state(line, &mut ml_state);
        if was_multiline {
            continue;
        }

        if let Some((ref mut buf, ref mut depth)) = collecting_args {
            buf.push('\n');
            buf.push_str(strip_toml_inline_comment(line));
            *depth += toml_bracket_delta(line);
            if *depth <= 0 {
                if let Some(items) = parse_toml_string_array(buf) {
                    client_id = extract_client_id_from_string_slice(&items);
                }
                collecting_args = None;
            }
            continue;
        }

        if let Some(segments) = parse_toml_table_header(line) {
            current_table = segments;
            if current_table.len() == 2
                && current_table[0] == "mcp_servers"
                && current_table[1] == "shellbeam"
            {
                found = true;
            }
            continue;
        }

        let trimmed = strip_toml_inline_comment(line).trim();
        let Some((lhs, rhs)) = trimmed.split_once('=') else {
            continue;
        };
        let Some(key_segs) = parse_toml_key_path(lhs) else {
            continue;
        };
        let mut full_key = current_table.clone();
        full_key.extend(key_segs);

        if full_key.len() == 2 && full_key[0] == "mcp_servers" && full_key[1] == "shellbeam" {
            found = true;
            if let Some(items) = extract_args_from_inline_table(rhs) {
                client_id = extract_client_id_from_string_slice(&items);
            }
        } else if full_key.len() == 3
            && full_key[0] == "mcp_servers"
            && full_key[1] == "shellbeam"
            && full_key[2] == "args"
        {
            found = true;
            let rhs_trim = rhs.trim();
            let depth = toml_bracket_delta(rhs_trim);
            if depth <= 0 {
                if let Some(items) = parse_toml_string_array(rhs_trim) {
                    client_id = extract_client_id_from_string_slice(&items);
                }
            } else {
                collecting_args = Some((rhs_trim.to_string(), depth));
            }
        }
    }
    (found, client_id)
}

/// Check the installed credential before extending an existing authorization.
/// Never include the raw token in detection results, IPC or errors.
pub fn configured_credentials(agent_id: &str) -> Option<(String, Option<String>)> {
    let spec = find_agent(agent_id)?;
    let raw = fs::read_to_string(resolve_config_path(agent_id)?).ok()?;
    let (_, id) = inspect_entry(&raw, spec.mcp_format);
    Some((id?, token_hash_from_config(&raw, spec.mcp_format)))
}

fn token_hash_from_config(raw: &str, format: McpConfigFormat) -> Option<String> {
    let token = match format {
        McpConfigFormat::CodexToml => {
            let mut in_env = false;
            let mut state = TomlMultiline::None;
            let mut token = None;
            for line in raw.lines() {
                let multiline = state != TomlMultiline::None;
                advance_toml_multiline_state(line, &mut state);
                if multiline {
                    continue;
                }
                if let Some(path) = parse_toml_table_header(line) {
                    in_env = path == ["mcp_servers", "shellbeam", "env"];
                } else if in_env {
                    let Some((key, value)) = strip_toml_inline_comment(line).split_once('=') else {
                        continue;
                    };
                    if parse_toml_key_path(key.trim())? == ["SHELLBEAM_MCP_TOKEN"] {
                        let value = value.trim();
                        token = Some(
                            value
                                .strip_prefix('\'')
                                .and_then(|v| v.strip_suffix('\''))
                                .unwrap_or_else(|| value.trim_matches('"'))
                                .to_owned(),
                        );
                    }
                }
            }
            token?
        }
        _ => {
            let root: Value = serde_json::from_str(raw).ok()?;
            let env = if format == McpConfigFormat::OpenCodeJson {
                &root["mcp"]["shellbeam"]["environment"]
            } else {
                &root["mcpServers"]["shellbeam"]["env"]
            };
            env["SHELLBEAM_MCP_TOKEN"].as_str()?.to_owned()
        }
    };
    Some(crate::mcp::policy::digest(token))
}

/// Captures a snapshot of the agent's existing config bytes (or `None` if it does not exist yet)
/// so a failed persistence step can cleanly restore the prior file contents.
pub fn snapshot_mcp_config(agent_id: &str) -> Result<Option<(PathBuf, Vec<u8>)>, String> {
    let path = resolve_config_path(agent_id)
        .ok_or_else(|| format!("CONFIG_PATH_UNAVAILABLE: {agent_id}"))?;
    match fs::read(&path) {
        Ok(bytes) => Ok(Some((path, bytes))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("READ_CONFIG_FAILED: {e}")),
    }
}

/// Restores a previously captured config snapshot after a failed save.
pub fn restore_mcp_config(
    agent_id: &str,
    snapshot: Option<&(PathBuf, Vec<u8>)>,
    written_client_id: &str,
) -> Result<(), String> {
    if let Some((path, bytes)) = snapshot {
        write_atomic_preserving_mode(path, bytes)
    } else {
        let _ = uninstall_mcp_config(agent_id, Some(written_client_id))?;
        Ok(())
    }
}

/// Safely merges ONLY the `shellbeam` MCP server entry into the target agent's config file.
/// Returns the resolved config path written.
pub fn install_mcp_config(
    agent_id: &str,
    command: &str,
    args: &[String],
    token: &str,
) -> Result<String, String> {
    let spec = find_agent(agent_id).ok_or_else(|| format!("UNKNOWN_AGENT: {agent_id}"))?;
    let path = resolve_config_path(agent_id)
        .ok_or_else(|| format!("CONFIG_PATH_UNAVAILABLE: {agent_id}"))?;
    install_mcp_config_at_path(&path, spec.mcp_format, command, args, token)?;
    Ok(path.to_string_lossy().into_owned())
}

fn install_mcp_config_at_path(
    path: &Path,
    format: McpConfigFormat,
    command: &str,
    args: &[String],
    token: &str,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("CREATE_CONFIG_DIR_FAILED: {e}"))?;
    }
    let existing = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("READ_CONFIG_FAILED: {e}")),
    };

    let updated = match format {
        McpConfigFormat::JsonMcpServers | McpConfigFormat::JsonMcpServersStdio => {
            merge_json_mcp_servers(
                &existing,
                command,
                args,
                token,
                format == McpConfigFormat::JsonMcpServersStdio,
            )?
        }
        McpConfigFormat::OpenCodeJson => merge_opencode_json(&existing, command, args, token)?,
        McpConfigFormat::CodexToml => merge_codex_toml(&existing, command, args, token),
    };

    write_atomic_preserving_mode(path, updated.as_bytes())
}

/// Safely removes ONLY the `shellbeam` MCP server entry from the target agent's config file.
/// If `expected_client_id` is `Some`, only removes when the file's entry still references that client.
pub fn uninstall_mcp_config(
    agent_id: &str,
    expected_client_id: Option<&str>,
) -> Result<bool, String> {
    let Some(spec) = find_agent(agent_id) else {
        return Ok(false);
    };
    let Some(path) = resolve_config_path(agent_id) else {
        return Ok(false);
    };
    uninstall_mcp_config_at_path(&path, spec.mcp_format, expected_client_id)
}

fn uninstall_mcp_config_at_path(
    path: &Path,
    format: McpConfigFormat,
    expected_client_id: Option<&str>,
) -> Result<bool, String> {
    let existing = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("READ_CONFIG_FAILED: {e}")),
    };
    if existing.trim().is_empty() {
        return Ok(false);
    }
    if let Some(expected) = expected_client_id {
        let (configured, current_id) = inspect_configured_entry(path, format);
        if !configured || current_id.as_deref() != Some(expected) {
            return Ok(false);
        }
    }

    let (updated, changed) = match format {
        McpConfigFormat::JsonMcpServers | McpConfigFormat::JsonMcpServersStdio => {
            remove_json_key(&existing, "mcpServers")?
        }
        McpConfigFormat::OpenCodeJson => remove_json_key(&existing, "mcp")?,
        McpConfigFormat::CodexToml => remove_codex_toml(&existing),
    };
    if !changed {
        return Ok(false);
    }
    write_atomic_preserving_mode(path, updated.as_bytes())?;
    Ok(true)
}

fn parse_json_object_or_empty(raw: &str) -> Result<Map<String, Value>, String> {
    if raw.trim().is_empty() {
        return Ok(Map::new());
    }
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Object(map)) => Ok(map),
        Ok(_) => Err("INVALID_AGENT_CONFIG: root JSON must be an object".into()),
        Err(e) => Err(format!("INVALID_AGENT_CONFIG: {e}")),
    }
}

fn merge_json_mcp_servers(
    existing: &str,
    command: &str,
    args: &[String],
    token: &str,
    include_stdio_type: bool,
) -> Result<String, String> {
    let mut root = parse_json_object_or_empty(existing)?;
    let servers = match root.get_mut("mcpServers") {
        Some(Value::Object(map)) => map,
        None => {
            root.insert("mcpServers".to_string(), Value::Object(Map::new()));
            root.get_mut("mcpServers")
                .and_then(Value::as_object_mut)
                .ok_or("INVALID_AGENT_CONFIG")?
        }
        Some(_) => return Err("INVALID_AGENT_CONFIG: mcpServers must be an object".into()),
    };

    let mut entry = Map::new();
    if include_stdio_type {
        entry.insert("type".to_string(), json!("stdio"));
    }
    entry.insert("command".to_string(), json!(command));
    entry.insert("args".to_string(), json!(args));
    entry.insert("env".to_string(), json!({ "SHELLBEAM_MCP_TOKEN": token }));
    servers.insert("shellbeam".to_string(), Value::Object(entry));

    let mut out = serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|e| format!("SERIALIZE_CONFIG_FAILED: {e}"))?;
    out.push('\n');
    Ok(out)
}

fn merge_opencode_json(
    existing: &str,
    command: &str,
    args: &[String],
    token: &str,
) -> Result<String, String> {
    let mut root = parse_json_object_or_empty(existing)?;
    let mcp = match root.get_mut("mcp") {
        Some(Value::Object(map)) => map,
        None => {
            root.insert("mcp".to_string(), Value::Object(Map::new()));
            root.get_mut("mcp")
                .and_then(Value::as_object_mut)
                .ok_or("INVALID_AGENT_CONFIG")?
        }
        Some(_) => return Err("INVALID_AGENT_CONFIG: mcp must be an object".into()),
    };

    let mut full_cmd = Vec::with_capacity(1 + args.len());
    full_cmd.push(command.to_string());
    full_cmd.extend(args.iter().cloned());

    mcp.insert(
        "shellbeam".to_string(),
        json!({
            "type": "local",
            "command": full_cmd,
            "environment": { "SHELLBEAM_MCP_TOKEN": token },
            "enabled": true,
        }),
    );

    let mut out = serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|e| format!("SERIALIZE_CONFIG_FAILED: {e}"))?;
    out.push('\n');
    Ok(out)
}

fn remove_json_key(existing: &str, container_key: &str) -> Result<(String, bool), String> {
    let mut root = parse_json_object_or_empty(existing)?;
    let removed = root
        .get_mut(container_key)
        .and_then(Value::as_object_mut)
        .and_then(|map| map.remove("shellbeam"))
        .is_some();
    if !removed {
        return Ok((existing.to_string(), false));
    }
    let mut out = serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|e| format!("SERIALIZE_CONFIG_FAILED: {e}"))?;
    out.push('\n');
    Ok((out, true))
}

fn strip_toml_inline_comment(line: &str) -> &str {
    let mut in_double = false;
    let mut in_single = false;
    let mut escaped = false;
    for (idx, ch) in line.char_indices() {
        if in_double {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_double = false;
            }
        } else if in_single {
            if ch == '\'' {
                in_single = false;
            }
        } else {
            match ch {
                '"' => in_double = true,
                '\'' => in_single = true,
                '#' => return &line[..idx],
                _ => {}
            }
        }
    }
    line
}

fn parse_toml_table_header(line: &str) -> Option<Vec<String>> {
    let trimmed = strip_toml_inline_comment(line).trim();
    if !trimmed.starts_with('[') || !trimmed.ends_with(']') {
        return None;
    }
    let inner = if trimmed.starts_with("[[") && trimmed.ends_with("]]") && trimmed.len() >= 4 {
        trimmed[2..trimmed.len() - 2].trim()
    } else {
        trimmed[1..trimmed.len() - 1].trim()
    };
    if inner.is_empty() {
        return None;
    }
    let mut segments = Vec::new();
    let mut current = String::new();
    let mut in_double = false;
    let mut in_single = false;
    let mut escaped = false;
    let mut saw_token = false;
    for ch in inner.chars() {
        if in_double {
            if escaped {
                current.push(ch);
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_double = false;
                saw_token = true;
            } else {
                current.push(ch);
            }
        } else if in_single {
            if ch == '\'' {
                in_single = false;
                saw_token = true;
            } else {
                current.push(ch);
            }
        } else {
            match ch {
                '"' => {
                    in_double = true;
                    saw_token = true;
                }
                '\'' => {
                    in_single = true;
                    saw_token = true;
                }
                '.' => {
                    let seg = current.trim().to_string();
                    if seg.is_empty() && !saw_token {
                        return None;
                    }
                    segments.push(seg);
                    current.clear();
                    saw_token = false;
                }
                c if c.is_whitespace() => {}
                c => {
                    current.push(c);
                    saw_token = true;
                }
            }
        }
    }
    if in_double || in_single || escaped {
        return None;
    }
    let last = current.trim().to_string();
    if last.is_empty() && !saw_token {
        return None;
    }
    segments.push(last);
    Some(segments)
}

fn is_shellbeam_toml_table(segments: &[String]) -> bool {
    segments.len() >= 2 && segments[0] == "mcp_servers" && segments[1] == "shellbeam"
}

fn strip_codex_shellbeam_sections(existing: &str) -> (String, bool) {
    let mut kept: Vec<&str> = Vec::new();
    let mut ml_state = TomlMultiline::None;
    let mut current_table: Vec<String> = Vec::new();
    let mut skipping_table = false;
    let mut skipping_value_depth: i32 = 0;
    let mut removed = false;

    for line in existing.lines() {
        let was_multiline = ml_state != TomlMultiline::None;
        advance_toml_multiline_state(line, &mut ml_state);

        if was_multiline {
            if !skipping_table && skipping_value_depth == 0 {
                kept.push(line);
            }
            continue;
        }

        if skipping_value_depth > 0 {
            skipping_value_depth = (skipping_value_depth + toml_bracket_delta(line)).max(0);
            continue;
        }

        if let Some(segments) = parse_toml_table_header(line) {
            if is_shellbeam_toml_table(&segments) {
                skipping_table = true;
                current_table = segments;
                removed = true;
                continue;
            }
            skipping_table = false;
            current_table = segments;
            kept.push(line);
            continue;
        }

        if skipping_table {
            continue;
        }

        // Also strip inline-table or dotted-key definitions under `[mcp_servers]` or root,
        // e.g. `[mcp_servers]\nshellbeam = { ... }` or `mcp_servers.shellbeam = { ... }`,
        // so appending `[mcp_servers.shellbeam]` never creates a duplicate-key TOML error.
        let trimmed = strip_toml_inline_comment(line).trim();
        if let Some((lhs, rhs)) = trimmed.split_once('=') {
            if let Some(key_segs) = parse_toml_key_path(lhs) {
                let mut full_key = current_table.clone();
                full_key.extend(key_segs);
                if is_shellbeam_toml_table(&full_key) {
                    removed = true;
                    skipping_value_depth = toml_bracket_delta(rhs).max(0);
                    continue;
                }
            }
        }

        kept.push(line);
    }

    while kept.last().is_some_and(|l| l.trim().is_empty()) {
        kept.pop();
    }
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    (out, removed)
}

fn merge_codex_toml(existing: &str, command: &str, args: &[String], token: &str) -> String {
    let (mut base, _) = strip_codex_shellbeam_sections(existing);
    if !base.is_empty() {
        base.push('\n');
    }
    let cmd_str = serde_json::to_string(command).unwrap_or_else(|_| "\"\"".to_string());
    let args_str = serde_json::to_string(args).unwrap_or_else(|_| "[]".to_string());
    let token_str = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".to_string());
    base.push_str(&format!(
        "[mcp_servers.shellbeam]\ncommand = {cmd_str}\nargs = {args_str}\n\n[mcp_servers.shellbeam.env]\nSHELLBEAM_MCP_TOKEN = {token_str}\n"
    ));
    base
}

fn remove_codex_toml(existing: &str) -> (String, bool) {
    strip_codex_shellbeam_sections(existing)
}

fn resolve_write_target(path: &Path) -> Result<PathBuf, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            fs::canonicalize(path).map_err(|e| format!("RESOLVE_SYMLINK_FAILED: {e}"))
        }
        _ => Ok(path.to_path_buf()),
    }
}

fn write_atomic_preserving_mode(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;

    let target = resolve_write_target(path)?;
    let parent = target.parent().ok_or("INVALID_CONFIG_PATH")?;
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("mcp_config");
    let tmp_path = parent.join(format!(
        ".{file_name}.shellbeam-{}.tmp",
        uuid::Uuid::new_v4().simple()
    ));

    #[cfg(unix)]
    let final_mode = {
        use std::os::unix::fs::PermissionsExt;
        let existing_mode = fs::metadata(&target).ok().map(|m| m.permissions().mode());
        // Always restrict config containing a secret MCP token to owner-only (0600 max).
        let mode = existing_mode.unwrap_or(0o600) & 0o777;
        let safe_mode = mode & 0o600;
        if safe_mode == 0 {
            0o600
        } else {
            safe_mode
        }
    };

    let mut file = {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(final_mode);
        }
        opts.open(&tmp_path)
            .map_err(|e| format!("WRITE_CONFIG_FAILED: {e}"))?
    };

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(e) = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(final_mode)) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("CHMOD_CONFIG_FAILED: {e}"));
        }
    }

    if let Err(e) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("WRITE_CONFIG_FAILED: {e}"));
    }
    drop(file);

    fs::rename(&tmp_path, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("RENAME_CONFIG_FAILED: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "shellbeam-agents-test-{name}-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn installed_grant_checks_the_shellbeam_token_in_each_config_format() {
        let expected = Some(crate::mcp::policy::digest("shared"));
        let codex = merge_codex_toml(
            "[mcp_servers.other.env]\nSHELLBEAM_MCP_TOKEN = \"other\"\n",
            "app",
            &[],
            "shared",
        );
        assert_eq!(
            token_hash_from_config(&codex, McpConfigFormat::CodexToml),
            expected
        );
        let json = r#"{"mcpServers":{"shellbeam":{"env":{"SHELLBEAM_MCP_TOKEN":"shared"}}}}"#;
        assert_eq!(
            token_hash_from_config(json, McpConfigFormat::JsonMcpServers),
            expected
        );
        assert_eq!(
            token_hash_from_config(json, McpConfigFormat::OpenCodeJson),
            None
        );
        let open = r#"{"mcp":{"shellbeam":{"environment":{"SHELLBEAM_MCP_TOKEN":"shared"}}}}"#;
        assert_eq!(
            token_hash_from_config(open, McpConfigFormat::OpenCodeJson),
            expected
        );
    }

    #[test]
    fn merges_and_removes_json_mcp_servers_preserving_siblings() {
        let dir = temp_dir("json");
        let path = dir.join("mcp.json");
        fs::write(
            &path,
            r#"{ "theme": "dark", "mcpServers": { "other": { "command": "foo" } } }"#,
        )
        .unwrap();

        let args = vec![
            "--mcp-stdio".into(),
            "/tmp/endpoint.json".into(),
            "client-123".into(),
        ];
        install_mcp_config_at_path(
            &path,
            McpConfigFormat::JsonMcpServersStdio,
            "/Applications/ShellBeam.app/Contents/MacOS/shellbeam",
            &args,
            "tok-secret",
        )
        .unwrap();

        let parsed: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(parsed["theme"], "dark");
        assert_eq!(parsed["mcpServers"]["other"]["command"], "foo");
        assert_eq!(parsed["mcpServers"]["shellbeam"]["type"], "stdio");
        assert_eq!(
            parsed["mcpServers"]["shellbeam"]["env"]["SHELLBEAM_MCP_TOKEN"],
            "tok-secret"
        );
        assert_eq!(
            inspect_configured_entry(&path, McpConfigFormat::JsonMcpServersStdio),
            (true, Some("client-123".into()))
        );

        // Mismatched expected_client_id does NOT remove a newer entry.
        assert!(!uninstall_mcp_config_at_path(
            &path,
            McpConfigFormat::JsonMcpServersStdio,
            Some("other-client")
        )
        .unwrap());
        assert!(uninstall_mcp_config_at_path(
            &path,
            McpConfigFormat::JsonMcpServersStdio,
            Some("client-123")
        )
        .unwrap());

        let after: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after["mcpServers"]["other"]["command"], "foo");
        assert!(after["mcpServers"].get("shellbeam").is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn handles_empty_zero_byte_json_file_like_antigravity() {
        let dir = temp_dir("empty");
        let path = dir.join("mcp_config.json");
        fs::write(&path, "").unwrap();
        let args = vec!["--mcp-stdio".into(), "/tmp/ep.json".into(), "cid-ag".into()];
        install_mcp_config_at_path(&path, McpConfigFormat::JsonMcpServers, "/app", &args, "tok")
            .unwrap();
        assert_eq!(
            inspect_configured_entry(&path, McpConfigFormat::JsonMcpServers),
            (true, Some("cid-ag".into()))
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn refuses_malformed_json_without_clobbering_file() {
        let dir = temp_dir("badjson");
        let path = dir.join("settings.json");
        fs::write(&path, "{ broken json").unwrap();
        let res =
            install_mcp_config_at_path(&path, McpConfigFormat::JsonMcpServers, "/app", &[], "tok");
        assert!(res.is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "{ broken json");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn merges_and_removes_opencode_mcp_schema() {
        let dir = temp_dir("opencode");
        let path = dir.join("opencode.json");
        fs::write(
            &path,
            r#"{ "$schema": "https://opencode.ai/config.json", "mcp": { "pencil": { "type": "local", "command": ["p"] } } }"#,
        )
        .unwrap();
        let args = vec!["--mcp-stdio".into(), "/tmp/ep.json".into(), "cid-oc".into()];
        install_mcp_config_at_path(&path, McpConfigFormat::OpenCodeJson, "/app", &args, "tok")
            .unwrap();

        let parsed: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(parsed["mcp"]["pencil"]["type"], "local");
        assert_eq!(parsed["mcp"]["shellbeam"]["type"], "local");
        assert_eq!(parsed["mcp"]["shellbeam"]["enabled"], true);
        assert_eq!(
            parsed["mcp"]["shellbeam"]["command"],
            json!(["/app", "--mcp-stdio", "/tmp/ep.json", "cid-oc"])
        );
        assert_eq!(
            parsed["mcp"]["shellbeam"]["environment"]["SHELLBEAM_MCP_TOKEN"],
            "tok"
        );
        assert_eq!(
            inspect_configured_entry(&path, McpConfigFormat::OpenCodeJson),
            (true, Some("cid-oc".into()))
        );

        assert!(
            uninstall_mcp_config_at_path(&path, McpConfigFormat::OpenCodeJson, Some("cid-oc"))
                .unwrap()
        );
        let after: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert!(after["mcp"].get("shellbeam").is_none());
        assert!(after["mcp"].get("pencil").is_some());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn merges_and_removes_codex_toml_preserving_comments_and_other_tables() {
        let dir = temp_dir("codex");
        let path = dir.join("config.toml");
        let initial = "# User Codex config\nmodel = \"gpt-5\"\n\n[mcp_servers.pencil]\ncommand = \"pencil\"\n\n[mcp_servers.shellbeam]\ncommand = \"old\"\nargs = [\"old\"]\n\n[mcp_servers.shellbeam.env]\nSHELLBEAM_MCP_TOKEN = \"oldtok\"\n\n[mcp_servers.other]\ncommand = \"other\"\n";
        fs::write(&path, initial).unwrap();

        let args = vec!["--mcp-stdio".into(), "/tmp/ep.json".into(), "cid-cx".into()];
        install_mcp_config_at_path(
            &path,
            McpConfigFormat::CodexToml,
            "/new/app",
            &args,
            "newtok",
        )
        .unwrap();

        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("# User Codex config"));
        assert!(content.contains("[mcp_servers.pencil]"));
        assert!(content.contains("[mcp_servers.other]"));
        assert!(!content.contains("oldtok"));
        assert!(content.contains("SHELLBEAM_MCP_TOKEN = \"newtok\""));
        assert_eq!(
            inspect_configured_entry(&path, McpConfigFormat::CodexToml),
            (true, Some("cid-cx".into()))
        );

        assert!(
            uninstall_mcp_config_at_path(&path, McpConfigFormat::CodexToml, Some("cid-cx"))
                .unwrap()
        );
        let after = fs::read_to_string(&path).unwrap();
        assert!(after.contains("# User Codex config"));
        assert!(after.contains("[mcp_servers.pencil]"));
        assert!(after.contains("[mcp_servers.other]"));
        assert!(!after.contains("[mcp_servers.shellbeam]"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn preserves_commented_codex_headers_and_replaces_quoted_shellbeam_table() {
        let dir = temp_dir("codex-comments");
        let path = dir.join("config.toml");
        let initial = "[mcp_servers.\"shellbeam\"] # old quoted\ncommand = \"old\"\nargs = [\"old\"]\n\n[mcp_servers.\"shellbeam\".env]\nSHELLBEAM_MCP_TOKEN = \"oldtok\"\n\n[mcp_servers.backup] # Keep this server\ncommand = \"backup-mcp\"\n";
        fs::write(&path, initial).unwrap();

        let args = vec!["--mcp-stdio".into(), "/tmp/ep.json".into(), "cid-q".into()];
        install_mcp_config_at_path(
            &path,
            McpConfigFormat::CodexToml,
            "/new/app",
            &args,
            "tok-q",
        )
        .unwrap();

        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("[mcp_servers.backup] # Keep this server"));
        assert!(content.contains("command = \"backup-mcp\""));
        assert!(!content.contains("oldtok"));
        assert!(!content.contains("[mcp_servers.\"shellbeam\"]"));
        assert!(content.contains("[mcp_servers.shellbeam]"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn uninstall_does_not_delete_replacement_entry_without_client_id() {
        let dir = temp_dir("uninstall-guard");
        let path = dir.join("mcp.json");
        fs::write(
            &path,
            r#"{ "mcpServers": { "shellbeam": { "command": "custom-wrapper", "args": [] } } }"#,
        )
        .unwrap();

        let removed =
            uninstall_mcp_config_at_path(&path, McpConfigFormat::JsonMcpServers, Some("old-cid"))
                .unwrap();
        assert!(!removed);
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("custom-wrapper"));
        let _ = fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn atomic_write_preserves_symlinks_and_restricts_mode() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let dir = temp_dir("symlink");
        let real_path = dir.join("dotfiles-mcp.json");
        let link_path = dir.join("mcp.json");
        fs::write(&real_path, r#"{ "mcpServers": {} }"#).unwrap();
        symlink(&real_path, &link_path).unwrap();

        let args = vec![
            "--mcp-stdio".into(),
            "/tmp/ep.json".into(),
            "cid-sym".into(),
        ];
        install_mcp_config_at_path(
            &link_path,
            McpConfigFormat::JsonMcpServers,
            "/app",
            &args,
            "secret-tok",
        )
        .unwrap();

        assert!(fs::symlink_metadata(&link_path)
            .unwrap()
            .file_type()
            .is_symlink());
        let target_content = fs::read_to_string(&real_path).unwrap();
        assert!(target_content.contains("secret-tok"));
        let mode = fs::metadata(&real_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode & 0o077, 0);
        let _ = fs::remove_dir_all(dir);
    }

    mod wave0_toml_proptests {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            #[test]
            fn c13_multiline_strings_with_fake_headers_are_preserved_byte_for_byte(
                prefix_note in "[a-zA-Z0-9 _.-]{1,20}",
                suffix_note in "[a-zA-Z0-9 _.-]{1,20}",
                client_id in "[a-z0-9-]{4,16}",
            ) {
                let raw = format!(
                    "model = \"gpt-5\"\nprompt = \"\"\"\n{prefix_note}\n[mcp_servers.shellbeam]\n{suffix_note}\n\"\"\"\n\n[other_section]\nkeep = true\n"
                );
                let (found, cid) = inspect_codex_toml_entry(&raw);
                prop_assert!(!found);
                prop_assert_eq!(cid, None);

                let expected_block = format!("{prefix_note}\n[mcp_servers.shellbeam]\n{suffix_note}");
                let args = vec!["--mcp-stdio".into(), "/tmp/ep.json".into(), client_id.clone()];
                let merged = merge_codex_toml(&raw, "/app/shellbeam", &args, "tok-123");
                let merged_keeps_block = merged.contains(&expected_block);
                let merged_keeps_other = merged.contains("[other_section]\nkeep = true");
                prop_assert!(merged_keeps_block);
                prop_assert!(merged_keeps_other);
                let (found_after, cid_after) = inspect_codex_toml_entry(&merged);
                prop_assert!(found_after);
                prop_assert_eq!(cid_after, Some(client_id));

                let (removed, did_remove) = remove_codex_toml(&merged);
                prop_assert!(did_remove);
                let removed_keeps_block = removed.contains(&expected_block);
                let removed_keeps_other = removed.contains("[other_section]\nkeep = true");
                prop_assert!(removed_keeps_block);
                prop_assert!(removed_keeps_other);
            }

            #[test]
            fn c13_single_quoted_args_and_inline_tables_are_parsed_and_replaced_without_duplicates(
                client_id in "[a-z0-9-]{4,16}",
                next_id in "[a-z0-9-]{4,16}",
            ) {
                // Single-quoted TOML literal strings
                let single_quoted = format!(
                    "[mcp_servers.shellbeam]\ncommand = '/app/shellbeam'\nargs = ['--mcp-stdio', '/tmp/ep.json', '{client_id}',]\n"
                );
                let (found, cid) = inspect_codex_toml_entry(&single_quoted);
                prop_assert!(found);
                prop_assert_eq!(cid, Some(client_id.clone()));

                // Inline table under [mcp_servers]
                let inline_table = format!(
                    "[mcp_servers]\nother = {{ command = \"npx\" }}\nshellbeam = {{ command = \"/app\", args = ['--mcp-stdio', '/tmp/ep', '{client_id}'] }}\n"
                );
                let (found_inline, cid_inline) = inspect_codex_toml_entry(&inline_table);
                prop_assert!(found_inline);
                prop_assert_eq!(cid_inline, Some(client_id));

                let args = vec!["--mcp-stdio".into(), "/tmp/ep".into(), next_id.clone()];
                let merged = merge_codex_toml(&inline_table, "/app/new", &args, "tok");
                let keeps_other = merged.contains("other = { command = \"npx\" }");
                let stripped_inline = !merged.contains("shellbeam = {");
                prop_assert!(keeps_other);
                prop_assert!(stripped_inline);
                prop_assert_eq!(merged.matches("[mcp_servers.shellbeam]").count(), 1);
                let (_, cid_merged) = inspect_codex_toml_entry(&merged);
                prop_assert_eq!(cid_merged, Some(next_id));
            }
        }
    }
}
