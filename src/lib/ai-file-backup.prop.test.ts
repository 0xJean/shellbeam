import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { buildFileBackupPlan, detectModifiedFileTargets, MAX_BACKUP_TARGETS } from './ai-file-backup'

const safeSegmentArb = fc.stringMatching(/^[A-Za-z0-9._-]{1,16}$/)
const safePathArb = fc
  .tuple(
    fc.constantFrom('/etc', '/var/www', '/opt/app', '~/config'),
    safeSegmentArb,
    safeSegmentArb,
  )
  .map(([root, dir, file]) => `${root}/${dir}/${file}.conf`)

describe('ai-file-backup property invariants (Wave 4 Domain 2)', () => {
  it('wraps every mutating target inside isolated subshells with distinct snapshot keys', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(safePathArb, { minLength: 1, maxLength: 6 }),
        fc.boolean(),
        (paths, withSudo) => {
          const prefix = withSudo ? 'sudo ' : ''
          const cmd = paths.map((p) => `${prefix}sed -i 's/a/b/g' ${p}`).join(' && ')
          const plan = buildFileBackupPlan(cmd, 1_700_000_000_000)
          expect(plan).not.toBeNull()
          if (!plan) return
          expect(plan.targets.length).toBeGreaterThan(0)
          expect(plan.targets.length).toBeLessThanOrEqual(MAX_BACKUP_TARGETS)
          expect(plan.usesSudo).toBe(withSudo)
          // Backup steps and final command must execute in subshells so `exit 1` never kills the SSH shell.
          expect(plan.wrappedCommand.startsWith('( mkdir -p ')).toBe(true)
          expect(plan.wrappedCommand.endsWith(`\n${cmd}\n)`)).toBe(true)
          expect(plan.rollbackCommand.startsWith('( rc=0; ')).toBe(true)
          expect(plan.rollbackCommand.endsWith('; exit $rc )')).toBe(true)

          // Every distinct target must map to a distinct snapshot filename.
          const bakMatches = Array.from(plan.wrappedCommand.matchAll(/([0-9_]+_[0-9a-f]{8}_[^" ]+\.bak)/g)).map((m) => m[1])
          expect(new Set(bakMatches).size).toBe(plan.targets.length)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('never selects virtual device paths, other-user tilde paths, or shell metacharacter globs', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          safeSegmentArb.map((s) => `/dev/${s}`),
          safeSegmentArb.map((s) => `/proc/${s}`),
          safeSegmentArb.map((s) => `/sys/${s}`),
          safeSegmentArb.map((s) => `~${s}/app.conf`),
          safeSegmentArb.map((s) => `/etc/${s}*.conf`),
        ),
        (forbidden) => {
          const targets = detectModifiedFileTargets(`tee ${forbidden}`)
          expect(targets).not.toContain(forbidden)
        },
      ),
      { numRuns: 100 },
    )
  })
})
