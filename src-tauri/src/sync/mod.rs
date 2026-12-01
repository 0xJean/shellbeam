pub mod commands;
pub mod iroh_transport;
pub(crate) mod pairing_crypto;
pub mod peer;
pub mod peer_pairing;
pub mod routes;
mod secret_store;
pub(crate) mod transport;
pub(crate) mod transport_handler;
pub(crate) mod transport_mdns;
pub mod vault_approval;
pub(crate) mod vault_ref;

pub use commands::*;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use crate::storage::{
    data_file_path, read_json_or_default, write_json, FileStamp, SYNC_STATE_FILE,
};

// ── Pending push store (in-memory) ──────────────────────────────────────────
// When macOS cannot connect to Android (inbound TCP blocked), the push payload
// is stored here keyed by target peer_device_id.  Android periodically polls
// macOS via `check_pending_push` / `claim_pending_push` to pick it up.

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PendingPush {
    pub payload: serde_json::Value,
    pub created_at: i64,
    pub include_hosts: bool,
    pub include_snippets: bool,
    pub include_vault: bool,
}

pub(crate) static PENDING_PUSHES: Mutex<Option<HashMap<String, PendingPush>>> = Mutex::new(None);

pub(crate) fn pending_push_store(peer_device_id: &str, push: PendingPush) {
    let mut guard = PENDING_PUSHES.lock().unwrap();
    let map = guard.get_or_insert_with(HashMap::new);
    map.insert(peer_device_id.to_string(), push);
    log::info!("[sync] pending push stored for peer {}", peer_device_id);
}

pub(crate) fn pending_push_check(peer_device_id: &str) -> bool {
    let guard = PENDING_PUSHES.lock().unwrap();
    guard
        .as_ref()
        .map(|m| m.contains_key(peer_device_id))
        .unwrap_or(false)
}

