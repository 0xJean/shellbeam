//! Request handler for the sync transport protocol.
//! Extracted from transport.rs to keep files under 500 lines.

use serde::Serialize;
use std::collections::HashSet;
use tauri::{Emitter, Manager};

use super::routes::parse_host_port;
use super::transport::{parse_sync_secret, sync_request_peer_encrypted};
use super::vault_approval::{
    authorize_export, authorize_import, VAULT_EXPORT_DENIED, VAULT_IMPORT_DENIED,
};
use super::vault_ref::{resolve_vault_param, VAULT_PARAM};
use super::{SyncChangeRecord, SyncCursorRecord, SyncTrustedPeer};
use crate::storage::now_unix_ms;

/// Verifies that a peer-supplied reverse-pull endpoint belongs to that trusted peer's
/// registered endpoint or routes, preventing SSRF against arbitrary internal/external hosts.
pub(crate) fn validate_peer_pull_endpoint(
    peer: &SyncTrustedPeer,
    requested_endpoint: &str,
) -> Result<String, String> {
    let trimmed = requested_endpoint.trim();
    let (req_host, req_port) = parse_host_port(trimmed).ok_or_else(|| {
        "SYNC_INVALID_ENDPOINT: pull endpoint must be host:port or iroh://".to_string()
    })?;
    let req_host_lower = req_host.to_ascii_lowercase();

    let mut allowed: Vec<(String, u16)> = Vec::new();
    if let Some(ep) = peer.peer_endpoint.as_deref() {
        if let Some((h, p)) = parse_host_port(ep) {
            allowed.push((h.to_ascii_lowercase(), p));
        }
    }
    for route in &peer.routes {
        let candidate = if route.kind == "iroh" {
            route.host.clone()
        } else if route.host.contains(':') && !route.host.starts_with('[') {
            format!("[{}]:{}", route.host, route.port)
        } else {
            format!("{}:{}", route.host, route.port)
        };
        if let Some((h, p)) = parse_host_port(&candidate) {
            allowed.push((h.to_ascii_lowercase(), p));
        }
    }
    if allowed
        .iter()
        .any(|(h, p)| *h == req_host_lower && *p == req_port)
    {
        Ok(trimmed.to_string())
    } else {
        Err("SYNC_ENDPOINT_NOT_REGISTERED: pull endpoint does not belong to trusted peer".into())
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "ok")]
pub(crate) enum SyncResponse {
    #[serde(rename = "true")]
    Ok { data: serde_json::Value },
    #[serde(rename = "false")]
    Err { error: String },
}

