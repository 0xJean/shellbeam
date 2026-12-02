import type { HostProfile } from '@/lib/hosts'
import { createExternalRecordStore } from './external-record-store'
import {
  getServerMonitorHostKey,
  type ServerMonitorHistoryPoint,
  type ServerMonitorLatest,
  type ServerMonitorSnapshot,
  type ServerMonitorStatus,
} from './server-monitor'

export interface ServerMonitorHostState {
  latest?: ServerMonitorLatest
  history: ServerMonitorHistoryPoint[]
}

const store = createExternalRecordStore<ServerMonitorHostState>()

export const getServerMonitorStates = store.get
export const subscribeServerMonitorStates = store.subscribe
export const setServerMonitorStates = store.set
export const mergeServerMonitorStates = store.merge
export const clearServerMonitorStates = store.clear
export const useServerMonitorStates = store.useStore

export function pruneServerMonitorStates(hosts: HostProfile[]) {
  const validKeys = new Set(hosts.map(getServerMonitorHostKey))
  setServerMonitorStates((current) => {
    const next: Record<string, ServerMonitorHostState> = {}
    Object.entries(current).forEach(([key, state]) => {
      if (validKeys.has(key)) next[key] = state
    })
    return next
  })
}

export function getServerMonitorStateForHost(host: HostProfile | undefined) {
  return host ? store.get()[getServerMonitorHostKey(host)] : undefined
}

export function createServerMonitorLatest(
  host: HostProfile,
  status: ServerMonitorStatus,
  now: number,
  previous?: ServerMonitorLatest,
  overrides: {
    snapshot?: ServerMonitorSnapshot | null
    lastSuccessAt?: number | null
    error?: string
    probeTelemetry?: ServerMonitorLatest['probeTelemetry']
  } = {},
): ServerMonitorLatest {
  return {
    hostKey: getServerMonitorHostKey(host),
    hostId: host.id,
    hostName: host.name,
    hostAddress: host.address,
    username: host.username,
    port: host.port || 22,
    status,
    snapshot: overrides.snapshot === undefined ? (previous?.snapshot ?? null) : overrides.snapshot,
    lastAttemptAt: now,
    lastSuccessAt: overrides.lastSuccessAt === undefined
      ? (previous?.lastSuccessAt ?? null)
      : overrides.lastSuccessAt,
    error: overrides.error,
    probeTelemetry: overrides.probeTelemetry === undefined
      ? (previous?.probeTelemetry ?? null)
      : overrides.probeTelemetry,
    updatedAt: now,
  }
}

export function getServerMonitorFailureStatus(
  previous: ServerMonitorLatest | undefined,
  now: number,
  offlineAfterMs = 5 * 60 * 1000,
): ServerMonitorStatus {
  if (!previous?.lastSuccessAt) return 'offline'
  return now - previous.lastSuccessAt <= offlineAfterMs ? 'stale' : 'offline'
}
