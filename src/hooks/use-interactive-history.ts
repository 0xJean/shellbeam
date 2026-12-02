import { useEffect, useState } from 'react'
import {
  getInteractiveHistory,
  isInteractiveHistoryEvent,
  subscribeInteractiveHistory,
  type InteractiveCommand,
} from '@/lib/interactive-history'

export function useInteractiveHistory(
  vaultId: string | undefined,
  hostAddress: string,
): InteractiveCommand[] {
  const [, setVersion] = useState(0)

  useEffect(
    () =>
      subscribeInteractiveHistory((vault, host) => {
        if (isInteractiveHistoryEvent(vaultId, hostAddress, vault, host)) {
          setVersion((value) => value + 1)
        }
      }),
    [vaultId, hostAddress],
  )

  return getInteractiveHistory(vaultId, hostAddress).slice().reverse()
}
