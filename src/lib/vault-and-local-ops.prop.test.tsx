import * as fc from 'fast-check'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { VaultProvider, useVault } from '@/contexts/vault-context'
import { flushAIKeys, hydrateAIKeys, rememberAIKeys, resetAIKeysForTests } from './ai-secrets'
import {
  applyLocalOpsDocument,
  hydrateLocalOpsHost,
  localOpsPersistenceError,
  queueLocalOpsDocument,
  queueLocalOpsMutation,
  registerLocalOpsAdapter,
  resetLocalOpsPersistenceMemory,
  type LocalOpsDocument,
} from './local-ops-persistence'

const vaultsStore = new Map<string, Map<string, string>>()
const secretsOf = (vaultId?: string | null) => {
  const id = vaultId ?? 'default'
  if (!vaultsStore.has(id)) vaultsStore.set(id, new Map())
  return vaultsStore.get(id)!
}

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@/components/vault-gate-dialog', () => ({ VaultGateDialog: () => null }))
vi.mock('@/lib/vaults', () => ({
  DEFAULT_VAULT_ID: 'default',
  listVaults: vi.fn(async () => [{ id: 'default', name: 'Personal' }, { id: 'work', name: 'Work' }]),
}))
vi.mock('./vault', () => ({
  vaultStatus: vi.fn(async () => ({ initialized: true, unlocked: true, secretCount: 0 })),
  vaultListSecretKeys: vi.fn(async () => []),
  vaultInitialize: vi.fn(async () => {}),
  vaultUnlock: vi.fn(async () => {}),
  vaultLock: vi.fn(async () => {}),
  vaultGetSecret: vi.fn(async (key: string, vaultId?: string | null) => secretsOf(vaultId).get(key) ?? null),
  vaultSetSecret: vi.fn(async (key: string, value: string, vaultId?: string | null) => { secretsOf(vaultId).set(key, value) }),
  vaultDeleteSecret: vi.fn(async (key: string, vaultId?: string | null) => { secretsOf(vaultId).delete(key) }),
  VaultUnavailableError: class extends Error {},
}))

beforeEach(() => {
  localStorage.clear()
  vaultsStore.clear()
  resetAIKeysForTests()
  resetLocalOpsPersistenceMemory()
  vi.clearAllMocks()
})

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  resetLocalOpsPersistenceMemory()
})

describe('C7: VaultProvider preserves persisted autoLockMinutes and securityEvents across restarts', () => {
  it('never clobbers persisted vaultAutoLockMinutes or securityEvents on mount', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 120 }).filter((n) => n !== 10),
        fc.stringMatching(/^[a-zA-Z0-9 ]{4,24}$/),
        async (minutes, eventMessage) => {
          localStorage.clear()
          localStorage.setItem('shellbeam.vaultAutoLockMinutes', String(minutes))
          localStorage.setItem(
            'shellbeam.securityEvents',
            JSON.stringify([{ id: 'evt-1', timestamp: 123456, level: 'warn', message: eventMessage }]),
          )

          function Probe() {
            const ctx = useVault()
            return (
              <div
                data-testid="vault-probe"
                data-minutes={String(ctx.vaultAutoLockMinutes)}
                data-messages={JSON.stringify(ctx.securityEvents.map((e) => e.message))}
              />
            )
          }

          const { getByTestId, unmount } = render(
            <VaultProvider setOutput={() => {}}>
              <Probe />
            </VaultProvider>,
          )

          await waitFor(() => {
            const node = getByTestId('vault-probe')
            expect(Number(node.getAttribute('data-minutes'))).toBe(minutes)
            expect(JSON.parse(node.getAttribute('data-messages') ?? '[]')).toContain(eventMessage)
          })
          expect(localStorage.getItem('shellbeam.vaultAutoLockMinutes')).toBe(String(minutes))
          unmount()
        },
      ),
      { numRuns: 10 },
    )
  })
})

