import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { listen } from '@tauri-apps/api/event'
import QRCode from 'qrcode'
import {
  buildPairingQrPayload,
  companionAddPeerRoute,
  companionLocalEndpoints,
  EMPTY_COMPANION_SERVER,
  EMPTY_COMPANION_STATUS,
  EMPTY_COMPANION_WORKSPACE,
  formatCompanionError,
  getCompanionServerSnapshot,
  getCompanionStatusSnapshot,
  getCompanionWorkspaceSnapshot,
  isTauriRuntime,
  parsePairingQrPayload,
  subscribeCompanionServer,
  subscribeCompanionStatus,
  subscribeCompanionWorkspace,
  type ParsedPairingLink,
} from '@/lib/companion'
import type { Locale } from '@/lib/i18n'
import type { companionCopy } from '@/lib/locales/companion'
import type { DiscoveredDevice } from '@/lib/mdns'
import { syncResolveOutgoingPair, syncSendPairRequest, type PeerRoute } from '@/lib/sync'

type CompanionLocaleCopy = (typeof companionCopy)[keyof typeof companionCopy]

export function useCompanionStatus() {
  return useSyncExternalStore(
    subscribeCompanionStatus,
    getCompanionStatusSnapshot,
    () => EMPTY_COMPANION_STATUS,
  )
}

export function useCompanionWorkspace() {
  return useSyncExternalStore(
    subscribeCompanionWorkspace,
    getCompanionWorkspaceSnapshot,
    () => EMPTY_COMPANION_WORKSPACE,
  )
}

export function useCompanionServer() {
  return useSyncExternalStore(
    subscribeCompanionServer,
    getCompanionServerSnapshot,
    () => EMPTY_COMPANION_SERVER,
  )
}

export function routeKindLabel(kind: string | null | undefined, copy: CompanionLocaleCopy): string {
  if (kind === 'tailnet') return copy.routeTailnet
  if (kind === 'lan') return copy.routeLan
  if (kind === 'iroh') return copy.routeIroh
  return copy.routeCustom
}

export function formatPeerRouteDisplay(route: PeerRoute): string {
  if (route.kind === 'iroh') return `${route.host.slice(0, 8)}…`
  return route.port > 0 ? `${route.host}:${route.port}` : route.host
}

export interface PendingExtraRoutes {
  hosts: string[]
  port: number
  irohId?: string
  relayUrl?: string
}

export function buildDirectPairTargets(parsed: ParsedPairingLink): Array<{ host: string; port: number }> {
  const targets: Array<{ host: string; port: number }> = parsed.hosts.map((host) => ({
    host,
    port: parsed.port,
  }))
  if (parsed.irohId) {
    const irohHost = parsed.relayUrl
      ? `iroh://${parsed.irohId}?relay=${encodeURIComponent(parsed.relayUrl)}`
      : `iroh://${parsed.irohId}`
    targets.push({ host: irohHost, port: 1 })
  }
  return targets
}

export async function saveExtraPeerRoutes(peerDeviceId: string, extra: PendingExtraRoutes): Promise<void> {
  const saves: Array<Promise<unknown>> = extra.hosts.map((host) =>
    companionAddPeerRoute({ peerDeviceId, host, port: extra.port }).catch(() => {}),
  )
  if (extra.irohId) {
    saves.push(
      companionAddPeerRoute({
        peerDeviceId,
        host: extra.irohId,
        port: 1,
        kind: 'iroh',
        label: extra.relayUrl,
      }).catch(() => {}),
    )
  }
  await Promise.all(saves)
}

export function useCompanionQrPayload({
  deviceName,
  serverRunning,
  serverPort,
  enabled = true,
  width = 280,
  listenEndpoints = true,
}: {
  deviceName?: string
  serverRunning: boolean
  serverPort: number
  enabled?: boolean
  width?: number
  listenEndpoints?: boolean
}) {
  const [routes, setRoutes] = useState<PeerRoute[]>([])
  const [qrDataUrl, setQrDataUrl] = useState('')

  useEffect(() => {
    if (!enabled) return
    let active = true
    void companionLocalEndpoints().then((list) => {
      if (active) setRoutes(list)
    })
    let unlisten: (() => void) | undefined
    if (listenEndpoints && isTauriRuntime()) {
      void listen('companion:endpoints-changed', () => {
        void companionLocalEndpoints().then((list) => {
          if (active) setRoutes(list)
        })
      }).then((fn) => {
        unlisten = fn
      })
    }
    return () => {
      active = false
      unlisten?.()
    }
  }, [enabled, listenEndpoints, serverRunning, serverPort])

  const pairPayload = useMemo(
    () => buildPairingQrPayload({ routes, port: serverPort || 9123, deviceName }),
    [routes, serverPort, deviceName],
  )

  useEffect(() => {
    if (!enabled || routes.length === 0) return
    let active = true
    void QRCode.toDataURL(pairPayload, {
      margin: 2,
      width,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl('')
      })
    return () => {
      active = false
    }
  }, [enabled, pairPayload, routes.length, width])

  return { routes, setRoutes, pairPayload, qrDataUrl: enabled && routes.length > 0 ? qrDataUrl : '' }
}

