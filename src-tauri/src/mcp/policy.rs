use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::data::hosts::HostProfile;

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Permissions {
    #[serde(default)]
    pub read_snippets: bool,
    #[serde(default)]
    pub run_snippets: bool,
    #[serde(default)]
    pub inspect: bool,
    pub execute: bool,
    pub read_files: bool,
    pub write_files: bool,
    pub refresh: bool,
    /// Allow local Komari, service/check and ProbeProvider lifecycle mutations.
    /// This never grants a remote API/SSH call; it only updates ShellBeam's
    /// persisted alert metadata and creates an OperationJob audit row.
    #[serde(default)]
    pub manage_alerts: bool,
    #[serde(default)]
    pub record_deployments: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostGrant {
    pub id: String,
    pub identity: String,
    /// None is a legacy grant for the default connection only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connections: Option<Vec<ConnectionGrant>>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConnectionGrant {
    pub id: String,
    pub identity: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SnippetGrant {
    pub id: String,
    pub revision: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Client {
    /// Stable stdio identity. Legacy rows use their grant id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connection_id: Option<String>,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_id: Option<String>,
    pub vault_id: String,
    pub hosts: Vec<HostGrant>,
    #[serde(default)]
    pub snippets: Vec<SnippetGrant>,
    pub permissions: Permissions,
    pub created_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token_hash: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub enabled: bool,
    pub clients: Vec<Client>,
}

pub fn digest(value: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(value.as_ref()))
}

pub fn identity(host: &HostProfile) -> String {
    // Keep identities of legacy/direct profiles stable. Selecting an
    // independently authenticated jump profile changes the authorized route.
    let mut fields = vec![
        serde_json::json!(host.address),
        serde_json::json!(host.port),
        serde_json::json!(host.username),
        serde_json::json!(host.auth_type),
        serde_json::json!(host.password_key_ref),
        serde_json::json!(host.private_key_ref),
        serde_json::json!(host.secret_key_ref),
        serde_json::json!(host.jump_host),
        serde_json::json!(host.jump_port),
        serde_json::json!(host.jump_user),
    ];
    if let Some(id) = &host.jump_host_id {
        fields.push(serde_json::json!(id));
    }
    digest(serde_json::to_vec(&fields).expect("serialize host identity"))
}

impl Client {
    pub fn connection(&self) -> &str {
        self.connection_id.as_deref().unwrap_or(&self.id)
    }

    pub fn public(&self) -> Self {
        let mut client = self.clone();
        client.token_hash = None;
        client
    }

    pub fn authorize_host(&self, host: &HostProfile) -> Result<(), String> {
        let grant = self
            .hosts
            .iter()
            .find(|entry| entry.id == host.id)
            .ok_or("HOST_NOT_AUTHORIZED")?;
        if grant.identity != identity(host) {
            return Err("HOST_CHANGED: re-authorize this server in ShellBeam".into());
        }
        Ok(())
    }

    pub fn allows(&self, tool: &str) -> bool {
        match tool {
            "list_servers"
            | "get_workspace_snapshot"
            | "list_project_deployments"
            | "get_server_inventory"
            | "get_server_probe_state"
            | "get_server_alerts"
            | "get_server_metrics"
            | "get_server_operations"
            | "get_command_result" => true,
            "list_server_connections" => true,
            "list_snippets" | "get_snippet" => self.permissions.read_snippets,
            "run_snippet" => self.permissions.run_snippets,
            "get_server_diagnostics" => self.permissions.inspect,
            "acknowledge_server_alert" | "close_server_alert" => self.permissions.manage_alerts,
            "refresh_server_info" => self.permissions.refresh,
            "run_command" => self.permissions.execute,
            "read_remote_file" | "list_remote_directory" | "stat_remote_path" => {
                self.permissions.read_files
            }
            "write_remote_file" | "upload_file" => self.permissions.write_files,
            "record_project_deployment" => self.permissions.record_deployments,
            _ => false,
        }
    }
}

impl Settings {
    // A fresh grant id prevents old jobs and in-flight rechecks from inheriting a new scope.
    pub fn update_vault(&mut self, connection: &str, mut grant: Client) -> Result<(), String> {
        let existing = self
            .clients
            .iter()
            .find(|c| c.connection() == connection)
            .ok_or("CLIENT_REVOKED")?;
        grant.name.clone_from(&existing.name);
        grant.agent_id.clone_from(&existing.agent_id);
        grant.token_hash.clone_from(&existing.token_hash);
        grant.connection_id = Some(connection.to_owned());
        self.clients
            .retain(|c| c.connection() != connection || c.vault_id != grant.vault_id);
        if self.clients.len() >= 100 {
            return Err("CLIENT_LIMIT_REACHED".into());
        }
        self.clients.push(grant);
        Ok(())
    }
}

pub fn authenticate(settings: &Settings, id: &str, token: &str) -> Result<Vec<Client>, String> {
    if !settings.enabled {
        return Err("MCP_DISABLED".into());
    }
    if token.len() != 64 {
        return Err("UNAUTHORIZED".into());
    }
    let hash = digest(token);
    let client = settings
        .clients
        .iter()
        .find(|client| client.connection() == id)
        .ok_or("UNAUTHORIZED")?;
    let expected = client.token_hash.as_deref().unwrap_or("");
    // Compare fixed-length hashes without an early-exit prefix comparison.
    let difference = expected
        .bytes()
        .zip(hash.bytes())
        .fold(0u8, |v, (a, b)| v | (a ^ b));
    if expected.len() != hash.len() || difference != 0 {
        return Err("UNAUTHORIZED".into());
    }
    Ok(settings
        .clients
        .iter()
        .filter(|c| c.connection() == id && c.token_hash == client.token_hash)
        .cloned()
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_capabilities_are_separate_and_legacy_settings_default_off() {
        let mut client = client();
        for tool in [
            "list_snippets",
            "get_snippet",
            "run_snippet",
            "get_server_diagnostics",
            "list_remote_directory",
            "stat_remote_path",
        ] {
            assert!(!client.allows(tool));
        }
        client.permissions.read_snippets = true;
        assert!(client.allows("list_snippets"));
        assert!(client.allows("get_snippet"));
        assert!(!client.allows("run_snippet"));
        client.permissions.run_snippets = true;
        assert!(client.allows("run_snippet"));
        assert!(!client.allows("run_command"));
        client.permissions.inspect = true;
        assert!(client.allows("get_server_diagnostics"));
        assert!(!client.allows("read_remote_file"));
        client.permissions.read_files = true;
        assert!(client.allows("list_remote_directory"));
        assert!(client.allows("stat_remote_path"));
        assert!(!client.allows("write_remote_file"));
    }

    fn client() -> Client {
        Client {
            connection_id: None,
            id: "a".into(),
            name: "Agent".into(),
            agent_id: None,
            vault_id: "default".into(),
            hosts: vec![],
            snippets: vec![],
            permissions: Permissions::default(),
            created_at: 0,
            token_hash: Some(digest("a".repeat(64))),
        }
    }

    #[test]
    fn disabled_and_wrong_credentials_fail_closed() {
        let mut settings = Settings {
            enabled: false,
            clients: vec![client()],
        };
        assert!(authenticate(&settings, "a", &"a".repeat(64)).is_err());
        settings.enabled = true;
        assert!(authenticate(&settings, "a", &"a".repeat(64)).is_ok());
        assert!(authenticate(&settings, "a", &"b".repeat(64)).is_err());
        assert!(authenticate(&settings, "b", &"a".repeat(64)).is_err());
    }

    #[test]
    fn defaults_are_cached_information_only_and_never_expose_token_hash() {
        let client = client();
        assert!(client.allows("list_servers"));
        assert!(client.allows("get_server_operations"));
        assert!(client.allows("get_server_probe_state"));
        assert!(client.allows("get_server_alerts"));
        assert!(!client.allows("acknowledge_server_alert"));
        assert!(!client.allows("close_server_alert"));
        for tool in [
            "run_command",
            "refresh_server_info",
            "read_remote_file",
            "write_remote_file",
            "upload_file",
            "vault_get_secret",
        ] {
            assert!(!client.allows(tool));
        }
        assert!(serde_json::to_value(client.public())
            .unwrap()
            .get("tokenHash")
            .is_none());
    }

    #[test]
    fn grants_bind_connection_identity_but_allow_label_changes() {
        let mut host: HostProfile = serde_json::from_value(serde_json::json!({
            "id":"h","name":"Dev","address":"192.0.2.1","port":22,"username":"deploy",
            "group":"Development","authType":"password","passwordKeyRef":"secret-a",
            "tags":[],"createdAt":0,"updatedAt":0
        }))
        .unwrap();
        let mut client = client();
        assert!(client.authorize_host(&host).is_err());
        client.hosts.push(HostGrant {
            id: host.id.clone(),
            identity: identity(&host),
            connections: None,
        });
        assert!(client.authorize_host(&host).is_ok());
        host.name = "Renamed".into();
        assert!(client.authorize_host(&host).is_ok());
        host.address = "192.0.2.2".into();
        assert!(client.authorize_host(&host).is_err());
        host.address = "192.0.2.1".into();
        host.password_key_ref = Some("secret-b".into());
        assert!(client.authorize_host(&host).is_err());
    }

    #[test]
    fn file_and_command_permissions_are_distinct() {
        let mut client = client();
        assert!(!client.allows("record_project_deployment"));
        client.permissions.record_deployments = true;
        assert!(client.allows("record_project_deployment"));
        client.permissions.read_files = true;
        assert!(client.allows("read_remote_file"));
        assert!(!client.allows("run_command"));
        assert!(!client.allows("write_remote_file"));
        client.permissions.write_files = true;
        assert!(client.allows("upload_file"));
        assert!(!client.allows("run_command"));
    }

    #[test]
    fn manage_alerts_is_local_lifecycle_capability() {
        let mut client = client();
        client.permissions.manage_alerts = true;
        assert!(client.allows("acknowledge_server_alert"));
        assert!(client.allows("close_server_alert"));
        assert!(!client.allows("run_command"));
    }
}