pub(crate) fn pending_push_claim(peer_device_id: &str) -> Option<PendingPush> {
    let mut guard = PENDING_PUSHES.lock().unwrap();
    guard.as_mut().and_then(|m| m.remove(peer_device_id))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncDeviceIdentity {
    pub(crate) device_id: String,
    pub(crate) device_name: String,
    pub(crate) public_key: String,
    pub(crate) created_at: i64,
    pub(crate) last_seen_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChangeRecord {
    pub version: u64,
    pub change_id: String,
    pub(crate) object_type: String,
    pub(crate) object_id: String,
    pub(crate) updated_at: i64,
    pub(crate) updated_by: String,
    pub(crate) checksum: Option<String>,
    pub(crate) deleted: bool,
    pub(crate) summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCursorRecord {
    pub peer_device_id: String,
    pub last_pulled_version: u64,
    pub last_pushed_version: u64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PeerRoute {
    /// Route kind: "lan", "tailnet", or "custom".
    pub kind: String,
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub last_ok_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PeerBridgePermissions {
    #[serde(default)]
    pub allow_ai_cli: bool,
    #[serde(default)]
    pub allow_terminal_view: bool,
    #[serde(default)]
    pub allow_terminal_control: bool,
}

impl PeerBridgePermissions {
    /// Least-privilege permissions used for legacy sync-only peers deserialized on upgrade
    /// and manual-code pairings that have not explicitly enabled desktop companion control.
    pub fn none() -> Self {
        Self {
            allow_ai_cli: false,
            allow_terminal_view: false,
            allow_terminal_control: false,
        }
    }
}

impl Default for PeerBridgePermissions {
    fn default() -> Self {
        Self {
            allow_ai_cli: true,
            allow_terminal_view: true,
            allow_terminal_control: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncTrustedPeer {
    pub peer_device_id: String,
    pub peer_device_name: Option<String>,
    pub verified_at: i64,
    pub last_seen_at: i64,
    pub source: String,
    #[serde(default)]
    pub peer_endpoint: Option<String>,
    #[serde(default)]
    pub routes: Vec<PeerRoute>,
    #[serde(default = "PeerBridgePermissions::none")]
    pub bridge_permissions: PeerBridgePermissions,
    #[serde(default)]
    pub sync_secret: Option<String>,
    #[serde(default)]
    pub pairing_version: u32,
}

/// Before this version the key crossed the network in plaintext, so it cannot be trusted.
pub(crate) const CURRENT_PAIRING_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncPairingSessionRecord {
    pub(crate) session_id: String,
    pub(crate) initiator_device_id: String,
    pub(crate) initiator_device_name: String,
    pub(crate) verification_code: String,
    pub(crate) status: String,
    pub(crate) created_at: i64,
    pub(crate) expires_at: i64,
    pub(crate) verified_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncStateFile {
    pub schema_version: u32,
    pub local_device: Option<SyncDeviceIdentity>,
    pub changes: Vec<SyncChangeRecord>,
    pub cursors: Vec<SyncCursorRecord>,
    pub trusted_peers: Vec<SyncTrustedPeer>,
    pub pairing_sessions: Vec<SyncPairingSessionRecord>,
    pub last_sync_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncInitDeviceRequest {
    pub(crate) device_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncRegisterChangeRequest {
    pub(crate) object_type: String,
    pub(crate) object_id: String,
    pub(crate) updated_by: Option<String>,
    pub(crate) checksum: Option<String>,
    pub(crate) deleted: Option<bool>,
    pub(crate) summary: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncQueryChangesRequest {
    pub(crate) since_version: Option<u64>,
    pub(crate) limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncUpsertCursorRequest {
    pub(crate) peer_device_id: String,
    pub(crate) last_pulled_version: Option<u64>,
    pub(crate) last_pushed_version: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncStartPairingRequest {
    pub(crate) peer_device_name_hint: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncConfirmPairingRequest {
    pub(crate) session_id: String,
    pub(crate) verification_code: String,
    pub(crate) peer_device_id: Option<String>,
    pub(crate) peer_device_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBootstrapResponse {
    schema_version: u32,
    local_device: Option<SyncDeviceIdentity>,
    latest_version: u64,
    change_count: usize,
    cursor_count: usize,
    trusted_peer_count: usize,
    active_pairing_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPairingSessionResponse {
    pub(crate) session_id: String,
    pub(crate) initiator_device_id: String,
    pub(crate) initiator_device_name: String,
    pub(crate) verification_code: String,
    pub(crate) status: String,
    pub(crate) created_at: i64,
    pub(crate) expires_at: i64,
}

static SYNC_STATE_IO_LOCK: Mutex<()> = Mutex::new(());
static SYNC_STATE_CACHE: OnceLock<Mutex<HashMap<PathBuf, (FileStamp, SyncStateFile)>>> =
    OnceLock::new();

fn sync_state_cache() -> &'static Mutex<HashMap<PathBuf, (FileStamp, SyncStateFile)>> {
    SYNC_STATE_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(crate) fn invalidate_sync_state_cache() {
    let _guard = SYNC_STATE_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    sync_state_cache()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clear();
}

pub fn load_sync_state_for_transport(app: &tauri::AppHandle) -> Result<SyncStateFile, String> {
    load_sync_state(app)
}

pub fn save_sync_state_for_transport(
    app: &tauri::AppHandle,
    state: &SyncStateFile,
) -> Result<(), String> {
    save_sync_state(app, state)
}

/// Atomically loads, mutates, and persists `sync_state.json` under `SYNC_STATE_IO_LOCK`
/// so concurrent sync/transport threads cannot clobber peer revocations or permission updates.
pub(crate) fn update_sync_state<T>(
    app: &tauri::AppHandle,
    f: impl FnOnce(&mut SyncStateFile) -> Result<T, String>,
) -> Result<T, String> {
    let _guard = SYNC_STATE_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut state = load_sync_state_unlocked(app)?;
    let out = f(&mut state)?;
    save_sync_state_unlocked(app, &state)?;
    Ok(out)
}

pub(crate) fn load_sync_state(app: &tauri::AppHandle) -> Result<SyncStateFile, String> {
    let _guard = SYNC_STATE_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    load_sync_state_unlocked(app)
}

fn load_sync_state_unlocked(app: &tauri::AppHandle) -> Result<SyncStateFile, String> {
    let path = data_file_path(app, SYNC_STATE_FILE)?;
    let Some(stamp) = FileStamp::from_path(&path) else {
        sync_state_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&path);
        return Ok(SyncStateFile {
            schema_version: 1,
            trusted_peers: vec![],
            pairing_sessions: vec![],
            ..SyncStateFile::default()
        });
    };
    if let Some((cached_stamp, cached_state)) = sync_state_cache()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&path)
    {
        if *cached_stamp == stamp {
            return Ok(cached_state.clone());
        }
    }
    let mut state = read_json_or_default::<SyncStateFile>(&path)?;
    if state.schema_version == 0 {
        state.schema_version = 1;
    }
    state
        .trusted_peers
        .retain(|item| !item.peer_device_id.trim().is_empty());
    for peer in &mut state.trusted_peers {
        if peer.pairing_version < CURRENT_PAIRING_VERSION {
            peer.sync_secret = None;
        }
    }
    if secret_store::hydrate(&mut state) {
        write_json(&path, &secret_store::without_stored_secrets(&state))?;
    }
    if let Some(final_stamp) = FileStamp::from_path(&path) {
        sync_state_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(path, (final_stamp, state.clone()));
    }
    Ok(state)
}

pub(crate) fn save_sync_state(app: &tauri::AppHandle, state: &SyncStateFile) -> Result<(), String> {
    let _guard = SYNC_STATE_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    save_sync_state_unlocked(app, state)
}

fn save_sync_state_unlocked(app: &tauri::AppHandle, state: &SyncStateFile) -> Result<(), String> {
    let path = data_file_path(app, SYNC_STATE_FILE)?;
    let previous: Vec<String> = if let Some(stamp) = FileStamp::from_path(&path) {
        let cached_prev = sync_state_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(&path)
            .filter(|(cached_stamp, _)| *cached_stamp == stamp)
            .map(|(_, cached)| {
                cached
                    .trusted_peers
                    .iter()
                    .map(|peer| peer.peer_device_id.clone())
                    .collect::<Vec<_>>()
            });
        match cached_prev {
            Some(ids) => ids,
            None => read_json_or_default::<SyncStateFile>(&path)?
                .trusted_peers
                .into_iter()
                .map(|peer| peer.peer_device_id)
                .collect(),
        }
    } else {
        Vec::new()
    };
    write_json(&path, &secret_store::persist(state, &previous)?)?;
    if let Some(new_stamp) = FileStamp::from_path(&path) {
        sync_state_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(path, (new_stamp, state.clone()));
    } else {
        sync_state_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&path);
    }
    Ok(())
}