export function useAnchoredPopover(open: boolean, setOpen: (open: boolean) => void) {
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) return
      setPopoverPos({
        top: Math.round(rect.bottom + 6),
        right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      })
    }
    updatePosition()
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen])

  return { popoverPos, buttonRef, popoverRef }
}

export function useDirectPairing({
  serverRunning,
  onStartServer,
  onRefresh,
  locale,
  directConnectHint,
}: {
  serverRunning: boolean
  onStartServer: (port?: number) => Promise<void>
  onRefresh: () => Promise<void>
  locale: Locale
  directConnectHint: string
}) {
  const [directInput, setDirectInput] = useState('')
  const [directBusy, setDirectBusy] = useState(false)
  const [directError, setDirectError] = useState('')
  const [pairView, setPairView] = useState<'idle' | 'pairing' | 'confirming' | 'incoming'>('idle')
  const [selectedDevice, setSelectedDevice] = useState<DiscoveredDevice | null>(null)
  const [generatedPin, setGeneratedPin] = useState('')
  const [outgoingSessionId, setOutgoingSessionId] = useState('')
  const [codeConfirmed, setCodeConfirmed] = useState(false)
  const [pairingBusy, setPairingBusy] = useState(false)
  const [pairingError, setPairingError] = useState('')
  const pendingExtraRoutesRef = useRef<PendingExtraRoutes | null>(null)

  useEffect(() => {
    if (!isTauriRuntime()) return
    let unlistenConf: (() => void) | null = null
    void listen<{ peerDeviceId: string; peerDeviceName: string }>('pair-confirmed', (event) => {
      const extra = pendingExtraRoutesRef.current
      pendingExtraRoutesRef.current = null
      if (extra && event.payload?.peerDeviceId) {
        void saveExtraPeerRoutes(event.payload.peerDeviceId, extra).then(() => void onRefresh())
      } else {
        void onRefresh()
      }
      setGeneratedPin('')
      setOutgoingSessionId('')
      setSelectedDevice(null)
      setPairView('idle')
    }).then((fn) => {
      unlistenConf = fn
    })
    return () => {
      unlistenConf?.()
    }
  }, [onRefresh])

  const handleDirectPair = useCallback(async (parsed: ParsedPairingLink) => {
    if (!serverRunning) {
      try { await onStartServer() } catch { /* ignore */ }
    }
    const targets = buildDirectPairTargets(parsed)
    pendingExtraRoutesRef.current = {
      hosts: parsed.hosts,
      port: parsed.port,
      irohId: parsed.irohId,
      relayUrl: parsed.relayUrl,
    }
    const displayName = parsed.deviceName || parsed.hosts[0] || (parsed.irohId ? `P2P ${parsed.irohId.slice(0, 8)}` : 'Desktop')
    let lastError: unknown = null
    for (const target of targets) {
      setSelectedDevice({ name: displayName, host: target.host, port: target.port, deviceType: 'computer' })
      setPairView('pairing')
      setPairingBusy(true)
      setPairingError('')
      try {
        const session = await syncSendPairRequest({
          peerHost: target.host,
          peerPort: target.port,
          peerName: displayName,
        })
        setGeneratedPin(session.verificationCode)
        setOutgoingSessionId(session.sessionId)
        setCodeConfirmed(false)
        setPairView('confirming')
        setPairingBusy(false)
        await onRefresh()
        return
      } catch (err) {
        lastError = err
      }
    }
    setPairingBusy(false)
    pendingExtraRoutesRef.current = null
    setPairView('idle')
    throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Connection failed'))
  }, [onRefresh, onStartServer, serverRunning])

  const handleDirectSubmit = useCallback(async () => {
    setDirectError('')
    const parsed = parsePairingQrPayload(directInput)
    if (!parsed) {
      setDirectError(directConnectHint)
      return
    }
    setDirectBusy(true)
    try {
      await handleDirectPair(parsed)
      setDirectInput('')
    } catch (err) {
      setDirectError(formatCompanionError(err, locale))
    } finally {
      setDirectBusy(false)
    }
  }, [directConnectHint, directInput, handleDirectPair, locale])

  const handleConfirmCode = useCallback(async () => {
    try {
      await syncResolveOutgoingPair({ sessionId: outgoingSessionId, accepted: true })
      setCodeConfirmed(true)
    } catch (err) {
      setPairingError(String(err))
    }
  }, [outgoingSessionId])

  const handleCancelPair = useCallback(() => {
    if (outgoingSessionId) {
      void syncResolveOutgoingPair({ sessionId: outgoingSessionId, accepted: false }).catch(() => {})
      setOutgoingSessionId('')
    }
    setSelectedDevice(null)
    setPairingError('')
    setGeneratedPin('')
    setPairView('idle')
  }, [outgoingSessionId])

  return {
    directInput,
    setDirectInput,
    directBusy,
    setDirectBusy,
    directError,
    setDirectError,
    pairView,
    setPairView,
    selectedDevice,
    generatedPin,
    codeConfirmed,
    pairingBusy,
    setPairingBusy,
    pairingError,
    setPairingError,
    handleDirectPair,
    handleDirectSubmit,
    handleConfirmCode,
    handleCancelPair,
  }
}