describe('C8: AI secrets & VaultProvider never leak dirty keys or stale unlocked state across vault switches', () => {
  it('dirty AI keys typed in Vault A within the 400ms debounce window never flush into Vault B', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^sk-vaultA-[a-zA-Z0-9]{8,16}$/),
        fc.stringMatching(/^sk-vaultB-[a-zA-Z0-9]{8,16}$/),
        async (keyA, keyB) => {
          vaultsStore.clear()
          resetAIKeysForTests()
          secretsOf('vault-b').set('ai.openai.api-key', keyB)

          // Vault A is unlocked; user types keyA (now dirty, debounce timer pending)
          await hydrateAIKeys('vault-a')
          rememberAIKeys({ openai: keyA })

          // Switch directly to Vault B without waiting 400ms (and even if clearAIKeys wasn't called yet)
          await hydrateAIKeys('vault-b')
          await flushAIKeys()

          // Invariant: Vault B MUST keep keyB and NEVER receive Vault A's keyA
          expect(secretsOf('vault-b').get('ai.openai.api-key')).toBe(keyB)
          expect(secretsOf('vault-b').get('ai.openai.api-key')).not.toBe(keyA)
        },
      ),
      { numRuns: 30 },
    )
  })

  it('VaultProvider immediately clears vaultStatusState and sessionPassword when switching activeVaultId', async () => {
    function Probe() {
      const ctx = useVault()
      return (
        <div>
          <span
            data-testid="status-probe"
            data-status={ctx.vaultStatusState === null ? 'null' : String(ctx.vaultStatusState.unlocked)}
            data-password={ctx.sessionPassword}
          />
          <button type="button" data-testid="switch-work" onClick={() => ctx.setActiveVaultId('work')}>
            switch
          </button>
        </div>
      )
    }
    const { getByTestId, unmount } = render(
      <VaultProvider setOutput={() => {}}>
        <Probe />
      </VaultProvider>,
    )

    await waitFor(() => {
      expect(getByTestId('status-probe').getAttribute('data-status')).toBe('true')
    })

    act(() => {
      getByTestId('switch-work').click()
    })

    // Immediately after switching vault (before refreshVault resolves), status must not report Vault A's unlocked state
    expect(getByTestId('status-probe').getAttribute('data-status')).toBe('null')
    expect(getByTestId('status-probe').getAttribute('data-password')).toBe('')
    unmount()
  })
})

