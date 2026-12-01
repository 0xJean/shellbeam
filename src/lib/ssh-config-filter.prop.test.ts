import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { isGitHostingHost, type SshConfigEntry } from './hosts'

const aliasArb = fc.stringMatching(/^[A-Za-z0-9._-]{1,24}$/)

const publicGitHostNameArb = fc.oneof(
  fc.constantFrom(
    'github.com',
    'ssh.github.com',
    'gitlab.com',
    'gitee.com',
    'bitbucket.org',
    'codeberg.org',
    'ssh.dev.azure.com',
  ),
  fc.stringMatching(/^[a-z0-9-]{1,12}$/).map((region) => `git-codecommit.${region}.amazonaws.com`),
)

const selfHostedGitHostNameArb = fc.stringMatching(/^[a-z0-9-]{1,12}$/).map((org) => `gitlab.${org}.corp`)

const ipv4Arb = fc
  .tuple(
    fc.constantFrom(10, 172, 192),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 1, max: 254 }),
  )
  .map(([a, b, c, d]) => `${a}.${b}.${c}.${d}`)

describe('isGitHostingHost property invariants (Wave 4 Domain 6)', () => {
  it('always filters out known public Git hosting SaaS endpoints regardless of alias, port, or user', () => {
    fc.assert(
      fc.property(
        aliasArb,
        publicGitHostNameArb,
        fc.integer({ min: 1, max: 65535 }),
        fc.option(fc.constantFrom('git', 'root', 'ubuntu'), { nil: null }),
        (alias, hostName, port, user) => {
          const entry: SshConfigEntry = {
            alias,
            hostName,
            user,
            port,
            identityFile: null,
            proxyJump: null,
          }
          expect(isGitHostingHost(entry)).toBe(true)
        },
      ),
      { numRuns: 120 },
    )
  })

  it('filters out self-hosted gitlab.* endpoints when accessed with git user', () => {
    fc.assert(
      fc.property(
        aliasArb,
        selfHostedGitHostNameArb,
        fc.integer({ min: 1, max: 65535 }),
        (alias, hostName, port) => {
          const entry: SshConfigEntry = {
            alias,
            hostName,
            user: 'git',
            port,
            identityFile: null,
            proxyJump: null,
          }
          expect(isGitHostingHost(entry)).toBe(true)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('never drops genuine IP-addressed SSH servers with standard ops usernames', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^(prod|staging|dev|bastion)-[a-z0-9]{1,8}$/),
        ipv4Arb,
        fc.integer({ min: 1, max: 65535 }),
        fc.constantFrom('root', 'ubuntu', 'ops', 'deploy', 'admin'),
        (alias, hostName, port, user) => {
          const entry: SshConfigEntry = {
            alias,
            hostName,
            user,
            port,
            identityFile: '~/.ssh/id_ed25519',
            proxyJump: null,
          }
          expect(isGitHostingHost(entry)).toBe(false)
        },
      ),
      { numRuns: 120 },
    )
  })
})
