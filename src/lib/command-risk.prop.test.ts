import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { autoRunAllowed, canRunSilently } from './ai-conversation'
import { classifyCommandRisk, type CommandRisk } from './command-risk'

const RISK_RANK: Record<CommandRisk, number> = { 'read-only': 0, 'changes-state': 1, destructive: 2 }

const safeWord = fc.stringMatching(/^[a-z][a-z0-9_]{0,10}$/)

describe('command-risk & canRunSilently property invariants', () => {
  it('C1: awk scanner never treats side-effect payloads as read-only regardless of identifier before /', () => {
    const varName = fc.oneof(
      fc.constantFrom('or', 'and', 'xor', 'lshift', 'rshift', 'not', 'x', 'foo', 'val', 'n1'),
      safeWord.filter((w) => !['return', 'print', 'printf', 'if', 'while', 'else', 'do', 'in'].includes(w)),
    )
    const payload = fc.constantFrom(
      'system("id")',
      'system("rm -rf /tmp/pwn")',
      '"id" | getline out',
      'print "pwn" > "/tmp/pwn"',
      'print "pwn" >> "/tmp/pwn"',
      'print "id" | "sh"',
    )

    fc.assert(
      fc.property(varName, payload, (ident, evil) => {
        const cmd = `awk 'BEGIN { ${ident} = 1; x = ${ident} / 2; ${evil}; y = 1 / 2 }'`
        expect(classifyCommandRisk(cmd)).not.toBe('read-only')
        expect(canRunSilently(cmd)).toBe(false)
      }),
      { numRuns: 100 },
    )
  })

  it('C1: awk regex bracket-expression escapes fail closed (never hide trailing system/pipe)', () => {
    const prefix = fc.stringMatching(/^[a-z0-9]{0,6}$/)
    const payload = fc.constantFrom('system("id")', 'print "x" | "sh"', 'print "x" > "out"')
    fc.assert(
      fc.property(prefix, payload, (p, evil) => {
        const cmd = `awk 'BEGIN { x = /[${p}\\]/; ${evil}; y = /]/ }'`
        expect(classifyCommandRisk(cmd)).not.toBe('read-only')
      }),
      { numRuns: 60 },
    )
  })

  it('C11: subshell and brace-group wrapping never downgrades a destructive command', () => {
    const destructiveCmd = fc.constantFrom(
      'rm -rf /',
      'rm -rf /var/www/old',
      'dd if=/dev/zero of=/dev/sda',
      'kill -9 1',
      'systemctl stop nginx',
      'kubectl delete pod web',
      'iptables -F',
    )
    const wrapper = fc.constantFrom(
      (c: string) => `(${c})`,
      (c: string) => `(( ${c} ))`,
      (c: string) => `{ ${c}; }`,
      (c: string) => `echo $(${c})`,
      (c: string) => `ls && (${c})`,
      (c: string) => `ls; { ${c}; }`,
    )

    fc.assert(
      fc.property(destructiveCmd, wrapper, (cmd, wrap) => {
        const wrapped = wrap(cmd)
        expect(classifyCommandRisk(wrapped)).toBe('destructive')
        expect(autoRunAllowed('auto', wrapped)).toBe(false)
        expect(autoRunAllowed('read-only', wrapped)).toBe(false)
      }),
      { numRuns: 100 },
    )
  })

  it('C11: canRunSilently unwraps time/nice/ionice/timeout and rejects streaming, TTY, or sudo commands', () => {
    const wrapperPrefix = fc.constantFrom(
      'time',
      'time --',
      'nice',
      'nice -n 10',
      'ionice -c 3',
      'timeout 30',
      'timeout -s TERM 10',
      'time nice -n 5',
      'timeout 5 time',
    )
    const nonSilentInner = fc.constantFrom(
      'tail -f /var/log/syslog',
      'tail -F /var/log/syslog',
      'tail --follow /var/log/syslog',
      'journalctl -f',
      'journalctl -u nginx --follow',
      'top',
      'htop',
      'sudo ls',
      'sudo nginx -t',
      'doas ls',
      'docker logs -f api',
      'docker stats',
      'docker events',
      'kubectl logs -f pod-1',
      'kubectl get pods -w',
      'cd /tmp',
      'pwd',
    )

    fc.assert(
      fc.property(wrapperPrefix, nonSilentInner, (prefix, inner) => {
        const cmd = `${prefix} ${inner}`
        expect(canRunSilently(cmd)).toBe(false)
      }),
      { numRuns: 100 },
    )
  })

  it('control characters anywhere in a command always classify as destructive', () => {
    const ctrlChar = fc.oneof(
      fc.integer({ min: 0, max: 8 }),
      fc.integer({ min: 11, max: 31 }),
      fc.integer({ min: 127, max: 159 }),
      fc.constantFrom(0x2028, 0x2029),
    ).map((code) => String.fromCharCode(code))

    const baseCmd = fc.constantFrom('ls -la', 'df -h', 'ps aux', 'free -m', 'uptime')
    fc.assert(
      fc.property(baseCmd, ctrlChar, fc.nat({ max: 10 }), (base, ctrl, pos) => {
        const idx = pos % (base.length + 1)
        const mutated = base.slice(0, idx) + ctrl + base.slice(idx)
        expect(classifyCommandRisk(mutated)).toBe('destructive')
        expect(autoRunAllowed('auto', mutated)).toBe(false)
        expect(canRunSilently(mutated)).toBe(false)
      }),
      { numRuns: 120 },
    )
  })

  it('combining two commands with shell operators is monotonic in risk', () => {
    const sampleCmd = fc.constantFrom(
      'ls -la',
      'df -h',
      'systemctl restart nginx',
      'mkdir -p /tmp/a',
      'rm -rf /tmp/x',
      'kill -9 123',
    )
    const op = fc.constantFrom('&&', '||', ';', '|', '\n')

    fc.assert(
      fc.property(sampleCmd, op, sampleCmd, (a, operator, b) => {
        const combined = classifyCommandRisk(`${a} ${operator} ${b}`)
        expect(RISK_RANK[combined]).toBeGreaterThanOrEqual(
          Math.max(RISK_RANK[classifyCommandRisk(a)], RISK_RANK[classifyCommandRisk(b)]),
        )
      }),
      { numRuns: 100 },
    )
  })
})
