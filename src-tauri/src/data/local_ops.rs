//! Vault/host-scoped canonical local-rule and endpoint-check observations.
//! Shares the application observation database; revision checks prevent an old
//! renderer snapshot from overwriting a confirmed lifecycle action.
use crate::data::{hosts, operation_jobs};
use crate::storage::{data_file_path, now_unix_ms};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const DB: &str = "workspace_inventory.sqlite3";
const KINDS: &[&str] = &[
    "alert-rules",
    "alert-state",
    "health-checks",
    "health-history",
    "scheduled-tasks",
];
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalOpsDocument {
    pub vault_id: String,
    pub host_id: String,
    pub kind: String,
    pub payload: Value,
    pub revision: i64,
    pub updated_at: i64,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalOpsQuery {
    pub vault_id: String,
    #[serde(default)]
    pub host_id: Option<String>,
    #[serde(default)]
    pub host_ids: Option<Vec<String>>,
    pub kind: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalOpsUpsert {
    pub vault_id: String,
    pub host_id: String,
    pub kind: String,
    pub payload: Value,
    pub expected_revision: i64,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalOpsAlertAction {
    pub vault_id: String,
    pub host_id: String,
    pub rule_id: String,
    pub action: String,
    pub operation_job_id: String,
}
fn initialize(db: &Connection) -> Result<(), String> {
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS local_ops_documents(vault_id TEXT NOT NULL,host_id TEXT NOT NULL,kind TEXT NOT NULL,payload_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(vault_id,host_id,kind));").map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    Ok(())
}
fn open(app: &tauri::AppHandle) -> Result<super::sqlite_pool::PooledConnection, String> {
    let path = data_file_path(app, DB)?;
    super::sqlite_pool::open_pooled(&path, "local_ops", initialize)
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE".to_string())
}
#[cfg(test)]
pub(crate) fn open_database(path: &std::path::Path) -> Result<Connection, String> {
    let db = Connection::open(path).map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    initialize(&db)?;
    Ok(db)
}
fn identity(value: &str) -> Result<(), String> {
    if value.trim().is_empty() || value.len() > 240 || value.chars().any(char::is_control) {
        return Err("LOCAL_OPS_INVALID_SCOPE".into());
    }
    Ok(())
}
fn scope(app: &tauri::AppHandle, vault: &str, host: &str) -> Result<(), String> {
    identity(vault)?;
    identity(host)?;
    if !hosts::load_hosts(app, Some(vault))?
        .iter()
        .any(|row| row.id == host)
    {
        return Err("LOCAL_OPS_HOST_NOT_FOUND".into());
    }
    Ok(())
}
fn object(value: &Value, keys: &[&str], required: &[&str]) -> Result<(), String> {
    let raw = value.as_object().ok_or("LOCAL_OPS_INVALID_DOCUMENT")?;
    if raw.keys().any(|key| !keys.contains(&key.as_str()))
        || required.iter().any(|key| !raw.contains_key(*key))
    {
        return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
    }
    for item in raw.values() {
        if item.is_object() || item.is_array() {
            return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
        }
        if let Some(text) = item.as_str() {
            if text.len() > 2_048 || text.chars().any(char::is_control) {
                return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
            }
        }
    }
    Ok(())
}
fn rows(value: &Value, max: usize) -> Result<&Vec<Value>, String> {
    let rows = value.as_array().ok_or("LOCAL_OPS_INVALID_DOCUMENT")?;
    if rows.len() > max {
        return Err("LOCAL_OPS_DOCUMENT_TOO_LARGE".into());
    }
    Ok(rows)
}
fn own_host(row: &Value, host: &str) -> Result<(), String> {
    if row["hostId"].as_str() != Some(host) {
        return Err("LOCAL_OPS_HOST_MISMATCH".into());
    }
    Ok(())
}
fn enum_field(row: &Value, key: &str, values: &[&str]) -> Result<(), String> {
    if !row[key]
        .as_str()
        .is_some_and(|value| values.contains(&value))
    {
        return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
    }
    Ok(())
}
fn validate_document(kind: &str, payload: &Value, host: &str) -> Result<(), String> {
    if !KINDS.contains(&kind) {
        return Err("LOCAL_OPS_INVALID_KIND".into());
    }
    if serde_json::to_vec(payload)
        .map_err(|_| "LOCAL_OPS_INVALID_DOCUMENT")?
        .len()
        > 1_048_576
    {
        return Err("LOCAL_OPS_DOCUMENT_TOO_LARGE".into());
    }
    match kind {
        "alert-state" => {
            let state = payload.as_object().ok_or("LOCAL_OPS_INVALID_DOCUMENT")?;
            if state
                .keys()
                .any(|key| !["version", "alerts", "evaluations", "audit"].contains(&key.as_str()))
                || payload["version"] != 1
            {
                return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
            }
            for row in rows(&payload["alerts"], 100)? {
                object(
                    row,
                    &[
                        "ruleId",
                        "hostId",
                        "name",
                        "metric",
                        "status",
                        "severity",
                        "openedAt",
                        "updatedAt",
                        "resolvedAt",
                        "value",
                        "source",
                        "transport",
                        "operationJobId",
                    ],
                    &["ruleId", "hostId", "status", "metric", "severity"],
                )?;
                own_host(row, host)?;
                enum_field(
                    row,
                    "status",
                    &["active", "acknowledged", "resolved", "closed"],
                )?;
                enum_field(
                    row,
                    "metric",
                    &[
                        "cpu",
                        "memory",
                        "disk",
                        "service",
                        "health-check",
                        "probe-provider",
                    ],
                )?;
                enum_field(row, "severity", &["info", "warning", "critical"])?;
            }
            for row in rows(&payload["evaluations"], 100)? {
                object(
                    row,
                    &[
                        "ruleId",
                        "sampledAt",
                        "pendingSince",
                        "recoverySince",
                        "state",
                        "value",
                    ],
                    &["ruleId", "sampledAt", "state"],
                )?;
            }
            for row in rows(&payload["audit"], 500)? {
                object(
                    row,
                    &[
                        "id",
                        "ruleId",
                        "hostId",
                        "event",
                        "at",
                        "actor",
                        "status",
                        "name",
                        "severity",
                        "operationJobId",
                    ],
                    &["id", "ruleId", "hostId", "event", "at"],
                )?;
                own_host(row, host)?;
                enum_field(
                    row,
                    "event",
                    &["opened", "reopened", "resolved", "acknowledged", "closed"],
                )?;
            }
        }
        "health-history" => {
            for row in rows(payload, 500)? {
                object(
                    row,
                    &[
                        "checkId",
                        "hostId",
                        "status",
                        "checkedAt",
                        "durationMs",
                        "latencyMs",
                        "transport",
                        "provider",
                        "statusCode",
                        "errorCode",
                        "errorSummary",
                        "nextCheckAt",
                    ],
                    &["checkId", "hostId", "status", "checkedAt", "nextCheckAt"],
                )?;
                own_host(row, host)?;
                enum_field(row, "status", &["passing", "failing", "unknown"])?;
                // Do not permit arbitrary transport output in the diagnostics field.
                if let Some(summary) = row["errorSummary"].as_str() {
                    if ![
                        "invalid-target",
                        "timeout",
                        "jump-unavailable",
                        "auth",
                        "network",
                        "http-status",
                        "command",
                        "unknown",
                    ]
                    .contains(&summary)
                    {
                        return Err("LOCAL_OPS_UNSAFE_DIAGNOSTICS".into());
                    }
                }
            }
        }
        "alert-rules" => {
            for row in rows(payload, 32)? {
                object(
                    row,
                    &[
                        "id",
                        "hostId",
                        "name",
                        "metric",
                        "target",
                        "threshold",
                        "recoveryThreshold",
                        "durationMs",
                        "recoveryDurationMs",
                        "freshnessMs",
                        "severity",
                        "enabled",
                    ],
                    &["id", "hostId", "name", "metric"],
                )?;
                own_host(row, host)?;
                enum_field(
                    row,
                    "metric",
                    &[
                        "cpu",
                        "memory",
                        "disk",
                        "service",
                        "health-check",
                        "probe-provider",
                    ],
                )?;
                if row["metric"] == "probe-provider"
                    && row["target"]
                        .as_str()
                        .is_none_or(|target| target.trim().is_empty())
                {
                    return Err("LOCAL_OPS_INVALID_DOCUMENT".into());
                }
            }
        }
        "health-checks" => {
            for row in rows(payload, 32)? {
                object(
                    row,
                    &[
                        "id",
                        "hostId",
                        "name",
                        "kind",
                        "target",
                        "port",
                        "path",
                        "expectedStatus",
                        "timeoutMs",
                        "intervalMs",
                        "enabled",
                        "alertAfterMs",
                        "recoveryAfterMs",
                    ],
                    &["id", "hostId", "kind", "target"],
                )?;
                own_host(row, host)?;
                enum_field(row, "kind", &["tcp", "http"])?;
            }
        }
        "scheduled-tasks" => {
            for row in rows(payload, 32)? {
                object(
                    row,
                    &[
                        "id",
                        "hostId",
                        "name",
                        "command",
                        "intervalMinutes",
                        "enabled",
                        "lastRunAt",
                        "nextRunAt",
                        "lastStatus",
                        "lastResultSummary",
                        "lastErrorSummary",
                        "createdAt",
                        "updatedAt",
                        "authorizationJobId",
                        "pausedReason",
                    ],
                    &["id", "hostId", "name", "command"],
                )?;
                own_host(row, host)?;
            }
        }
        _ => return Err("LOCAL_OPS_INVALID_KIND".into()),
    }
    Ok(())
}
fn read(
    db: &Connection,
    vault: &str,
    host: &str,
    kind: &str,
) -> Result<Option<LocalOpsDocument>, String> {
    db.query_row("SELECT payload_json,revision,updated_at FROM local_ops_documents WHERE vault_id=?1 AND host_id=?2 AND kind=?3", params![vault,host,kind], |row| {
        let raw: String = row.get(0)?;
        Ok((raw,row.get::<_,i64>(1)?,row.get::<_,i64>(2)?))
    }).optional().map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE".to_owned())?.map(|(raw, revision, updated_at)| Ok(LocalOpsDocument { vault_id: vault.into(),host_id: host.into(),kind: kind.into(),payload: serde_json::from_str(&raw).map_err(|_| "LOCAL_OPS_INVALID_DOCUMENT")?,revision,updated_at })).transpose()
}
fn upsert(db: &mut Connection, request: &LocalOpsUpsert) -> Result<LocalOpsDocument, String> {
    identity(&request.vault_id)?;
    identity(&request.host_id)?;
    validate_document(&request.kind, &request.payload, &request.host_id)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    let revision = read(&tx, &request.vault_id, &request.host_id, &request.kind)?
        .map_or(0, |row| row.revision);
    if request.expected_revision != revision {
        return Err("LOCAL_OPS_REVISION_CONFLICT".into());
    }
    let updated_at = now_unix_ms();
    let revision = revision + 1;
    tx.execute("INSERT INTO local_ops_documents(vault_id,host_id,kind,payload_json,revision,updated_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(vault_id,host_id,kind) DO UPDATE SET payload_json=excluded.payload_json,revision=excluded.revision,updated_at=excluded.updated_at", params![request.vault_id,request.host_id,request.kind,request.payload.to_string(),revision,updated_at]).map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    tx.commit().map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    Ok(LocalOpsDocument {
        vault_id: request.vault_id.clone(),
        host_id: request.host_id.clone(),
        kind: request.kind.clone(),
        payload: request.payload.clone(),
        revision,
        updated_at,
    })
}
fn read_for_hosts(
    db: &Connection,
    vault: &str,
    host_ids: &std::collections::HashSet<String>,
    kind_filter: Option<&str>,
) -> Result<Vec<LocalOpsDocument>, String> {
    if let Some(kind) = kind_filter {
        if !KINDS.contains(&kind) {
            return Err("LOCAL_OPS_INVALID_KIND".into());
        }
    }
    if host_ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut stmt = db
        .prepare("SELECT host_id,kind,payload_json,revision,updated_at FROM local_ops_documents WHERE vault_id=?1 AND (?2 IS NULL OR kind=?2)")
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    let rows = stmt
        .query_map(params![vault, kind_filter], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    let mut result = Vec::new();
    for entry in rows {
        let (host_id, kind, raw, revision, updated_at) =
            entry.map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
        if !host_ids.contains(&host_id) || !KINDS.contains(&kind.as_str()) {
            continue;
        }
        result.push(LocalOpsDocument {
            vault_id: vault.into(),
            host_id,
            kind,
            payload: serde_json::from_str(&raw).map_err(|_| "LOCAL_OPS_INVALID_DOCUMENT")?,
            revision,
            updated_at,
        });
    }
    Ok(result)
}

#[tauri::command]
pub fn local_ops_list(
    app: tauri::AppHandle,
    query: LocalOpsQuery,
) -> Result<Vec<LocalOpsDocument>, String> {
    if let Some(host_ids) = query.host_ids.as_ref() {
        identity(&query.vault_id)?;
        let mut requested = std::collections::HashSet::with_capacity(host_ids.len());
        for host_id in host_ids {
            identity(host_id)?;
            requested.insert(host_id.clone());
        }
        if requested.is_empty() {
            return Ok(Vec::new());
        }
        let vault_hosts: std::collections::HashSet<String> =
            hosts::load_hosts(&app, Some(&query.vault_id))
                .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?
                .into_iter()
                .map(|host| host.id)
                .collect();
        if !requested.iter().all(|id| vault_hosts.contains(id)) {
            return Err("LOCAL_OPS_HOST_NOT_IN_VAULT".into());
        }
        let db = open(&app)?;
        return read_for_hosts(&db, &query.vault_id, &requested, query.kind.as_deref());
    }
    let host_id = query.host_id.as_deref().ok_or("LOCAL_OPS_INVALID_SCOPE")?;
    scope(&app, &query.vault_id, host_id)?;
    let db = open(&app)?;
    if let Some(kind) = query.kind.as_deref() {
        if !KINDS.contains(&kind) {
            return Err("LOCAL_OPS_INVALID_KIND".into());
        }
        return Ok(read(&db, &query.vault_id, host_id, kind)?
            .into_iter()
            .collect());
    }
    let requested = std::collections::HashSet::from([host_id.to_string()]);
    read_for_hosts(&db, &query.vault_id, &requested, None)
}
#[tauri::command]
pub fn local_ops_upsert(
    app: tauri::AppHandle,
    payload: LocalOpsUpsert,
) -> Result<LocalOpsDocument, String> {
    scope(&app, &payload.vault_id, &payload.host_id)?;
    let mut db = open(&app)?;
    upsert(&mut db, &payload)
}
fn validate_action_job(
    job: &operation_jobs::OperationJob,
    request: &LocalOpsAlertAction,
) -> Result<(), String> {
    if job.job_id != request.operation_job_id
        || job.host_id.as_deref() != Some(&request.host_id)
        || job.vault_id.as_deref() != Some(&request.vault_id)
        || job.target != request.rule_id
        || job.action != format!("local-alert.{}", request.action)
        || job.status != "running"
        || job.confirmation_status != "confirmed"
        || !job.confirmation_required
    {
        return Err("LOCAL_OPS_CONFIRMED_JOB_REQUIRED".into());
    }
    Ok(())
}
#[tauri::command]
pub fn local_ops_alert_action(
    app: tauri::AppHandle,
    payload: LocalOpsAlertAction,
) -> Result<LocalOpsDocument, String> {
    scope(&app, &payload.vault_id, &payload.host_id)?;
    identity(&payload.rule_id)?;
    if payload.action != "acknowledge" && payload.action != "close" {
        return Err("LOCAL_OPS_INVALID_ACTION".into());
    }
    let job = operation_jobs::operation_job_get(app.clone(), payload.operation_job_id.clone())?
        .ok_or("LOCAL_OPS_CONFIRMED_JOB_REQUIRED")?;
    let mut db = open(&app)?;
    apply_alert_action_on(&mut db, &payload, &job, now_unix_ms())
}
fn apply_alert_action_on(
    db: &mut Connection,
    payload: &LocalOpsAlertAction,
    job: &operation_jobs::OperationJob,
    now: i64,
) -> Result<LocalOpsDocument, String> {
    validate_action_job(job, payload)?;
    mutate_alert_on(db, payload, None, "local-user", now)
}

/// The authenticated MCP caller must hold its current permission/host grant
/// through this call. This is deliberately not a Tauri command: UI actions
/// continue to require their own confirmed, running OperationJob above.
pub(crate) fn apply_authorized_mcp_alert_action(
    app: &tauri::AppHandle,
    client_id: &str,
    payload: &LocalOpsAlertAction,
    expected_revision: i64,
) -> Result<LocalOpsDocument, String> {
    scope(app, &payload.vault_id, &payload.host_id)?;
    let job = operation_jobs::operation_job_get(app.clone(), payload.operation_job_id.clone())?
        .ok_or("LOCAL_OPS_AUTHORIZED_MCP_JOB_REQUIRED")?;
    let mut db = open(app)?;
    apply_authorized_mcp_alert_action_on(
        &mut db,
        client_id,
        payload,
        &job,
        expected_revision,
        now_unix_ms(),
    )
}

pub(crate) fn apply_authorized_mcp_alert_action_on(
    db: &mut Connection,
    client_id: &str,
    payload: &LocalOpsAlertAction,
    job: &operation_jobs::OperationJob,
    expected_revision: i64,
    now: i64,
) -> Result<LocalOpsDocument, String> {
    identity(client_id)?;
    identity(&payload.rule_id)?;
    let tool = match payload.action.as_str() {
        "acknowledge" => "acknowledge_server_alert",
        "close" => "close_server_alert",
        _ => return Err("LOCAL_OPS_INVALID_ACTION".into()),
    };
    let actor = format!("mcp-client:{client_id}");
    if expected_revision < 0
        || job.job_id != payload.operation_job_id
        || job.host_id.as_deref() != Some(&payload.host_id)
        || job.vault_id.as_deref() != Some(&payload.vault_id)
        || job.source != "mcp"
        || job.actor != actor
        || job.action != format!("mcp.{tool}")
        || job.target != payload.rule_id
        || job.provider != "local-ops"
        || job.transport != "local"
        || job.status != "running"
        || job.confirmation_required
        || job.confirmation_status != "not_required"
        || job.request_id.as_deref().is_none_or(str::is_empty)
    {
        return Err("LOCAL_OPS_AUTHORIZED_MCP_JOB_REQUIRED".into());
    }
    mutate_alert_on(db, payload, Some(expected_revision), &actor, now)
}

fn mutate_alert_on(
    db: &mut Connection,
    payload: &LocalOpsAlertAction,
    expected_revision: Option<i64>,
    actor: &str,
    now: i64,
) -> Result<LocalOpsDocument, String> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    let mut document = read(&tx, &payload.vault_id, &payload.host_id, "alert-state")?
        .ok_or("LOCAL_OPS_ALERT_NOT_FOUND")?;
    if expected_revision.is_some_and(|revision| revision != document.revision) {
        return Err("LOCAL_OPS_REVISION_CONFLICT".into());
    }
    apply_alert_action(&mut document.payload, payload, now, actor)?;
    validate_document("alert-state", &document.payload, &payload.host_id)?;
    document.revision += 1;
    document.updated_at = now;
    tx.execute("UPDATE local_ops_documents SET payload_json=?1,revision=?2,updated_at=?3 WHERE vault_id=?4 AND host_id=?5 AND kind='alert-state'",params![document.payload.to_string(),document.revision,document.updated_at,payload.vault_id,payload.host_id]).map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    tx.commit().map_err(|_| "LOCAL_OPS_DATABASE_UNAVAILABLE")?;
    Ok(document)
}
fn apply_alert_action(
    state: &mut Value,
    request: &LocalOpsAlertAction,
    now: i64,
    actor: &str,
) -> Result<(), String> {
    let alerts = state["alerts"]
        .as_array_mut()
        .ok_or("LOCAL_OPS_INVALID_DOCUMENT")?;
    let alert = alerts
        .iter_mut()
        .find(|row| row["hostId"] == request.host_id && row["ruleId"] == request.rule_id)
        .ok_or("LOCAL_OPS_ALERT_NOT_FOUND")?;
    let status = if request.action == "acknowledge" {
        if alert["status"] != "active" {
            return Ok(());
        }
        "acknowledged"
    } else {
        if alert["status"] == "closed" {
            return Ok(());
        }
        "closed"
    };
    alert["status"] = json!(status);
    alert["updatedAt"] = json!(now);
    alert["operationJobId"] = json!(request.operation_job_id);
    let audit = json!({"id":uuid::Uuid::new_v4().to_string(),"hostId":request.host_id,"ruleId":request.rule_id,"event":status,"status":status,"at":now,"actor":actor,"name":alert["name"],"severity":alert["severity"],"operationJobId":request.operation_job_id});
    let audits = state["audit"]
        .as_array_mut()
        .ok_or("LOCAL_OPS_INVALID_DOCUMENT")?;
    audits.push(audit);
    if audits.len() > 500 {
        audits.drain(..audits.len() - 500);
    }
    Ok(())
}
/// Caller must already enforce MCP client/host grants. The exact vault+host
/// scope is checked again here; commands/configuration never leave this view.
pub fn read_for_mcp(app: &tauri::AppHandle, vault: &str, host: &str) -> Result<Value, String> {
    scope(app, vault, host)?;
    let db = open(app)?;
    let state = read(&db, vault, host, "alert-state")?;
    let history = read(&db, vault, host, "health-history")?;
    Ok(
        json!({"source":"local-ops","revision":state.as_ref().map(|row|row.revision),"alerts":state.as_ref().map(|row| &row.payload["alerts"]).unwrap_or(&Value::Null),"audit":state.as_ref().map(|row| &row.payload["audit"]).unwrap_or(&Value::Null),"healthCheckHistory":history.as_ref().map(|row| &row.payload).unwrap_or(&Value::Null),"updatedAt":state.as_ref().map_or(0,|row|row.updated_at).max(history.as_ref().map_or(0,|row|row.updated_at)),"observedAt":now_unix_ms(),"notice":"Cached observations only. Missing/stale data is unknown; no remote command or credentials are exposed. Local lifecycle writes require alertSource=local-ops, ruleId and this revision as expectedRevision."}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        db
    }
    fn state() -> Value {
        json!({"version":1,"alerts":[{"ruleId":"cpu","hostId":"host","name":"CPU","metric":"cpu","status":"active","severity":"critical","openedAt":1,"updatedAt":1,"resolvedAt":null,"value":99,"source":"ssh-agentless","transport":"proxy-jump"}],"evaluations":[],"audit":[]})
    }
    const PROBE_RULE: &str = "probe:ssh-agentless:hash:metrics";
    fn probe_state() -> Value {
        json!({"version":1,"alerts":[{"ruleId":PROBE_RULE,"hostId":"host","name":"Probe collection unavailable","metric":"probe-provider","status":"active","severity":"warning","openedAt":1,"updatedAt":1,"resolvedAt":null,"value":1,"source":"ssh-agentless","transport":"proxy-jump"}],"evaluations":[{"ruleId":PROBE_RULE,"sampledAt":1,"pendingSince":null,"recoverySince":null,"state":"firing","value":1}],"audit":[{"id":"probe-opened","ruleId":PROBE_RULE,"hostId":"host","event":"opened","at":1,"actor":"local-ops-runtime","status":"active","name":"Probe collection unavailable","severity":"warning"}]})
    }
    struct StoreDirectory(std::path::PathBuf);
    impl Drop for StoreDirectory {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn stored_probe_job(db: &Connection, action: &str) -> operation_jobs::OperationJob {
        operation_jobs::create_on(
            db,
            serde_json::from_value(json!({
                "hostId":"host","vaultId":"vault","hostName":"Fixture",
                "hostAddress":"127.0.0.1","username":"ops","source":"workspace",
                "action":format!("local-alert.{action}"),"target":PROBE_RULE,
                "risk":"low","provider":"local-ops","transport":"proxy-jump",
                "confirmationRequired":true
            }))
            .unwrap(),
        )
        .unwrap()
    }
    fn update_stored_job(
        db: &Connection,
        job: &operation_jobs::OperationJob,
        status: &str,
    ) -> operation_jobs::OperationJob {
        operation_jobs::update_on(
            db,
            serde_json::from_value(json!({
                "jobId":job.job_id,"status":status,"confirmationStatus":"confirmed",
                "confirmedBy":"local-user","resultSummary":"local lifecycle persisted"
            }))
            .unwrap(),
        )
        .unwrap()
    }
    #[test]
    fn probe_rules_require_targets_without_relaxing_payload_allowlists() {
        let rules = json!([{"id":PROBE_RULE,"hostId":"host","name":"Probe unavailable","metric":"probe-provider","target":"ssh-agentless:hash:metrics","threshold":1,"recoveryThreshold":0}]);
        assert!(validate_document("alert-rules", &rules, "host").is_ok());
        for target in [Value::Null, json!(""), json!("   ")] {
            let mut invalid = rules.clone();
            invalid[0]["target"] = target;
            assert!(validate_document("alert-rules", &invalid, "host").is_err());
        }
        let mut unsafe_state = probe_state();
        unsafe_state["alerts"][0]["telemetry"] = json!({"output":"secret"});
        assert!(validate_document("alert-state", &unsafe_state, "host").is_err());
        assert!(validate_document("alert-state", &probe_state(), "other-host").is_err());
    }
    #[test]
    fn probe_lifecycle_reopens_sqlite_with_confirmed_canonical_job_links_and_cas() {
        let directory = StoreDirectory(std::env::temp_dir().join(format!(
            "shellbeam-probe-lifecycle-{}",
            uuid::Uuid::new_v4()
        )));
        std::fs::create_dir(&directory.0).unwrap();
        let state_path = directory.0.join("observations.sqlite3");
        let jobs_path = directory.0.join("operations.sqlite3");
        let original = LocalOpsUpsert {
            vault_id: "vault".into(),
            host_id: "host".into(),
            kind: "alert-state".into(),
            payload: probe_state(),
            expected_revision: 0,
        };
        {
            let mut db = Connection::open(&state_path).unwrap();
            initialize(&db).unwrap();
            upsert(&mut db, &original).unwrap();
            let other = LocalOpsUpsert {
                vault_id: "other-vault".into(),
                ..original.clone()
            };
            upsert(&mut db, &other).unwrap();
        }
        let mut db = Connection::open(&state_path).unwrap();
        initialize(&db).unwrap();
        assert_eq!(
            read(&db, "vault", "host", "alert-state")
                .unwrap()
                .unwrap()
                .payload,
            original.payload
        );
        let jobs = operation_jobs::open_database(&jobs_path).unwrap();
        let pending = stored_probe_job(&jobs, "acknowledge");
        let mut action = LocalOpsAlertAction {
            vault_id: "vault".into(),
            host_id: "host".into(),
            rule_id: PROBE_RULE.into(),
            action: "acknowledge".into(),
            operation_job_id: pending.job_id.clone(),
        };
        assert!(apply_alert_action_on(&mut db, &action, &pending, 2).is_err());
        let ack = update_stored_job(&jobs, &pending, "running");
        let mut mismatched = action.clone();
        mismatched.operation_job_id = "another-job".into();
        assert!(apply_alert_action_on(&mut db, &mismatched, &ack, 2).is_err());
        mismatched = action.clone();
        mismatched.vault_id = "other-vault".into();
        assert!(apply_alert_action_on(&mut db, &mismatched, &ack, 2).is_err());
        mismatched = action.clone();
        mismatched.rule_id = "probe:ssh-agentless:hash:inventory".into();
        assert!(apply_alert_action_on(&mut db, &mismatched, &ack, 2).is_err());
        let acked = apply_alert_action_on(&mut db, &action, &ack, 2).unwrap();
        assert_eq!(acked.revision, 2);
        assert_eq!(acked.payload["alerts"][0]["operationJobId"], ack.job_id);
        update_stored_job(&jobs, &ack, "completed");
        let close = stored_probe_job(&jobs, "close");
        let close = update_stored_job(&jobs, &close, "running");
        action.action = "close".into();
        action.operation_job_id = close.job_id.clone();
        let closed = apply_alert_action_on(&mut db, &action, &close, 3).unwrap();
        assert_eq!(closed.revision, 3);
        update_stored_job(&jobs, &close, "completed");
        let stale = LocalOpsUpsert {
            expected_revision: 1,
            ..original.clone()
        };
        assert!(upsert(&mut db, &stale)
            .unwrap_err()
            .contains("REVISION_CONFLICT"));
        drop(jobs);
        drop(db);
        let db = Connection::open(&state_path).unwrap();
        initialize(&db).unwrap();
        let restored = read(&db, "vault", "host", "alert-state").unwrap().unwrap();
        assert_eq!(restored.revision, 3);
        assert_eq!(restored.payload, closed.payload);
        let alert = &restored.payload["alerts"][0];
        assert_eq!(alert["metric"], "probe-provider");
        assert_eq!(alert["status"], "closed");
        assert_eq!(alert["source"], "ssh-agentless");
        assert_eq!(alert["transport"], "proxy-jump");
        assert_eq!(alert["operationJobId"], close.job_id);
        let audits = restored.payload["audit"].as_array().unwrap();
        assert_eq!(audits.len(), 3);
        assert_eq!(audits[1]["event"], "acknowledged");
        assert_eq!(audits[1]["operationJobId"], ack.job_id);
        assert_eq!(audits[2]["event"], "closed");
        assert_eq!(audits[2]["operationJobId"], close.job_id);
        assert_eq!(
            read(&db, "other-vault", "host", "alert-state")
                .unwrap()
                .unwrap()
                .payload,
            original.payload
        );
        assert!(read(&db, "vault", "other-host", "alert-state")
            .unwrap()
            .is_none());
        let jobs = operation_jobs::open_database(&jobs_path).unwrap();
        for job in [&ack, &close] {
            let restored = operation_jobs::get_on(&jobs, &job.job_id).unwrap().unwrap();
            assert_eq!(restored.status, "completed");
            assert_eq!(restored.confirmation_status, "confirmed");
            assert_eq!(restored.vault_id.as_deref(), Some("vault"));
            assert_eq!(restored.host_id.as_deref(), Some("host"));
            assert_eq!(restored.target, PROBE_RULE);
            assert_eq!(restored.transport, "proxy-jump");
        }
    }
    #[test]
    fn scopes_documents_and_rejects_stale_writes() {
        let mut db = db();
        let request = LocalOpsUpsert {
            vault_id: "vault".into(),
            host_id: "host".into(),
            kind: "alert-state".into(),
            payload: state(),
            expected_revision: 0,
        };
        assert_eq!(upsert(&mut db, &request).unwrap().revision, 1);
        assert!(upsert(&mut db, &request)
            .unwrap_err()
            .contains("REVISION_CONFLICT"));
        assert!(read(&db, "other", "host", "alert-state").unwrap().is_none());
        assert!(read(&db, "vault", "other", "alert-state")
            .unwrap()
            .is_none());
    }
    #[test]
    fn rejects_unknown_sensitive_fields_cross_host_rows_and_raw_output() {
        let mut payload = state();
        payload["alerts"][0]["password"] = json!("secret");
        assert!(validate_document("alert-state", &payload, "host").is_err());
        assert!(validate_document("alert-state", &state(), "other").is_err());
        let history = json!([{"hostId":"host","checkId":"check","status":"unknown","checkedAt":1,"nextCheckAt":2,"errorSummary":"token=secret"}]);
        assert!(validate_document("health-history", &history, "host").is_err());
    }
    #[test]
    fn confirmed_actions_keep_immutable_job_links_and_are_idempotent() {
        let mut state = state();
        let request = LocalOpsAlertAction {
            vault_id: "vault".into(),
            host_id: "host".into(),
            rule_id: "cpu".into(),
            action: "acknowledge".into(),
            operation_job_id: "job".into(),
        };
        apply_alert_action(&mut state, &request, 2, "local-user").unwrap();
        apply_alert_action(&mut state, &request, 3, "local-user").unwrap();
        assert_eq!(state["alerts"][0]["status"], "acknowledged");
        assert_eq!(state["audit"].as_array().unwrap().len(), 1);
        assert_eq!(state["audit"][0]["operationJobId"], "job");
        assert!(validate_document("alert-state", &state, "host").is_ok());
    }
    #[test]
    fn lifecycle_mutations_require_a_matching_confirmed_canonical_job() {
        let mut job: operation_jobs::OperationJob = serde_json::from_value(json!({
            "jobId":"job","auditId":"audit","hostId":"host","vaultId":"vault","source":"workspace","actor":"local-user","action":"local-alert.close","target":"cpu","risk":"low","provider":"local-ops","transport":"direct","status":"running","confirmationRequired":true,"confirmationStatus":"confirmed","queuedAt":1,"updatedAt":2
        })).unwrap();
        let request = LocalOpsAlertAction {
            vault_id: "vault".into(),
            host_id: "host".into(),
            rule_id: "cpu".into(),
            action: "close".into(),
            operation_job_id: "job".into(),
        };
        assert!(validate_action_job(&job, &request).is_ok());
        job.vault_id = Some("other".into());
        assert!(validate_action_job(&job, &request).is_err());
        job.vault_id = Some("vault".into());
        job.confirmation_status = "pending".into();
        assert!(validate_action_job(&job, &request).is_err());
        job.confirmation_status = "confirmed".into();
        job.target = "another-rule".into();
        assert!(validate_action_job(&job, &request).is_err());
        job.target = "cpu".into();
        job.status = "completed".into();
        assert!(validate_action_job(&job, &request).is_err());
    }

    #[test]
    fn authorized_mcp_mutation_keeps_ui_confirmation_strict_and_validates_job_scope_and_revision() {
        let mut db = db();
        upsert(
            &mut db,
            &LocalOpsUpsert {
                vault_id: "vault".into(),
                host_id: "host".into(),
                kind: "alert-state".into(),
                payload: probe_state(),
                expected_revision: 0,
            },
        )
        .unwrap();
        let jobs = operation_jobs::open_database(std::path::Path::new(":memory:")).unwrap();
        let queued = operation_jobs::create_on(&jobs, serde_json::from_value(json!({
            "hostId":"host","vaultId":"vault","source":"mcp","actor":"mcp-client:client",
            "action":"mcp.acknowledge_server_alert","target":PROBE_RULE,"risk":"low",
            "provider":"local-ops","transport":"local","confirmationRequired":false,"requestId":"request"
        })).unwrap()).unwrap();
        let request = LocalOpsAlertAction {
            vault_id: "vault".into(),
            host_id: "host".into(),
            rule_id: PROBE_RULE.into(),
            action: "acknowledge".into(),
            operation_job_id: queued.job_id.clone(),
        };
        assert!(
            apply_authorized_mcp_alert_action_on(&mut db, "client", &request, &queued, 1, 2)
                .is_err()
        );
        let running = operation_jobs::update_on(
            &jobs,
            serde_json::from_value(json!({"jobId":queued.job_id,"status":"running"})).unwrap(),
        )
        .unwrap();
        assert!(validate_action_job(&running, &request).is_err());
        for (field, value) in [
            ("source", json!("workspace")),
            ("actor", json!("mcp-client:another")),
            ("hostId", json!("other-host")),
            ("vaultId", json!("other-vault")),
            ("target", json!("probe:ssh-agentless:hash:inventory")),
            ("action", json!("mcp.close_server_alert")),
            ("status", json!("cancelled")),
            ("confirmationRequired", json!(true)),
            ("confirmationStatus", json!("confirmed")),
            ("requestId", Value::Null),
        ] {
            let mut invalid = serde_json::to_value(&running).unwrap();
            invalid[field] = value;
            let invalid = serde_json::from_value(invalid).unwrap();
            assert!(apply_authorized_mcp_alert_action_on(
                &mut db, "client", &request, &invalid, 1, 2
            )
            .is_err());
        }
        assert!(
            apply_authorized_mcp_alert_action_on(&mut db, "client", &request, &running, 0, 2)
                .unwrap_err()
                .contains("REVISION_CONFLICT")
        );
        assert_eq!(
            read(&db, "vault", "host", "alert-state")
                .unwrap()
                .unwrap()
                .revision,
            1
        );
        let updated =
            apply_authorized_mcp_alert_action_on(&mut db, "client", &request, &running, 1, 2)
                .unwrap();
        assert_eq!(updated.revision, 2);
        assert_eq!(updated.payload["audit"][1]["actor"], "mcp-client:client");
        assert_eq!(
            updated.payload["alerts"][0]["operationJobId"],
            running.job_id
        );
    }

    mod wave4_state_machine {
        use super::*;
        use proptest::prelude::*;
        use proptest_state_machine::{prop_state_machine, ReferenceStateMachine, StateMachineTest};

        #[derive(Clone, Debug)]
        enum Transition {
            UpsertValid(u32),
            UpsertStale(i64, u32),
            MutateAlertValid(&'static str),
            MutateAlertStale(&'static str, i64),
        }

        #[derive(Clone, Debug)]
        struct RefState {
            revision: i64,
            alert_status: &'static str,
        }

        impl ReferenceStateMachine for RefState {
            type State = Self;
            type Transition = Transition;

            fn init_state() -> BoxedStrategy<Self::State> {
                Just(RefState {
                    revision: 0,
                    alert_status: "none",
                })
                .boxed()
            }

            fn transitions(state: &Self::State) -> BoxedStrategy<Self::Transition> {
                let rev = state.revision;
                let stale_rev = if rev == 0 { 1 } else { rev - 1 };
                if state.alert_status == "none" {
                    prop_oneof![
                        3 => (1u32..500u32).prop_map(Transition::UpsertValid),
                        1 => (1u32..500u32).prop_map(move |v| Transition::UpsertStale(stale_rev, v)),
                    ]
                    .boxed()
                } else {
                    prop_oneof![
                        2 => (1u32..500u32).prop_map(Transition::UpsertValid),
                        1 => (1u32..500u32).prop_map(move |v| Transition::UpsertStale(stale_rev, v)),
                        2 => prop_oneof![Just("acknowledge"), Just("close")]
                            .prop_map(Transition::MutateAlertValid),
                        1 => prop_oneof![Just("acknowledge"), Just("close")]
                            .prop_map(move |a| Transition::MutateAlertStale(a, stale_rev)),
                    ]
                    .boxed()
                }
            }

            fn preconditions(state: &Self::State, transition: &Self::Transition) -> bool {
                match transition {
                    Transition::UpsertValid(_) => true,
                    Transition::UpsertStale(bad_rev, _) => *bad_rev != state.revision,
                    Transition::MutateAlertValid(_) => state.alert_status != "none",
                    Transition::MutateAlertStale(_, bad_rev) => {
                        state.alert_status != "none" && *bad_rev != state.revision
                    }
                }
            }

            fn apply(mut state: Self::State, transition: &Self::Transition) -> Self::State {
                match transition {
                    Transition::UpsertValid(_) => {
                        state.revision += 1;
                        state.alert_status = "active";
                    }
                    Transition::UpsertStale(_, _) | Transition::MutateAlertStale(_, _) => {}
                    Transition::MutateAlertValid(action) => {
                        if state.alert_status != "none" {
                            state.revision += 1;
                            if *action == "acknowledge" {
                                if state.alert_status == "active" {
                                    state.alert_status = "acknowledged";
                                }
                            } else {
                                state.alert_status = "closed";
                            }
                        }
                    }
                }
                state
            }
        }

        struct LocalOpsSut {
            db: Connection,
            seq: i64,
        }

        fn alert_state_payload(tick: u32) -> Value {
            json!({
                "version": 1,
                "alerts": [{
                    "ruleId": "rule-cpu",
                    "hostId": "host-1",
                    "name": "High CPU",
                    "severity": "critical",
                    "status": "active",
                    "metric": "cpu",
                    "value": tick as f64,
                    "openedAt": 1000,
                    "updatedAt": 1000 + tick as i64
                }],
                "evaluations": [],
                "audit": []
            })
        }

        impl StateMachineTest for LocalOpsSut {
            type SystemUnderTest = Self;
            type Reference = RefState;

            fn init_test(
                _ref_state: &<Self::Reference as ReferenceStateMachine>::State,
            ) -> Self::SystemUnderTest {
                let db = Connection::open_in_memory().unwrap();
                initialize(&db).unwrap();
                LocalOpsSut { db, seq: 1 }
            }

            fn apply(
                mut state: Self::SystemUnderTest,
                ref_state: &<Self::Reference as ReferenceStateMachine>::State,
                transition: <Self::Reference as ReferenceStateMachine>::Transition,
            ) -> Self::SystemUnderTest {
                state.seq += 1;
                match transition {
                    Transition::UpsertValid(tick) => {
                        let expected = ref_state.revision - 1;
                        let doc = upsert(
                            &mut state.db,
                            &LocalOpsUpsert {
                                vault_id: "vault-1".into(),
                                host_id: "host-1".into(),
                                kind: "alert-state".into(),
                                payload: alert_state_payload(tick),
                                expected_revision: expected,
                            },
                        )
                        .expect("valid expected_revision must advance revision by +1");
                        assert_eq!(doc.revision, ref_state.revision);
                    }
                    Transition::UpsertStale(bad_rev, tick) => {
                        let err = upsert(
                            &mut state.db,
                            &LocalOpsUpsert {
                                vault_id: "vault-1".into(),
                                host_id: "host-1".into(),
                                kind: "alert-state".into(),
                                payload: alert_state_payload(tick),
                                expected_revision: bad_rev,
                            },
                        )
                        .unwrap_err();
                        assert!(err.contains("REVISION_CONFLICT"));
                    }
                    Transition::MutateAlertValid(action) => {
                        let expected = ref_state.revision - 1;
                        let doc = mutate_alert_on(
                            &mut state.db,
                            &LocalOpsAlertAction {
                                vault_id: "vault-1".into(),
                                host_id: "host-1".into(),
                                rule_id: "rule-cpu".into(),
                                action: action.into(),
                                operation_job_id: format!("job-{}", state.seq),
                            },
                            Some(expected),
                            "tester",
                            2000 + state.seq,
                        )
                        .expect("valid alert action must advance revision by +1");
                        assert_eq!(doc.revision, ref_state.revision);
                        assert_eq!(doc.payload["alerts"][0]["status"], ref_state.alert_status);
                    }
                    Transition::MutateAlertStale(action, bad_rev) => {
                        let err = mutate_alert_on(
                            &mut state.db,
                            &LocalOpsAlertAction {
                                vault_id: "vault-1".into(),
                                host_id: "host-1".into(),
                                rule_id: "rule-cpu".into(),
                                action: action.into(),
                                operation_job_id: format!("job-{}", state.seq),
                            },
                            Some(bad_rev),
                            "tester",
                            2000 + state.seq,
                        )
                        .unwrap_err();
                        assert!(err.contains("REVISION_CONFLICT"));
                    }
                }
                state
            }

            fn check_invariants(
                state: &Self::SystemUnderTest,
                ref_state: &<Self::Reference as ReferenceStateMachine>::State,
            ) {
                let stored = read(&state.db, "vault-1", "host-1", "alert-state").unwrap();
                if ref_state.revision == 0 {
                    assert!(stored.is_none());
                } else {
                    let doc = stored.expect("document must exist once created");
                    assert_eq!(doc.revision, ref_state.revision);
                    assert_eq!(doc.payload["alerts"][0]["status"], ref_state.alert_status);
                }
            }
        }

        prop_state_machine! {
            #![proptest_config(ProptestConfig::with_cases(48))]

            #[test]
            fn local_ops_cas_state_machine_matches_reference(sequential 1..20 => LocalOpsSut);
        }
    }
}
