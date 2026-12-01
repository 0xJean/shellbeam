use super::transport::{Connection, Endpoint, Route};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const IDLE_TTL: Duration = Duration::from_secs(90);
const MAX_IDLE_PER_KEY: usize = 2;
const MAX_TOTAL_IDLE: usize = 16;

/// Deterministic step backoff for non-blocking SSH I/O loops.
/// Resets immediately on activity so active sessions stay sub-millisecond
/// responsive while idle loops cut CPU wakeups by 10x–25x.
#[derive(Debug, Clone, Copy)]
pub(crate) struct AdaptiveBackoff {
    steps_ms: &'static [u64],
    index: usize,
}

impl AdaptiveBackoff {
    pub(crate) const fn new(steps_ms: &'static [u64]) -> Self {
        Self { steps_ms, index: 0 }
    }

    pub(crate) fn reset(&mut self) {
        self.index = 0;
    }

    pub(crate) fn next_delay(&mut self) -> Duration {
        let ms = self.steps_ms[self.index];
        if self.index + 1 < self.steps_ms.len() {
            self.index += 1;
        }
        Duration::from_millis(ms)
    }
}

/// Cryptographic digest identifying a complete SSH route (vault, target, jump,
/// and credential material) without retaining plaintext secrets in memory.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PoolKey {
    digest: [u8; 32],
    vault_id: Option<String>,
}

fn hash_str(hasher: &mut Sha256, value: &str) {
    hasher.update((value.len() as u64).to_le_bytes());
    hasher.update(value.as_bytes());
}

fn hash_endpoint(hasher: &mut Sha256, endpoint: &Endpoint) {
    hash_str(hasher, &endpoint.host);
    hasher.update(endpoint.port.to_le_bytes());
    hash_str(hasher, &endpoint.username);
    hash_str(hasher, &endpoint.auth_type);
    hash_str(hasher, &endpoint.secret);
    match endpoint.passphrase.as_deref() {
        Some(passphrase) => {
            hasher.update([1u8]);
            hash_str(hasher, passphrase);
        }
        None => hasher.update([0u8]),
    }
}

impl PoolKey {
    pub fn from_route(route: &Route) -> Self {
        let mut hasher = Sha256::new();
        hasher.update(b"shellbeam-ssh-pool-key-v1");
        let normalized_vault = route
            .vault_id
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string);
        match normalized_vault.as_deref() {
            Some(vid) => {
                hasher.update([1u8]);
                hash_str(&mut hasher, vid);
            }
            None => hasher.update([0u8]),
        }
        hash_endpoint(&mut hasher, &route.target);
        match route.jump.as_ref() {
            Some(jump) => {
                hasher.update([1u8]);
                hash_endpoint(&mut hasher, jump);
            }
            None => hasher.update([0u8]),
        }
        Self {
            digest: hasher.finalize().into(),
            vault_id: normalized_vault,
        }
    }
}

struct PooledEntry {
    connection: Connection,
    vault_generation: u64,
    last_used: Instant,
}

#[derive(Default)]
struct PoolInner {
    entries: HashMap<PoolKey, VecDeque<PooledEntry>>,
    total: usize,
}

impl PoolInner {
    fn prune_expired(&mut self, now: Instant) {
        let mut removed = 0usize;
        self.entries.retain(|_, queue| {
            let before = queue.len();
            queue.retain(|entry| now.saturating_duration_since(entry.last_used) <= IDLE_TTL);
            removed += before - queue.len();
            !queue.is_empty()
        });
        self.total = self.total.saturating_sub(removed);
    }

    fn evict_oldest_one(&mut self) {
        let oldest_key = self
            .entries
            .iter()
            .filter_map(|(key, queue)| queue.front().map(|entry| (key.clone(), entry.last_used)))
            .min_by_key(|(_, ts)| *ts)
            .map(|(key, _)| key);
        if let Some(key) = oldest_key {
            if let Some(queue) = self.entries.get_mut(&key) {
                if queue.pop_front().is_some() {
                    self.total = self.total.saturating_sub(1);
                }
                if queue.is_empty() {
                    self.entries.remove(&key);
                }
            }
        }
    }
}

/// Thread-safe idle SSH connection pool keyed by hashed route + credentials,
/// gated on `VaultState::session_generation` so locking or deleting a vault
/// immediately invalidates all pooled sessions for that vault.
#[derive(Clone, Default)]
pub struct SshSessionPool {
    inner: Arc<Mutex<PoolInner>>,
}

impl SshSessionPool {
    pub fn take(&self, key: &PoolKey, vault_generation: u64) -> Option<Connection> {
        let now = Instant::now();
        let inner = &mut *self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.prune_expired(now);
        let mut popped = 0usize;
        let mut chosen = None;
        let remove_empty = if let Some(queue) = inner.entries.get_mut(key) {
            while let Some(entry) = queue.pop_back() {
                popped += 1;
                if entry.vault_generation == vault_generation
                    && entry.connection.session.authenticated()
                {
                    entry.connection.session.set_blocking(true);
                    chosen = Some(entry.connection);
                    break;
                }
            }
            queue.is_empty()
        } else {
            return None;
        };
        inner.total = inner.total.saturating_sub(popped);
        if remove_empty {
            inner.entries.remove(key);
        }
        chosen
    }

