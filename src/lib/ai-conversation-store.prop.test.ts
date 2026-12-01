import * as fc from 'fast-check'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AITurn } from './ai-conversation'
import {
  LEGACY_CONVERSATION_PREFIX,
  deleteConversationThread,
  loadConversationBook,
  loadConversationBookState,
  saveConversationThread,
} from './ai-conversation-store'
import { vaultOpenData, vaultSealData } from './vault'

const { defaultSeal, defaultOpen } = vi.hoisted(() => ({
  defaultSeal: async (_purpose: string, context: string, plaintext: string, vaultId?: string | null) =>
    `sealed:${btoa(encodeURIComponent(JSON.stringify([vaultId, context, plaintext])))}`,
  defaultOpen: async (_purpose: string, context: string, sealed: string, vaultId?: string | null) => {
    const [sealedVault, sealedContext, plaintext] = JSON.parse(
      decodeURIComponent(atob(sealed.slice('sealed:'.length))),
    ) as string[]
    if (sealedVault !== vaultId || sealedContext !== context) throw new Error('Vault seal mismatch')
    return plaintext
  },
}))

vi.mock('./vault', () => ({
  vaultSealData: vi.fn(defaultSeal),
  vaultOpenData: vi.fn(defaultOpen),
}))

const userTurn = (id: string, text: string): AITurn => ({ id, kind: 'user', text })
const aiTurn = (id: string, text: string): AITurn => ({ id, kind: 'ai', text, model: 'test-model' })

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.mocked(vaultSealData).mockImplementation(defaultSeal)
  vi.mocked(vaultOpenData).mockImplementation(defaultOpen)
})

describe('ai-conversation-store property invariants', () => {
  it('C9: never deletes legacy plaintext conversation when writeSealedBook fails during save or delete', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z0-9]{1,8}$/),
        fc.stringMatching(/^[a-zA-Z0-9 ]{3,24}$/),
        fc.constantFrom('save', 'delete', 'load'),
        async (hostSuffix, legacyText, op) => {
          localStorage.clear()
          const key = `v1:root@host-${hostSuffix}`
          const legacyRaw = JSON.stringify({
            savedAt: 1000,
            turns: [userTurn('u-legacy', legacyText)],
          })
          localStorage.setItem(LEGACY_CONVERSATION_PREFIX + key, legacyRaw)

          vi.mocked(vaultSealData).mockRejectedValueOnce(new Error('Vault locked mid-migration'))

          if (op === 'save') {
            await saveConversationThread('v1', key, 'thread-new', [userTurn('u-new', 'new msg')])
          } else if (op === 'delete') {
            await deleteConversationThread('v1', key, 'non-existent-thread')
          } else {
            const loaded = await loadConversationBookState('v1', key)
            expect(loaded.status).toBe('error')
          }

          // Legacy data MUST still exist intact because sealing failed!
          expect(localStorage.getItem(LEGACY_CONVERSATION_PREFIX + key)).toBe(legacyRaw)
          expect(localStorage.getItem(`shellbeam.aiConversationSealed.${key}`)).toBeNull()
        },
      ),
      { numRuns: 30 },
    )
  })

  it('C10: activeForks cache never lets Panel A silently overwrite Panel B edits on a forked thread', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z0-9]{1,8}$/),
        fc.stringMatching(/^[a-zA-Z0-9]{4,16}$/),
        fc.stringMatching(/^[a-zA-Z0-9]{4,16}$/),
        async (suffix, panelBReply, panelAFollowup) => {
          localStorage.clear()
          const key = `v1:root@fork-${suffix}`
          const base = [userTurn('u1', 'base question')]
          const init = await saveConversationThread('v1', key, 'thread-1', base, { expectedRevision: 0, clientId: 'panel-a' })
          expect(init?.revision).toBe(1)

          // Panel B advances thread-1 to rev 2
          await saveConversationThread('v1', key, 'thread-1', [...base, aiTurn('b1', 'panel-b-v2')], { expectedRevision: 1, clientId: 'panel-b' })

          // Panel A saves with stale expectedRevision: 1 -> forks into forkId (cached in activeForks)
          const forkA1 = await saveConversationThread('v1', key, 'thread-1', [...base, aiTurn('a1', 'panel-a-fork1')], { expectedRevision: 1, clientId: 'panel-a' })
          expect(forkA1?.forked).toBe(true)
          const forkId = forkA1!.threadId

          // Panel B opens that fork and adds a new reply to forkId
          await saveConversationThread(
            'v1',
            key,
            forkId,
            [...base, aiTurn('a1', 'panel-a-fork1'), aiTurn('b2', panelBReply)],
            { expectedRevision: forkA1!.revision, clientId: 'panel-b' },
          )

          // Panel A sends another stale save against (thread-1, expectedRevision: 1) hitting activeForks
          await saveConversationThread(
            'v1',
            key,
            'thread-1',
            [...base, aiTurn('a1', 'panel-a-fork1'), aiTurn('a2', panelAFollowup)],
            { expectedRevision: 1, clientId: 'panel-a' },
          )

          // Invariant: Panel B's reply MUST NOT be overwritten or lost!
          const book = await loadConversationBook('v1', key)
          const allTexts = (book?.threads ?? []).flatMap((t) =>
            t.turns.map((turn) => ('text' in turn ? turn.text : '')),
          )
          expect(allTexts).toContain(panelBReply)
          expect(allTexts).toContain(panelAFollowup)
        },
      ),
      { numRuns: 25 },
    )
  })

  it('C10: loadConversationBookState returns latest sealed book rather than stale legacy when a concurrent write seals first', async () => {
    const key = 'v1:root@race-legacy'
    localStorage.setItem(
      LEGACY_CONVERSATION_PREFIX + key,
      JSON.stringify({ savedAt: 1, turns: [userTurn('u-old', 'stale legacy')] }),
    )

    // Hold the first write in flight so loadConversationBookState waits behind it
    let releaseFirst!: () => void
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve })
    let calls = 0
    vi.mocked(vaultSealData).mockImplementation(async (purpose, context, plaintext, vaultId) => {
      calls += 1
      if (calls === 1) await gate
      return defaultSeal(purpose, context, plaintext, vaultId)
    })

    const savePromise = saveConversationThread('v1', key, 'fresh', [userTurn('u-new', 'fresh sealed')])
    // Trigger load while save is queued (or before legacy is removed)
    const loadPromise = loadConversationBookState('v1', key)
    releaseFirst()

    await savePromise
    const loaded = await loadPromise
    expect(loaded.status).toBe('ok')
    if (loaded.status === 'ok') {
      expect(loaded.book.threads.some((t) => t.id === 'fresh')).toBe(true)
    }
  })
})