pub(crate) fn handle_request(
    app: &tauri::AppHandle,
    method: &str,
    params: Option<serde_json::Value>,
    peer_device_id: &str,
) -> Result<serde_json::Value, String> {
    match method {
        "get_bootstrap" => {
            let bootstrap = super::sync_get_bootstrap(app.clone()).map_err(|e| e.to_string())?;
            Ok(serde_json::to_value(bootstrap).map_err(|e| e.to_string())?)
        }
        "query_changes" => {
            let since_version = params
                .as_ref()
                .and_then(|p| p.get("since_version").and_then(|v| v.as_u64()));
            let limit = params
                .as_ref()
                .and_then(|p| p.get("limit").and_then(|v| v.as_u64().map(|u| u as usize)));
            let state = super::load_sync_state_for_transport(app)?;
            let since = since_version.unwrap_or(0);
            let lim = limit.unwrap_or(200).min(2000);
            let mut items: Vec<SyncChangeRecord> = state
                .changes
                .into_iter()
                .filter(|c| c.version > since)
                .collect();
            items.sort_by_key(|c| c.version);
            if items.len() > lim {
                items.truncate(lim);
            }
            Ok(serde_json::to_value(items).map_err(|e| e.to_string())?)
        }
        "push_changes" => {
            let params = params.ok_or("params required")?;
            let changes: Vec<SyncChangeRecord> = serde_json::from_value(
                params
                    .get("changes")
                    .cloned()
                    .unwrap_or(serde_json::json!([])),
            )
            .map_err(|e| format!("Invalid changes: {e}"))?;
            let applied = super::update_sync_state(app, |state| {
                let existing_ids: HashSet<String> =
                    state.changes.iter().map(|c| c.change_id.clone()).collect();
                let mut applied = 0u64;
                let next_version = state.changes.iter().map(|c| c.version).max().unwrap_or(0) + 1;
                let mut v = next_version;
                for mut rec in changes {
                    if existing_ids.contains(&rec.change_id) {
                        continue;
                    }
                    rec.version = v;
                    v += 1;
                    state.changes.push(rec);
                    applied += 1;
                }
                state.last_sync_at = Some(now_unix_ms());
                if let Some(p) = state
                    .trusted_peers
                    .iter_mut()
                    .find(|p| p.peer_device_id == peer_device_id)
                {
                    p.last_seen_at = now_unix_ms();
                }
                Ok(applied)
            })?;
            Ok(serde_json::json!({ "applied": applied }))
        }
        "upsert_cursor" => {
            let params = params.ok_or("params required")?;
            let last_pulled_version = params.get("last_pulled_version").and_then(|v| v.as_u64());
            let last_pushed_version = params.get("last_pushed_version").and_then(|v| v.as_u64());
            let peer = peer_device_id;
            let cursor = super::update_sync_state(app, |state| {
                let now = now_unix_ms();
                let mut cursor = state
                    .cursors
                    .iter()
                    .find(|c| c.peer_device_id == peer)
                    .cloned()
                    .unwrap_or(SyncCursorRecord {
                        peer_device_id: peer.to_string(),
                        last_pulled_version: 0,
                        last_pushed_version: 0,
                        updated_at: now,
                    });
                if let Some(v) = last_pulled_version {
                    cursor.last_pulled_version = v;
                }
                if let Some(v) = last_pushed_version {
                    cursor.last_pushed_version = v;
                }
                cursor.updated_at = now;
                if let Some(ex) = state
                    .cursors
                    .iter_mut()
                    .find(|c| c.peer_device_id == cursor.peer_device_id)
                {
                    *ex = cursor.clone();
                } else {
                    state.cursors.push(cursor.clone());
                }
                state.last_sync_at = Some(now);
                Ok(cursor)
            })?;
            Ok(serde_json::to_value(cursor).map_err(|e| e.to_string())?)
        }
        "get_full_backup" => {
            let inc_hosts = params
                .as_ref()
                .and_then(|p| p.get("includeHosts"))
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let inc_snippets = params
                .as_ref()
                .and_then(|p| p.get("includeSnippets"))
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let inc_vault = params
                .as_ref()
                .and_then(|p| p.get("includeVault"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            // Serve from the vault the requester named; never create one here.
            let vault_id = resolve_vault_param(app, params.as_ref(), false)?;
            if inc_vault && !authorize_export(app, peer_device_id, &vault_id) {
                return Err(VAULT_EXPORT_DENIED.to_string());
            }

            let payload = crate::data::backup::backup_create_in_memory(
                app,
                Some(&vault_id),
                inc_hosts,
                inc_snippets,
                false,
                false,
                false,
            )
            .map_err(|e| format!("create backup: {e}"))?;
            let mut result = serde_json::to_value(&payload).map_err(|e| e.to_string())?;

            if inc_vault {
                let vault_state: tauri::State<'_, crate::vault::VaultState> = app.state();
                match crate::vault::vault_export_decrypted_secrets(
                    app,
                    &vault_state,
                    Some(&vault_id),
                ) {
                    Ok(secrets) if !secrets.is_empty() => {
                        result["decryptedSecrets"] =
                            serde_json::to_value(&secrets).map_err(|e| e.to_string())?;
                        log::info!(
                            "[sync] get_full_backup: serving {} secrets + backup to peer",
                            secrets.len()
                        );
                    }
                    Ok(_) => log::info!("[sync] get_full_backup: vault requested but no secrets"),
                    Err(e) => log::warn!(
                        "[sync] get_full_backup: vault export failed ({}), skipping secrets",
                        e
                    ),
                }
            } else {
                log::info!(
                    "[sync] get_full_backup: serving backup of vault {} to peer (no secrets)",
                    vault_id
                );
            }
            Ok(result)
        }
        "push_full_backup" => {
            let params = params.ok_or("params required")?;
            let decrypted_secrets: Option<std::collections::HashMap<String, String>> = params
                .get("decryptedSecrets")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            let vault_id = resolve_vault_param(app, Some(&params), true)?;
            if decrypted_secrets
                .as_ref()
                .is_some_and(|secrets| !secrets.is_empty())
                && !authorize_import(app, peer_device_id, &vault_id)
            {
                return Err(VAULT_IMPORT_DENIED.to_string());
            }
            let backup: crate::data::backup::BackupPayload =
                serde_json::from_value(params).map_err(|e| format!("parse backup payload: {e}"))?;
            let result = crate::data::backup::backup_restore_in_memory(
                app,
                &backup,
                Some(&vault_id),
                true,
                true,
                false,
                false,
                false,
            )
            .map_err(|e| format!("restore backup: {e}"))?;

            let mut vault_restored = false;
            if let Some(secrets) = &decrypted_secrets {
                if !secrets.is_empty() {
                    let vault_state: tauri::State<'_, crate::vault::VaultState> = app.state();
                    match crate::vault::vault_import_decrypted_secrets(
                        app,
                        &vault_state,
                        secrets,
                        Some(&vault_id),
                    ) {
                        Ok(count) => {
                            log::info!("[sync] push_full_backup: imported {} vault secrets", count);
                            vault_restored = true;
                        }
                        Err(e) => log::warn!(
                            "[sync] push_full_backup: vault import failed ({}), skipping",
                            e
                        ),
                    }
                }
            }
            log::info!(
                "[sync] push_full_backup: restored into vault {}: {} hosts, {} snippets, vault={}",
                vault_id,
                result.hosts_restored,
                result.snippets_restored,
                vault_restored
            );
            let _ = app.emit(
                "sync-data-changed",
                serde_json::json!({ "vaultId": vault_id }),
            );
            Ok(serde_json::to_value(result).map_err(|e| e.to_string())?)
        }
        "notify_pull" => {
            let params = params.ok_or("params required")?;
            let pull_endpoint = params
                .get("endpoint")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let inc_hosts = params
                .get("includeHosts")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let inc_snippets = params
                .get("includeSnippets")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let inc_vault = params
                .get("includeVault")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if pull_endpoint.is_empty() {
                return Err("endpoint is required".to_string());
            }
            log::info!("[sync] notify_pull: peer {} asks us to pull from {} (hosts={}, snippets={}, vault={})",
                peer_device_id, pull_endpoint, inc_hosts, inc_snippets, inc_vault);

            let state = super::load_sync_state_for_transport(app)?;
            let trusted_peer = state
                .trusted_peers
                .iter()
                .find(|p| p.peer_device_id == peer_device_id)
                .ok_or_else(|| "Trusted peer not found".to_string())?;
            let validated_endpoint = validate_peer_pull_endpoint(trusted_peer, &pull_endpoint)?;
            let enc_key = parse_sync_secret(&trusted_peer.sync_secret);

            // Pass the pusher's vault ref back unchanged so it serves from its
            // own vault; resolve (and create if needed) our target after the
            // fetch succeeds, so a failed pull leaves no empty vault behind.
            let mut request = serde_json::json!({ "includeHosts": inc_hosts, "includeSnippets": inc_snippets, "includeVault": inc_vault });
            if let Some(vault_ref) = params.get(VAULT_PARAM) {
                request[VAULT_PARAM] = vault_ref.clone();
            }
            let data = sync_request_peer_encrypted(
                &validated_endpoint,
                "get_full_backup",
                request,
                enc_key.as_ref(),
            )
            .map_err(|e| format!("reverse-pull from {validated_endpoint}: {e}"))?;
            let vault_id = resolve_vault_param(app, Some(&params), true)?;

            let decrypted_secrets: Option<std::collections::HashMap<String, String>> = data
                .get("decryptedSecrets")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            if inc_vault
                && decrypted_secrets
                    .as_ref()
                    .is_some_and(|secrets| !secrets.is_empty())
                && !authorize_import(app, peer_device_id, &vault_id)
            {
                return Err(VAULT_IMPORT_DENIED.to_string());
            }
            let backup: crate::data::backup::BackupPayload = serde_json::from_value(data)
                .map_err(|e| format!("parse reverse-pull response: {e}"))?;
            let result = crate::data::backup::backup_restore_in_memory(
                app,
                &backup,
                Some(&vault_id),
                inc_hosts,
                inc_snippets,
                false,
                false,
                false,
            )
            .map_err(|e| format!("restore reverse-pull backup: {e}"))?;

            let mut vault_restored = false;
            if inc_vault {
                if let Some(secrets) = &decrypted_secrets {
                    if !secrets.is_empty() {
                        let vault_state: tauri::State<'_, crate::vault::VaultState> = app.state();
                        match crate::vault::vault_import_decrypted_secrets(
                            app,
                            &vault_state,
                            secrets,
                            Some(&vault_id),
                        ) {
                            Ok(count) => {
                                log::info!("[sync] notify_pull: imported {} vault secrets", count);
                                vault_restored = true;
                            }
                            Err(e) => log::warn!(
                                "[sync] notify_pull: vault import failed ({}), skipping",
                                e
                            ),
                        }
                    }
                }
            }
            log::info!(
                "[sync] notify_pull: restored into vault {}: {} hosts, {} snippets, vault={}",
                vault_id,
                result.hosts_restored,
                result.snippets_restored,
                vault_restored
            );
            let _ = app.emit(
                "sync-data-changed",
                serde_json::json!({ "vaultId": vault_id }),
            );
            Ok(serde_json::to_value(result).map_err(|e| e.to_string())?)
        }
        "check_pending_push" => {
            let requester_device_id = peer_device_id;
            let has_pending = super::pending_push_check(requester_device_id);
            log::info!(
                "[sync] check_pending_push from {}: has_pending={}",
                requester_device_id,
                has_pending
            );
            Ok(serde_json::json!({ "hasPending": has_pending }))
        }
        "claim_pending_push" => {
            let requester_device_id = peer_device_id;
            match super::pending_push_claim(requester_device_id) {
                Some(pending) => {
                    log::info!("[sync] claim_pending_push from {}: delivering pending push payload (created_at={})",
                        requester_device_id, pending.created_at);
                    // Return the full backup payload to the requester so they can restore locally
                    Ok(serde_json::json!({
                        "claimed": true,
                        "backup": pending.payload,
                        "includeHosts": pending.include_hosts,
                        "includeSnippets": pending.include_snippets,
                        "includeVault": pending.include_vault,
                    }))
                }
                None => {
                    log::info!(
                        "[sync] claim_pending_push from {}: no pending push",
                        requester_device_id
                    );
                    Ok(serde_json::json!({ "claimed": false }))
                }
            }
        }
        _ => Err(format!("Unknown method: {}", method)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::{PeerBridgePermissions, PeerRoute};
    use proptest::prelude::*;

    fn peer_with(endpoint: Option<&str>, routes: Vec<PeerRoute>) -> SyncTrustedPeer {
        SyncTrustedPeer {
            peer_device_id: "peer-1".into(),
            peer_device_name: Some("Phone".into()),
            verified_at: 1,
            last_seen_at: 1,
            source: "manual".into(),
            peer_endpoint: endpoint.map(String::from),
            routes,
            sync_secret: None,
            pairing_version: 2,
            bridge_permissions: PeerBridgePermissions::default(),
        }
    }

    proptest! {
        #[test]
        fn c6_notify_pull_rejects_unregistered_ssrf_endpoints(
            a in 1u8..255,
            b in 0u8..255,
            c in 0u8..255,
            d in 1u8..255,
            port in 1024u16..65000,
        ) {
            prop_assume!(!(a == 192 && b == 168 && c == 1 && d == 50 && port == 9123));
            prop_assume!(!(a == 100 && b == 64 && c == 0 && d == 5 && port == 9123));
            let peer = peer_with(
                Some("192.168.1.50:9123"),
                vec![PeerRoute {
                    kind: "tailnet".into(),
                    host: "100.64.0.5".into(),
                    port: 9123,
                    label: None,
                    last_ok_at: None,
                }],
            );
            let attacker = format!("{a}.{b}.{c}.{d}:{port}");
            prop_assert!(validate_peer_pull_endpoint(&peer, &attacker).is_err());
            prop_assert!(validate_peer_pull_endpoint(&peer, "169.254.169.254:80").is_err());
            prop_assert!(validate_peer_pull_endpoint(&peer, "127.0.0.1:6379").is_err());

            // Registered endpoints succeed
            prop_assert_eq!(
                validate_peer_pull_endpoint(&peer, "192.168.1.50:9123").unwrap(),
                "192.168.1.50:9123"
            );
            prop_assert_eq!(
                validate_peer_pull_endpoint(&peer, "100.64.0.5:9123").unwrap(),
                "100.64.0.5:9123"
            );
        }
    }
}