    pub fn put(&self, key: PoolKey, connection: Connection, vault_generation: u64) {
        if !connection.session.authenticated() {
            return;
        }
        connection.session.set_blocking(true);
        let now = Instant::now();
        let inner = &mut *self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.prune_expired(now);
        while inner.total >= MAX_TOTAL_IDLE {
            inner.evict_oldest_one();
        }
        let mut dropped = 0usize;
        {
            let queue = inner.entries.entry(key).or_default();
            while queue.len() >= MAX_IDLE_PER_KEY {
                if queue.pop_front().is_some() {
                    dropped += 1;
                }
            }
            queue.push_back(PooledEntry {
                connection,
                vault_generation,
                last_used: now,
            });
        }
        inner.total = inner.total.saturating_sub(dropped) + 1;
    }

    /// Evict all pooled sessions scoped to `vault_id` (and unscoped legacy
    /// sessions when locking the default Personal vault).
    pub fn evict_vault(&self, vault_id: &str) {
        let is_default = vault_id == crate::vaults_meta::DEFAULT_VAULT_ID;
        let mut inner = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut removed = 0usize;
        inner.entries.retain(|key, queue| {
            let matches = match key.vault_id.as_deref() {
                Some(vid) => vid == vault_id,
                None => is_default,
            };
            if matches {
                removed += queue.len();
                false
            } else {
                true
            }
        });
        inner.total = inner.total.saturating_sub(removed);
    }

    pub fn clear(&self) {
        let mut inner = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        inner.entries.clear();
        inner.total = 0;
    }

    #[cfg(test)]
    pub fn idle_len(&self) -> usize {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .total
    }

    pub fn lease(
        &self,
        key: PoolKey,
        connection: Connection,
        vault_generation: u64,
    ) -> PooledSshLease {
        PooledSshLease {
            pool: self.clone(),
            key,
            vault_generation,
            connection: Some(connection),
        }
    }
}

/// RAII guard that returns an authenticated `Connection` back to `SshSessionPool` on drop.
pub struct PooledSshLease {
    pool: SshSessionPool,
    key: PoolKey,
    vault_generation: u64,
    connection: Option<Connection>,
}

impl Drop for PooledSshLease {
    fn drop(&mut self) {
        if let Some(connection) = self.connection.take() {
            self.pool
                .put(self.key.clone(), connection, self.vault_generation);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_route(vault_id: Option<&str>, secret: &str) -> Route {
        Route {
            target: Endpoint {
                host: "10.0.0.5".into(),
                port: 22,
                username: "ops".into(),
                auth_type: "password".into(),
                secret: secret.into(),
                passphrase: None,
            },
            jump: None,
            vault_id: vault_id.map(str::to_string),
        }
    }

    #[test]
    fn adaptive_backoff_ramps_monotonically_and_resets_immediately() {
        const STEPS: &[u64] = &[2, 4, 8, 16, 25];
        let mut backoff = AdaptiveBackoff::new(STEPS);
        assert_eq!(backoff.next_delay(), Duration::from_millis(2));
        assert_eq!(backoff.next_delay(), Duration::from_millis(4));
        assert_eq!(backoff.next_delay(), Duration::from_millis(8));
        assert_eq!(backoff.next_delay(), Duration::from_millis(16));
        assert_eq!(backoff.next_delay(), Duration::from_millis(25));
        assert_eq!(backoff.next_delay(), Duration::from_millis(25));
        backoff.reset();
        assert_eq!(backoff.next_delay(), Duration::from_millis(2));
    }

    #[test]
    fn pool_key_isolates_vaults_credentials_and_jump_hosts() {
        let k_personal = PoolKey::from_route(&sample_route(Some("personal"), "secret-a"));
        let k_work = PoolKey::from_route(&sample_route(Some("work"), "secret-a"));
        let k_diff_secret = PoolKey::from_route(&sample_route(Some("personal"), "secret-b"));
        let mut route_with_jump = sample_route(Some("personal"), "secret-a");
        route_with_jump.jump = Some(route_with_jump.target.clone());
        let k_jump = PoolKey::from_route(&route_with_jump);

        assert_ne!(k_personal, k_work);
        assert_ne!(k_personal, k_diff_secret);
        assert_ne!(k_personal, k_jump);
        assert_eq!(
            k_personal,
            PoolKey::from_route(&sample_route(Some("personal"), "secret-a"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn real_ssh_session_pool_reuses_and_evicts_on_vault_generation_or_lock() {
        let Some(target) = super::super::test_fixture::server() else {
            return;
        };
        let route = Route {
            target: target.endpoint.clone(),
            jump: None,
            vault_id: Some("work".into()),
        };
        let key = PoolKey::from_route(&route);
        let pool = SshSessionPool::default();

        let conn = super::super::transport::connect_with_verifier(
            &route,
            &mut super::super::test_fixture::trusted(&[&target]),
        )
        .unwrap();
        pool.put(key.clone(), conn, 7);
        assert_eq!(pool.idle_len(), 1);

        // Wrong vault generation must never reuse the pooled session.
        assert!(pool.take(&key, 8).is_none());
        assert_eq!(pool.idle_len(), 0);

        // Matching vault generation reuses the live connection cleanly.
        let conn2 = super::super::transport::connect_with_verifier(
            &route,
            &mut super::super::test_fixture::trusted(&[&target]),
        )
        .unwrap();
        pool.put(key.clone(), conn2, 8);
        let reused = pool.take(&key, 8).expect("should reuse warm session");
        assert!(reused.session.authenticated());
        pool.put(key.clone(), reused, 8);
        assert_eq!(pool.idle_len(), 1);

        // Locking/evicting the vault drops the pooled connection immediately.
        pool.evict_vault("work");
        assert_eq!(pool.idle_len(), 0);
        assert!(pool.take(&key, 8).is_none());
    }
}
