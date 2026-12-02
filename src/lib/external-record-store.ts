import { useSyncExternalStore } from 'react'

type Listener = () => void

/**
 * Shared external record-map store factory used by server-monitor and
 * workspace-inventory state modules. Keeps module-level identity semantics
 * compatible with React's `useSyncExternalStore`.
 */
export function createExternalRecordStore<T>() {
  let state: Record<string, T> = {}
  const listeners = new Set<Listener>()

  const emit = () => {
    listeners.forEach((listener) => listener())
  }

  const get = () => state

  const subscribe = (listener: Listener) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const set = (updater: (current: Record<string, T>) => Record<string, T>) => {
    state = updater(state)
    emit()
  }

  const merge = (next: Record<string, T>) => {
    set((current) => ({ ...current, ...next }))
  }

  const clear = () => {
    state = {}
    emit()
  }

  const useStore = () => useSyncExternalStore(subscribe, get, get)

  return { get, subscribe, set, merge, clear, useStore }
}