describe('C19: local-ops-persistence never self-inflicts REVISION_CONFLICT after mutation or concurrent hydration', () => {
  it('queueLocalOpsMutation updates canonical revision so subsequent queueLocalOpsDocument succeeds without conflict', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom('upsert', 'mutation'), { minLength: 2, maxLength: 10 }),
        async (ops) => {
          resetLocalOpsPersistenceMemory()
          const docs = new Map<string, LocalOpsDocument>()
          const cache = new Map<string, unknown>()
          registerLocalOpsAdapter('alert-state', {
            readCache: (v, h) => cache.get(`${v}:${h}`) ?? null,
            writeCache: (v, h, p) => { cache.set(`${v}:${h}`, p) },
          })
          Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} })

          vi.mocked(invoke).mockImplementation(async (command, args) => {
            const req = args as { query?: { vaultId: string; hostId: string; kind?: string }; payload?: LocalOpsDocument & { expectedRevision: number } }
            if (command === 'local_ops_list') {
              return [...docs.values()].filter(
                (r) => r.vaultId === req.query!.vaultId && r.hostId === req.query!.hostId && (!req.query!.kind || r.kind === req.query!.kind),
              )
            }
            if (command === 'local_ops_upsert') {
              const p = req.payload!
              const k = `${p.vaultId}:${p.hostId}:${p.kind}`
              const prev = docs.get(k)
              if ((prev?.revision ?? 0) !== p.expectedRevision) throw new Error('LOCAL_OPS_REVISION_CONFLICT')
              const next: LocalOpsDocument = { ...p, revision: (prev?.revision ?? 0) + 1, updatedAt: Date.now() }
              docs.set(k, next)
              return structuredClone(next)
            }
            throw new Error(`unexpected ${String(command)}`)
          })

          await hydrateLocalOpsHost('v1', 'h1')

          for (let i = 0; i < ops.length; i += 1) {
            if (ops[i] === 'upsert') {
              const res = await queueLocalOpsDocument('v1', 'h1', 'alert-state', { step: i })
              expect(res).not.toBeNull()
            } else {
              const committed = await queueLocalOpsMutation('v1', 'h1', 'alert-state', async () => {
                const k = 'v1:h1:alert-state'
                const prev = docs.get(k)
                const next: LocalOpsDocument = {
                  vaultId: 'v1',
                  hostId: 'h1',
                  kind: 'alert-state',
                  payload: { step: i, mutated: true },
                  revision: (prev?.revision ?? 0) + 1,
                  updatedAt: Date.now(),
                }
                docs.set(k, next)
                return structuredClone(next)
              })
              // Even before applyLocalOpsDocument runs, a background scan upsert must not self-conflict
              const skipped = await queueLocalOpsDocument('v1', 'h1', 'alert-state', { stale: true })
              expect(skipped).toBeNull()
              expect(localOpsPersistenceError('v1', 'h1')).toBeNull()
              applyLocalOpsDocument(committed)
            }
            expect(localOpsPersistenceError('v1', 'h1')).toBeNull()
          }
        },
      ),
      { numRuns: 20 },
    )
  })

  it('hydrateLocalOpsHost does not reset revision back to 0 when racing with a concurrent write', async () => {
    resetLocalOpsPersistenceMemory()
    const docs = new Map<string, LocalOpsDocument>()
    registerLocalOpsAdapter('alert-state', {
      readCache: () => null,
      writeCache: () => {},
    })
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} })

    let releaseList!: () => void
    const listGate = new Promise<void>((resolve) => { releaseList = resolve })
    let listCalls = 0

    vi.mocked(invoke).mockImplementation(async (command, args) => {
      const req = args as { query?: { vaultId: string; hostId: string; kind?: string }; payload?: LocalOpsDocument & { expectedRevision: number } }
      if (command === 'local_ops_list') {
        listCalls += 1
        // Snapshot DB BEFORE pausing, matching real SQLite IPC timing
        const snapshot = structuredClone([...docs.values()].filter(
          (r) => r.vaultId === req.query!.vaultId && r.hostId === req.query!.hostId && (!req.query!.kind || r.kind === req.query!.kind),
        ))
        if (listCalls === 1) await listGate
        return snapshot
      }
      if (command === 'local_ops_upsert') {
        const p = req.payload!
        const k = `${p.vaultId}:${p.hostId}:${p.kind}`
        const prev = docs.get(k)
        if ((prev?.revision ?? 0) !== p.expectedRevision) throw new Error('LOCAL_OPS_REVISION_CONFLICT')
        const next: LocalOpsDocument = { ...p, revision: (prev?.revision ?? 0) + 1, updatedAt: Date.now() }
        docs.set(k, next)
        return structuredClone(next)
      }
      throw new Error(`unexpected ${String(command)}`)
    })

    // Start hydration; local_ops_list sees empty DB while paused
    const hydration = hydrateLocalOpsHost('v1', 'h1')
    // While hydration is waiting on local_ops_list, a write commits rev=1
    const firstWrite = await queueLocalOpsDocument('v1', 'h1', 'alert-state', { v: 1 })
    expect(firstWrite?.revision).toBe(1)

    releaseList()
    await hydration

    // Next write must see rev=1 (NOT reset to 0!) and succeed with rev=2
    const secondWrite = await queueLocalOpsDocument('v1', 'h1', 'alert-state', { v: 2 })
    expect(secondWrite?.revision).toBe(2)
    expect(localOpsPersistenceError('v1', 'h1')).toBeNull()
  })
})
