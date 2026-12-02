import type { HostProfile } from '@/lib/hosts'
import { resolveWorkspaceHost } from '@/lib/workspace-remote'

export function resolveWorkspaceMetricsHost(
  hosts: HostProfile[],
  options: { selectedHostId?: string | null; hostAddress?: string | null; vaultId?: string },
) {
  const eligible = options.vaultId ? hosts.filter((host) => !host.vaultId || host.vaultId === options.vaultId) : hosts
  const host = resolveWorkspaceHost(eligible, options)
  return host && options.vaultId && !host.vaultId ? { ...host, vaultId: options.vaultId } : host
}
