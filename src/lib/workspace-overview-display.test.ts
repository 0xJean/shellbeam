import { describe, expect, it } from 'vitest'
import type { HostOpsView } from './host-ops-view'
import { currentWorkspaceMetrics, serviceRows } from './workspace-overview-display'
import type { WorkspaceInventory } from '@/lib/workspace-inventory'

const inventory = (services: WorkspaceInventory['services'], containers: WorkspaceInventory['containers']) => ({ services, containers } as WorkspaceInventory)

describe('workspace overview services card rows', () => {
  it('merges systemd units and containers, problems first', () => {
    const rows = serviceRows(inventory(
      [{ name: 'nginx.service', active: 'active', enabled: 'enabled' }, { name: 'cron.service', active: 'failed', enabled: 'enabled' }],
      [{ name: 'api', image: 'api', status: 'Up 3 days', ports: '' }, { name: 'pg', image: 'pg', status: 'Exited (0) 2 hours ago', ports: '' }],
    ))
    expect(rows.map((row) => [row.name, row.kind, row.tone])).toEqual([
      ['cron', 'systemd', 'bad'], ['pg', 'docker', 'warn'], ['nginx', 'systemd', 'ok'], ['api', 'docker', 'ok'],
    ])
  })

  it('is empty before the first asset scan', () => {
    expect(serviceRows(undefined)).toEqual([])
  })
})

describe('desktop metrics freshness', () => {
  it('never uses stale, future, or mismatched samples as live widget values', () => {
    const view = {
      health: { state: 'online', freshness: { sampledAt: 100, expiresAt: 160, ttlMs: 50, stale: false } },
      metrics: { sampledAt: 100, cpuPercent: 0 },
    } as HostOpsView
    expect(currentWorkspaceMetrics(view, 100)).toBe(view.metrics)
    expect(currentWorkspaceMetrics(view, 99)).toBeNull()
    expect(currentWorkspaceMetrics(view, 151)).toBeNull()
    expect(currentWorkspaceMetrics({ ...view, health: { ...view.health, state: 'stale' } }, 120)).toBeNull()
    expect(currentWorkspaceMetrics({ ...view, metrics: { ...view.metrics!, sampledAt: 99 } }, 120)).toBeNull()
  })
})
