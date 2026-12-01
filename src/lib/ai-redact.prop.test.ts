import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { REDACTED, redactSecrets } from './ai-redact'

const secretBody = fc.stringMatching(/^[A-Za-z0-9._~+-]{8,24}$/)

describe('ai-redact property invariants', () => {
  it('C4: redacts Authorization headers regardless of scheme casing', () => {
    const header = fc.constantFrom('Authorization', 'authorization', 'AUTHORIZATION', 'Proxy-Authorization', 'proxy-authorization')
    const scheme = fc.constantFrom('Bearer', 'bearer', 'BEARER', 'BeArEr', 'Basic', 'basic', 'BASIC', 'Token', 'token', 'TOKEN')

    fc.assert(
      fc.property(header, scheme, secretBody, (h, s, tok) => {
        const line = `${h}: ${s} ${tok}`
        const out = redactSecrets(line)
        expect(out).not.toContain(tok)
        expect(out).toContain(REDACTED)
        expect(redactSecrets(out)).toBe(out)
      }),
      { numRuns: 100 },
    )
  })

  it('C4: redacts entire double-quoted secret values even with escaped quotes inside', () => {
    const key = fc.constantFrom('DB_PASSWORD', 'api_key', 'CLIENT_SECRET', 'auth_token', 'private_key')
    const partA = fc.stringMatching(/^[a-zA-Z0-9_]{3,10}$/)
    const partB = fc.stringMatching(/^[a-zA-Z0-9_]{4,12}$/)

    fc.assert(
      fc.property(key, partA, partB, (k, a, b) => {
        const line = `${k}="${a}\\"${b}"`
        const out = redactSecrets(line)
        expect(out).toBe(`${k}="${REDACTED}"`)
        expect(redactSecrets(out)).toBe(out)
      }),
      { numRuns: 100 },
    )
  })

  it('C4: redacts flags with escaped quotes inside double-quoted values', () => {
    const partA = fc.stringMatching(/^[a-zA-Z0-9_]{3,8}$/)
    const partB = fc.stringMatching(/^[a-zA-Z0-9_]{4,10}$/)

    fc.assert(
      fc.property(partA, partB, (a, b) => {
        const cases = [
          `mysql --password="${a}\\"${b}" -h db`,
          `sshpass -p "${a}\\"${b}" ssh root@host`,
          `mysql -u root -p"${a}\\"${b}" appdb`,
          `curl -u "admin:${a}\\"${b}" https://api.example.com`,
        ]
        for (const text of cases) {
          const out = redactSecrets(text)
          expect(out).not.toContain(b)
          expect(out).toContain(REDACTED)
          expect(redactSecrets(out)).toBe(out)
        }
      }),
      { numRuns: 60 },
    )
  })

  it('is idempotent across arbitrary strings and mixed secret formats', () => {
    const snippet = fc.oneof(
      fc.string({ maxLength: 80 }),
      secretBody.map((s) => `Authorization: bearer ${s}`),
      secretBody.map((s) => `DB_PASSWORD="${s}\\"tail_${s}"`),
      secretBody.map((s) => `postgres://user:${s}@db.internal:5432/app`),
      fc.constant('token_type: bearer\nAuthMethod=publickey\nbasic configuration ok'),
    )

    fc.assert(
      fc.property(fc.array(snippet, { minLength: 1, maxLength: 6 }), (parts) => {
        const raw = parts.join('\n')
        const once = redactSecrets(raw)
        const twice = redactSecrets(once)
        expect(twice).toBe(once)
      }),
      { numRuns: 120 },
    )
  })
})
