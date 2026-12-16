import { useLayoutEffect, useSyncExternalStore } from 'react'

// Native child webviews sit above the entire DOM, including portals and modal dialogs.
let openOverlays = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function isCovered() {
  return openOverlays > 0
}

export function useNativeWebviewOverlay(open: boolean) {
  useLayoutEffect(() => {
    if (!open) return
    openOverlays += 1
    if (openOverlays === 1) listeners.forEach((notify) => notify())
    return () => {
      openOverlays -= 1
      if (openOverlays === 0) listeners.forEach((notify) => notify())
    }
  }, [open])
}

export function useNativeWebviewCovered() {
  return useSyncExternalStore(subscribe, isCovered, isCovered)
}
