import { invoke } from '@tauri-apps/api/core'

export type LocalOpsDocumentKind = 'alert-rules' | 'alert-state' | 'health-checks' | 'health-history' | 'scheduled-tasks'
export interface LocalOpsDocument { vaultId: string; hostId: string; kind: LocalOpsDocumentKind; payload: unknown; revision: number; updatedAt: number }
interface Adapter { readCache: (vaultId: string, hostId: string) => unknown | null; writeCache: (vaultId: string, hostId: string, payload: unknown) => void }
const adapters = new Map<LocalOpsDocumentKind, Adapter>()
const revisions = new Map<string, number>()
const appliedRevisions = new Map<string, number>()
const authorityVersions = new Map<string, number>()
const hydrated = new Set<string>()
const queues = new Map<string, Promise<void>>()
const errors = new Map<string, string>()
const hydrations = new Map<string, Promise<void>>()
export const LOCAL_OPS_PERSISTENCE_EVENT = 'shellbeam:local-ops-persistence'
export function hasNativeLocalOps() { return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window }
function scope(vaultId: string, hostId: string) { return JSON.stringify([vaultId, hostId]) }
function key(vaultId: string, hostId: string, kind: LocalOpsDocumentKind) { return JSON.stringify([vaultId, hostId, kind]) }
function emit() { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_OPS_PERSISTENCE_EVENT)) }
export function registerLocalOpsAdapter(kind: LocalOpsDocumentKind, adapter: Adapter) { adapters.set(kind, adapter) }
export function localOpsPersistenceError(vaultId: string | undefined, hostId: string) {
  return [...adapters.keys()].map((kind) => errors.get(key(vaultId || '', hostId, kind))).find(Boolean) ?? null
}
export function isLocalOpsHydrated(vaultId: string, hostId: string) { return !hasNativeLocalOps() || hydrated.has(scope(vaultId, hostId)) }
export function applyLocalOpsDocument(row: LocalOpsDocument, silent = false) {
  const id = key(row.vaultId, row.hostId, row.kind)
  if (row.revision < (appliedRevisions.get(id) ?? 0)) return
  if (row.revision !== appliedRevisions.get(id)) {
    adapters.get(row.kind)?.writeCache(row.vaultId, row.hostId, row.payload)
    appliedRevisions.set(id, row.revision)
    if (row.revision > (revisions.get(id) ?? 0)) {
      authorityVersions.set(id, (authorityVersions.get(id) ?? 0) + 1)
    }
  }
  revisions.set(id, Math.max(revisions.get(id) ?? 0, row.revision))
  errors.delete(id)
  if (!silent) emit()
}
/** Serialize an authoritative native document mutation (such as `local_ops_alert_action`)
 * on the same per-document queue as `queueLocalOpsDocument`, preventing in-process
 * background scans from racing it into a self-inflicted `REVISION_CONFLICT`. */
export function queueLocalOpsMutation(
  vaultId: string | undefined,
  hostId: string,
  kind: LocalOpsDocumentKind,
  mutate: () => Promise<LocalOpsDocument>,
): Promise<LocalOpsDocument> {
  if (!hasNativeLocalOps()) return mutate()
  const vault = vaultId?.trim() || ''
  const id = key(vault, hostId, kind)
  const previous = queues.get(id) ?? Promise.resolve()
  const operation = previous.catch(() => undefined).then(async () => {
    const row = await mutate()
    if (row.revision > (revisions.get(id) ?? 0)) {
      revisions.set(id, row.revision)
      authorityVersions.set(id, (authorityVersions.get(id) ?? 0) + 1)
      errors.delete(id)
    }
    return row
  })
  const settled = operation.then(() => undefined, () => undefined)
  queues.set(id, settled)
  void settled.finally(() => { if (queues.get(id) === settled) queues.delete(id) })
  return operation
}
/** Mirror a credential-free renderer cache into the canonical scoped DB. A
 * stale renderer is rehydrated and rejected, never silently overwriting an
 * acknowledged/closed lifecycle row from another session. */
