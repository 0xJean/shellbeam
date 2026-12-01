import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { trimInteractiveOutputChunks } from './sessions-context'
import type { InteractiveOutputChunk } from '@/lib/interactive-session'

const MAX_CHUNKS = 500
const MAX_CHARS = 320_000

describe('trimInteractiveOutputChunks O(K) ring-trim property invariants', () => {
  it('preserves exact suffix order, chunk cap, and char cap for arbitrary chunk streams', () => {
    const chunkArb: fc.Arbitrary<InteractiveOutputChunk> = fc.record({
      seq: fc.nat({ max: 100_000 }),
      stream: fc.constantFrom('stdout' as const, 'stderr' as const),
      data: fc.string({ minLength: 0, maxLength: 1_200 }),
      timestamp: fc.nat({ max: 1_000_000 }),
    })

    fc.assert(
      fc.property(fc.array(chunkArb, { minLength: 0, maxLength: 650 }), (chunks) => {
        const trimmed = trimInteractiveOutputChunks(chunks)
        expect(trimmed.length).toBeLessThanOrEqual(MAX_CHUNKS)
        const totalChars = trimmed.reduce((sum, c) => sum + c.data.length, 0)
        expect(totalChars).toBeLessThanOrEqual(MAX_CHARS)

        if (chunks.length === 0) {
          expect(trimmed).toEqual([])
          return
        }

        // Must match the tail of input in exact original order
        const tailStart = chunks.length - trimmed.length
        for (let i = 0; i < trimmed.length; i += 1) {
          const orig = chunks[tailStart + i]
          expect(trimmed[i].seq).toBe(orig.seq)
          expect(trimmed[i].stream).toBe(orig.stream)
          expect(trimmed[i].timestamp).toBe(orig.timestamp)
          if (trimmed.length === 1 && orig.data.length > MAX_CHARS) {
            expect(trimmed[i].data).toBe(orig.data.slice(-MAX_CHARS))
          } else {
            expect(trimmed[i].data).toBe(orig.data)
          }
        }
      }),
      { numRuns: 50 },
    )
  })
})
