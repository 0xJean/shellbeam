import type { CommandErrorType, CommandRunResult, CommandRunStatus } from '@/lib/sessions'
import { invoke } from '@tauri-apps/api/core'

export interface HistoryEntry {
  id: string
  hostId?: string
  host: string
  command: string
  status: CommandRunStatus
  errorType?: CommandErrorType
  errorCode?: string
  errorSource?: string
  retryable?: boolean
  result: CommandRunResult
  createdAt: number
}

export interface HistoryFilter {
  host?: string
  status?: CommandRunStatus
  errorCode?: string
  retryable?: boolean
  from?: number
  to?: number
}

// History is stored per vault; an unset vault means Personal.
export async function listCommandHistory(vaultId: string | undefined, filter?: HistoryFilter) {
  return invoke<HistoryEntry[]>('list_command_history', { vaultId, filter })
}