export function queueLocalOpsDocument(vaultId: string | undefined, hostId: string, kind: LocalOpsDocumentKind, payload: unknown): Promise<LocalOpsDocument | null> {
  if (!hasNativeLocalOps()) return Promise.resolve(null)
  const vault = vaultId?.trim() || ''
  const id = key(vault, hostId, kind)
  const expectedAuthority = authorityVersions.get(id) ?? 0
  const previous = queues.get(id) ?? Promise.resolve()
  const operation = previous.catch(() => undefined).then(async () => {
    if (!vault) throw new Error('LOCAL_OPS_VAULT_REQUIRED')
    if ((authorityVersions.get(id) ?? 0) !== expectedAuthority) return null
    if ((revisions.get(id) ?? 0) > (appliedRevisions.get(id) ?? 0)) return null
    if (!revisions.has(id)) {
      const rows = await invoke<LocalOpsDocument[]>('local_ops_list', { query: { vaultId: vault, hostId, kind } })
      const existing = rows.find((row) => row.vaultId === vault && row.hostId === hostId && row.kind === kind)
      if (existing) { applyLocalOpsDocument(existing); throw new Error('LOCAL_OPS_RELOAD_REQUIRED') }
      revisions.set(id, 0)
      appliedRevisions.set(id, 0)
    }
    try {
      const row = await invoke<LocalOpsDocument>('local_ops_upsert', { payload: { vaultId: vault, hostId, kind, payload, expectedRevision: revisions.get(id) ?? 0 } })
      // This write originated from the current cache, so keep live sustain
      // timers rather than hydrating the same document back into the renderer.
      revisions.set(id, row.revision); appliedRevisions.set(id, row.revision); errors.delete(id); emit()
      return row
    } catch (error) {
      if (String(error).includes('REVISION_CONFLICT')) {
        const rows = await invoke<LocalOpsDocument[]>('local_ops_list', { query: { vaultId: vault, hostId, kind } })
        const latest = rows.find((row) => row.vaultId === vault && row.hostId === hostId && row.kind === kind)
        if (latest) applyLocalOpsDocument(latest)
      }
      throw error
    }
  })
  const settled = operation.then(() => undefined, (error) => { errors.set(id, String(error).includes('REVISION_CONFLICT') || String(error).includes('RELOAD_REQUIRED') ? 'revision-conflict' : 'persistence-unavailable'); emit() })
  queues.set(id, settled)
  void settled.finally(() => { if (queues.get(id) === settled) queues.delete(id) })
  // Keep errors observable through flush/status without an unhandled rejection
  // when a synchronous UI cache writer intentionally ignores this promise.
  void operation.catch(() => undefined)
  return operation
}
export async function flushLocalOpsHost(vaultId: string | undefined, hostId: string) {
  if (!hasNativeLocalOps()) return
  const vault = vaultId?.trim() || ''
  await Promise.all([...adapters.keys()].map((kind) => queues.get(key(vault, hostId, kind))))
  if (localOpsPersistenceError(vault, hostId)) throw new Error('LOCAL_OPS_PERSISTENCE_UNAVAILABLE')
}
export function hydrateLocalOpsHost(vaultId: string | undefined, hostId: string, refresh = false): Promise<void> {
  if (!hasNativeLocalOps()) return Promise.resolve()
  const vault = vaultId?.trim() || ''
  if (!vault) return Promise.reject(new Error('LOCAL_OPS_VAULT_REQUIRED'))
  const id = scope(vault, hostId)
  if (!refresh && hydrated.has(id)) return Promise.resolve()
  const pending = hydrations.get(id)
  if (pending) return pending
  const work = (async () => {
    await Promise.all([...adapters.keys()].map((kind) => queues.get(key(vault, hostId, kind))))
    const rows = await invoke<LocalOpsDocument[]>('local_ops_list', { query: { vaultId: vault, hostId } })
    const available = new Set<LocalOpsDocumentKind>()
    for (const row of rows) {
      if (row.vaultId !== vault || row.hostId !== hostId || !adapters.has(row.kind)) continue
      available.add(row.kind); applyLocalOpsDocument(row, true)
    }
    for (const [kind, adapter] of adapters) {
      if (available.has(kind)) continue
      const k = key(vault, hostId, kind)
      // Never clobber a revision that advanced via a concurrent write while `local_ops_list` was in flight.
      if (revisions.has(k) || queues.has(k)) continue
      revisions.set(k, 0)
      appliedRevisions.set(k, 0)
      const cached = adapter.readCache(vault, hostId)
      if (cached !== null) await queueLocalOpsDocument(vault, hostId, kind, cached)
    }
    hydrated.add(id); emit()
  })()
  hydrations.set(id, work)
  void work.catch(() => undefined).finally(() => { if (hydrations.get(id) === work) hydrations.delete(id) })
  return work
}
/** Bulk-hydrate multiple hosts in a single vault with one `local_ops_list` IPC and one coalesced DOM event. */
export async function hydrateLocalOpsHosts(vaultId: string | undefined, hostIds: string[], refresh = false): Promise<void> {
  if (!hasNativeLocalOps() || hostIds.length === 0) return
  const vault = vaultId?.trim() || ''
  if (!vault) throw new Error('LOCAL_OPS_VAULT_REQUIRED')
  const uniqueIds = Array.from(new Set(hostIds)).filter((hostId) => refresh || !hydrated.has(scope(vault, hostId)))
  if (uniqueIds.length === 0) return
  if (uniqueIds.length === 1) {
    await hydrateLocalOpsHost(vault, uniqueIds[0], refresh)
    return
  }
  await Promise.all(
    uniqueIds.flatMap((hostId) => [...adapters.keys()].map((kind) => queues.get(key(vault, hostId, kind)))),
  )
  const allowed = new Set(uniqueIds)
  const rows = await invoke<LocalOpsDocument[]>('local_ops_list', { query: { vaultId: vault, hostIds: uniqueIds } })
  const availableByHost = new Map<string, Set<LocalOpsDocumentKind>>()
  for (const row of rows) {
    if (row.vaultId !== vault || !allowed.has(row.hostId) || !adapters.has(row.kind)) continue
    let set = availableByHost.get(row.hostId)
    if (!set) {
      set = new Set()
      availableByHost.set(row.hostId, set)
    }
    set.add(row.kind)
    applyLocalOpsDocument(row, true)
  }
  for (const hostId of uniqueIds) {
    const available = availableByHost.get(hostId)
    for (const [kind, adapter] of adapters) {
      if (available?.has(kind)) continue
      const k = key(vault, hostId, kind)
      if (revisions.has(k) || queues.has(k)) continue
      revisions.set(k, 0)
      appliedRevisions.set(k, 0)
      const cached = adapter.readCache(vault, hostId)
      if (cached !== null) await queueLocalOpsDocument(vault, hostId, kind, cached)
    }
    hydrated.add(scope(vault, hostId))
  }
  emit()
}
export function resetLocalOpsPersistenceMemory() { revisions.clear(); appliedRevisions.clear(); authorityVersions.clear(); hydrated.clear(); queues.clear(); errors.clear(); hydrations.clear() }
