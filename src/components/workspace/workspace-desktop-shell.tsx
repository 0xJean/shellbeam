import '@/styles/workspace-desktop.css'
import { sendInteractiveInput } from '@/lib/interactive-session'
import type { HostProfile } from '@/lib/hosts'
import { t } from '@/lib/i18n'
import { useHostNetworkMetadata, type HostNetworkDisplay } from '@/hooks/use-host-network-metadata'
import { useWorkspaceInventoryStates } from '@/lib/workspace-inventory-state'
import type { WorkspaceAppId } from '@/lib/workspace'
import type { ServerMonitorSnapshot } from '@/lib/server-monitor'
import type { WorkspaceInventory } from '@/lib/workspace-inventory'
import type { HostOpsHealthState } from '@/lib/host-ops-view'
import { cn } from '@/lib/utils'
import { formatBytesRate } from '@/lib/metric-series'
import { Copy, Minus, Square, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { appLabel } from './desktop-apps'
import { DesktopChrome, type DesktopWindowState } from './desktop-chrome'
import { DesktopBadge } from './workspace-artwork'
import { WindowResizeHandle } from './window-resize-handle'
import { WorkspaceAppList } from './workspace-app-grid'
import { WorkspaceLayoutToggle } from './workspace-layout-toggle'
import { useWorkspaceLayout } from '@/lib/workspace-layout'
import { WorkspaceAppContent } from './workspace-app-content'
import { WorkspaceRecommendationsPanel } from './workspace-recommendations-panel'
import { WorkspaceListOverview } from './workspace-list-overview'
import { WorkspaceHostCard } from './workspace-host-card'
import { useWorkspaceProviderState } from '@/lib/workspace-provider-state'
import { healthDotClass } from '@/lib/workspace-overview-display'
import { getWorkspaceInventoryHostKey } from '@/lib/workspace-inventory'
import { HostMetadataLine, resolveHostForDisplay } from '../host-display-meta'
import { SessionVaultMismatchCard } from './session-state-card'
import { PanelResizeHandle } from '@/components/ui/panel-resize-handle'
import { useResizablePanel } from '@/hooks/use-resizable-panel'

interface WorkspaceDesktopShellProps {
  activeVaultId?: string
  sessionVaultId?: string
  sessionId: string
  hostName: string
  hostAddress: string
  hostId?: string | null
  hosts?: HostProfile[]
  resolveAuthSecret?: (host: HostProfile) => Promise<string>
  activeApp: WorkspaceAppId
  onSelectApp: (app: WorkspaceAppId) => void
  onNavigate?: (page: 'dashboard' | 'hosts' | 'guide' | 'settings') => void
  onOpenTerminal?: (host: HostProfile) => void
  onOpenProviderConsole?: (url: string, host: HostProfile) => void
  onEditHost?: (host: HostProfile) => void
  onBrowserCloseRequest?: () => void
  surfaceVisible?: boolean
}

/** Windows stay to the right of the two-column icon rail (16px inset + 168px rail + gap). */
const DESKTOP_ICON_RAIL_WIDTH = 200
const DESKTOP_WINDOW_MAX_WIDTH = 1080
const DESKTOP_WINDOW_MAX_HEIGHT = 720
const DESKTOP_BROWSER_WINDOW_MAX_WIDTH = 1180
const DESKTOP_BROWSER_WINDOW_MAX_HEIGHT = 760

/** New windows cascade down and to the right from beside the rail, so each title bar stays reachable. */
function cascadePosition(openCount: number) {
  const step = openCount % 6
  return { x: DESKTOP_ICON_RAIL_WIDTH + 14 + step * 32, y: 24 + step * 28 }
}

function getDesktopWindowFrame(app: WorkspaceAppId) {
  if (app === 'browser') {
    return {
      width: `min(${DESKTOP_BROWSER_WINDOW_MAX_WIDTH}px, calc(100% - 14rem))`,
      height: `min(${DESKTOP_BROWSER_WINDOW_MAX_HEIGHT}px, calc(100% - 4rem))`,
    }
  }

  return {
    width: `min(${DESKTOP_WINDOW_MAX_WIDTH}px, calc(100% - 15rem))`,
    height: `min(${DESKTOP_WINDOW_MAX_HEIGHT}px, calc(100% - 5rem))`,
  }
}

function meterTone(percent: number) {
  if (percent >= 90) return 'bg-[var(--workspace-status-bad)]'
  if (percent >= 75) return 'bg-[var(--workspace-status-warn)]'
  return 'bg-[var(--workspace-status-good)]'
}

/** The four live readings on the desktop home: CPU, memory, disk and download rate. */
function DesktopMetrics({ snapshot }: { snapshot: ServerMonitorSnapshot | null }) {
  const percent = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? null : value)
  const rx = snapshot?.networkRxBytesPerSec == null ? null : formatBytesRate(snapshot.networkRxBytesPerSec)
  const cards = [
    { key: 'cpu', label: t('workspace.status.cpu'), percent: percent(snapshot?.cpuPercent) },
    { key: 'memory', label: t('workspace.status.memory'), percent: percent(snapshot?.memoryPercent) },
    { key: 'disk', label: t('workspace.status.disk'), percent: percent(snapshot?.diskPercent) },
    { key: 'network', label: t('workspace.status.network'), percent: null, value: rx ? `↓${rx}` : null },
  ]
  return (
    <div data-testid="workspace-desktop-metrics" className="os-metrics grid grid-cols-4 gap-2.5">
      {cards.map((card) => {
        const value = card.value ?? (card.percent == null ? null : `${Math.round(card.percent)}%`)
        return (
          <div key={card.key} className="sb-card min-w-0 px-3.5 py-3">
            <span className="text-xs text-[var(--workspace-text-muted)]">{card.label}</span>
            <b className="mb-2 mt-[3px] block truncate text-[17px] font-semibold text-[var(--workspace-text-strong)]">{value ?? '—'}</b>
            <div className="h-1 overflow-hidden rounded-full bg-[var(--workspace-surface-800)]">
              {card.percent != null && <i className={cn('block h-full rounded-full', meterTone(card.percent))} style={{ width: `${Math.max(0, Math.min(100, card.percent))}%` }} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

interface DesktopHomeProps {
  hostName: string
  hostAddress: string
  host: HostProfile | null
  hosts: HostProfile[]
  vaultId?: string
  network?: HostNetworkDisplay
  inventory?: WorkspaceInventory
  health?: HostOpsHealthState
  snapshot: ServerMonitorSnapshot | null
  showIntro: boolean
  onCloseIntro: () => void
  onSelectApp: (app: WorkspaceAppId) => void
  mismatch?: ReactNode
}

/** v3 desktop home: host intro, four live metrics and the suggestions card, beside the icon rail. */
function DesktopHome({ hostName, hostAddress, host, hosts, vaultId, network, inventory, health, snapshot, showIntro, onCloseIntro, onSelectApp, mismatch }: DesktopHomeProps) {
  return (
    <div data-testid="workspace-desktop-home" className="os-home absolute z-[2] flex flex-col gap-3 overflow-y-auto">
      {showIntro && (
        <section className="sb-card px-[18px] py-4">
          <div className="flex justify-between gap-2.5">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-[var(--workspace-text-muted)]">{t('workspace.desktop.desktop')}</span>
              <h2 className="mt-1 flex min-w-0 items-center gap-2.5 text-2xl font-semibold text-[var(--workspace-text-strong)]">
                <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', healthDotClass(health))} aria-hidden="true" />
                <span className="truncate">{hostName}</span>
              </h2>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--workspace-text-muted)]">
                <span>{host?.username ? `${host.username}@${hostAddress}` : hostAddress}</span>
                <HostMetadataLine network={network} resource={inventory?.resource} className="text-[12.5px] text-[var(--workspace-text-muted)]" itemClassName="max-w-[12rem]" iconClassName="h-3.5 w-3.5" />
                <span>{t('workspace.desktop.ready')}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseIntro}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-800)] hover:text-[var(--workspace-text-strong)]"
              aria-label={t('workspace.desktop.closeIntro')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}
      {mismatch ?? (
        <>
          <DesktopMetrics snapshot={snapshot} />
          <WorkspaceRecommendationsPanel variant="desktop" host={host} hosts={hosts} vaultId={vaultId} onSelectApp={onSelectApp} footer={t('workspace.desktop.hint')} />
        </>
      )}
    </div>
  )
}

const WINDOW_BUTTON = 'flex h-7 w-7 items-center justify-center rounded-md text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-800)] hover:text-[var(--workspace-text-strong)]'

export function WorkspaceDesktopShell({
  activeVaultId,
  sessionVaultId,
  sessionId,
  hostName,
  hostAddress,
  hostId,
  hosts = [],
  resolveAuthSecret,
  activeApp,
  onSelectApp,
  onNavigate,
  onOpenTerminal,
  onOpenProviderConsole,
  onEditHost,
  onBrowserCloseRequest,
  surfaceVisible = true,
}: WorkspaceDesktopShellProps) {
  const { layout, setLayout } = useWorkspaceLayout()
  const listSidebarResize = useResizablePanel({
    storageKey: 'workspaceListSidebar',
    defaultSize: 248,
    minSize: 168,
    maxSize: 360,
    edge: 'right',
  })
  const [diagnosticLogUnit, setDiagnosticLogUnit] = useState('')
  function openDiagnosticLogs(serviceName: string) { setDiagnosticLogUnit(serviceName); onSelectApp('logs') }
  function openDiagnosticTerminal(command: string) {
    onSelectApp('terminal')
    void sendInteractiveInput(sessionId, command).catch(() => {})
  }

  const isOverview = activeApp === 'overview'
  const [showIntroPanel, setShowIntroPanel] = useState(true)
  const [windows, setWindows] = useState<DesktopWindowState[]>([])
  const desktopSurfaceRef = useRef<HTMLDivElement>(null)
  const [tilePair, setTilePair] = useState<WorkspaceAppId[]>([])
  const dragRef = useRef<{ app: WorkspaceAppId; offsetX: number; offsetY: number; width: number; height: number } | null>(null)
  const zCounterRef = useRef(3)
  const sessionVaultMismatch = sessionVaultId !== undefined && sessionVaultId !== activeVaultId
  const activeHost = sessionVaultMismatch ? null : resolveHostForDisplay(hosts, hostId, hostAddress)
  const inventoryStates = useWorkspaceInventoryStates()
  const networkByAddress = useHostNetworkMetadata(hosts.map((host) => host.address))
  const providerView = useWorkspaceProviderState({ host: activeHost ?? null, hosts, vaultId: activeVaultId }).view
  const health = providerView?.health.state
  const activeNetwork = activeHost ? networkByAddress[activeHost.address] : undefined
  const activeInventory = activeHost ? inventoryStates[getWorkspaceInventoryHostKey(activeHost)]?.inventory : undefined

  useEffect(() => {
    if (activeApp === 'overview') return
    setWindows((prev) => {
      const nextZ = ++zCounterRef.current
      if (prev.some((windowState) => windowState.app === activeApp)) {
        return prev.map((windowState) =>
          windowState.app === activeApp ? { ...windowState, z: nextZ, minimized: false } : windowState,
        )
      }
      const position = cascadePosition(prev.length)
      return [...prev, { app: activeApp, x: position.x, y: position.y, z: nextZ, minimized: false, maximized: false }]
    })
  }, [activeApp])

  function renderApp(app: WorkspaceAppId, visible = surfaceVisible) {
    return (
      <WorkspaceAppContent
        app={app}
        presentation="window"
        sessionId={sessionId}
        sessionVaultMismatch={sessionVaultMismatch}
        activeVaultId={activeVaultId}
        hostId={hostId}
        hostAddress={hostAddress}
        activeHost={activeHost}
        hosts={hosts}
        surfaceVisible={visible}
        diagnosticLogUnit={diagnosticLogUnit}
        resolveAuthSecret={resolveAuthSecret}
        onSelectApp={onSelectApp}
        onOpenTerminal={onOpenTerminal}
        onOpenProviderConsole={onOpenProviderConsole}
        onEditHost={onEditHost}
        onBrowserCloseRequest={onBrowserCloseRequest}
        openDiagnosticLogs={openDiagnosticLogs}
        openDiagnosticTerminal={openDiagnosticTerminal}
      />
    )
  }

  function focusWindow(app: WorkspaceAppId) {
    const nextZ = ++zCounterRef.current
    setWindows((prev) => prev.map((windowState) => (
      windowState.app === app ? { ...windowState, z: nextZ, minimized: false } : windowState
    )))
    onSelectApp(app)
  }

  /** The window to bring forward when the current one goes away, or the desktop when none is left. */
  function nextFrontApp(remaining: DesktopWindowState[]) {
    return remaining.filter((windowState) => !windowState.minimized).sort((a, b) => b.z - a.z)[0]?.app ?? 'overview'
  }

  function closeWindow(app: WorkspaceAppId) {
    if (tilePair.includes(app)) setTilePair([])
    const remaining = windows.filter((windowState) => windowState.app !== app)
    setWindows(remaining)
    if (app === activeApp) onSelectApp(nextFrontApp(remaining))
  }

  function minimizeWindow(app: WorkspaceAppId) {
    const next = windows.map((windowState) => (windowState.app === app ? { ...windowState, minimized: true } : windowState))
    setWindows(next)
    if (app === activeApp) onSelectApp(nextFrontApp(next))
  }

  function toggleMaximize(app: WorkspaceAppId) {
    setTilePair([])
    setWindows((prev) => prev.map((windowState) => (
      windowState.app === app ? { ...windowState, maximized: !windowState.maximized } : windowState
    )))
    if (app !== activeApp) focusWindow(app)
  }

  const visibleWindows = windows.filter((entry) => !entry.minimized)
  const tiled = visibleWindows.length === 2 && visibleWindows.every((entry) => tilePair.includes(entry.app))

  function arrangeWindows() {
    setTilePair(tiled ? [] : visibleWindows.map((entry) => entry.app))
    setWindows((prev) => prev.map((entry) => entry.minimized ? entry : { ...entry, maximized: false }))
  }

  function resizeWindow(app: WorkspaceAppId, width?: number, height?: number) {
    setWindows((prev) => prev.map((entry) => entry.app === app ? { ...entry, width, height } : entry))
  }

  function beginDrag(app: WorkspaceAppId, frame: HTMLElement, clientX: number, clientY: number) {
    if (!tiled && !windows.find((entry) => entry.app === app)?.maximized) {
      dragRef.current = {
        app,
        offsetX: clientX - frame.offsetLeft,
        offsetY: clientY - frame.offsetTop,
        width: frame.offsetWidth,
        height: frame.offsetHeight,
      }
    }
    if (app !== activeApp) focusWindow(app)
  }

  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag) return
      const bounds = desktopSurfaceRef.current?.getBoundingClientRect()
      const surfaceWidth = bounds?.width ?? window.innerWidth
      const surfaceHeight = bounds?.height ?? window.innerHeight
      const maxX = Math.max(0, surfaceWidth - drag.width)
      const maxY = Math.max(0, surfaceHeight - drag.height)

      setWindows((prev) => prev.map((windowState) => (
        windowState.app === drag.app
          ? {
              ...windowState,
              x: Math.min(Math.max(0, event.clientX - drag.offsetX), maxX),
              y: Math.min(Math.max(0, event.clientY - drag.offsetY), maxY),
            }
          : windowState
      )))
    }

    function handlePointerUp() {
      dragRef.current = null
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [])

  if (layout === 'list') {
    return (
      <div data-testid="workspace-list-shell" className="workspace-catalog flex h-full min-h-0 w-full min-w-0 flex-1 overflow-hidden bg-[var(--workspace-content-bg)] text-foreground">
        <aside style={{ width: `${listSidebarResize.size}px` }} className="flex shrink-0 flex-col overflow-y-auto px-2.5 py-3.5">
          <WorkspaceHostCard hostName={hostName} hostAddress={hostAddress} host={activeHost ?? null} network={activeNetwork} resource={activeInventory?.resource} health={health}>
            <WorkspaceLayoutToggle layout={layout} onChange={setLayout} full />
          </WorkspaceHostCard>
          <WorkspaceAppList activeApp={activeApp} onSelectApp={onSelectApp} />
        </aside>
        <PanelResizeHandle
          testId="workspace-sidebar-resize-handle"
          label={t('panel.resizeHint')}
          dragging={listSidebarResize.dragging}
          {...listSidebarResize.handleProps}
        />
        <main className="min-h-0 min-w-0 flex-1 overflow-auto p-5">
          {isOverview ? (
            sessionVaultMismatch
              ? <SessionVaultMismatchCard sessionId={sessionId} onContinueInTerminal={() => onSelectApp('terminal')} className="p-0" />
              : <WorkspaceListOverview activeVaultId={activeVaultId} hostName={hostName} hostAddress={hostAddress} host={activeHost ?? null} hosts={hosts} network={activeNetwork} inventory={activeInventory} resolveAuthSecret={resolveAuthSecret} onSelectApp={onSelectApp} />
          ) : <div className="h-full min-h-[28rem]">{renderApp(activeApp)}</div>}
        </main>
      </div>
    )
  }

  const hostTarget = `${hostName} · ${hostAddress}`

  return (
    <DesktopChrome
      current={activeApp} windows={windows} tiled={tiled} onNavigate={onNavigate} surfaceVisible={surfaceVisible}
      onOpen={(app) => app === 'overview' ? onSelectApp('overview') : focusWindow(app)}
      onHide={minimizeWindow} onClose={closeWindow} onMaximize={toggleMaximize}
      onArrange={arrangeWindows} onList={() => setLayout('list')}
      host={(
        <span data-testid="workspace-desktop-host-status" className="os-host">
          <span className={cn('h-2 w-2 shrink-0 rounded-full', healthDotClass(health))} aria-hidden="true" />
          <span className="truncate">{hostName} · {t(health === 'offline' || health === 'jump-unavailable' ? 'workspace.desktop.unreachable' : 'workspace.desktop.connected')}</span>
        </span>
      )}
    >
      {(unobstructed) => (
        <div ref={desktopSurfaceRef} className="os-frames">
          {isOverview && (
            <DesktopHome
              hostName={hostName}
              hostAddress={hostAddress}
              host={activeHost ?? null}
              hosts={hosts}
              vaultId={activeVaultId}
              network={activeNetwork}
              inventory={activeInventory}
              health={health}
              snapshot={providerView?.metrics ?? null}
              showIntro={showIntroPanel}
              onCloseIntro={() => setShowIntroPanel(false)}
              onSelectApp={onSelectApp}
              mismatch={sessionVaultMismatch ? <SessionVaultMismatchCard sessionId={sessionId} onContinueInTerminal={() => onSelectApp('terminal')} className="p-0" /> : undefined}
            />
          )}

          {windows.map((windowState) => {
            const { app } = windowState
            const front = app === activeApp
            const label = appLabel(app)
            const tile = tiled && tilePair.includes(app)
            const frame = getDesktopWindowFrame(app)
            const width = windowState.width ? windowState.width + 'px' : frame.width
            const height = windowState.height ? windowState.height + 'px' : frame.height
            return (
              <section
                key={app}
                data-testid={`workspace-desktop-window-${app}`}
                data-front={front || undefined}
                data-max={windowState.maximized || undefined}
                data-tile={tile || undefined}
                aria-label={label}
                hidden={isOverview || windowState.minimized}
                className={cn(
                  // The display class must follow `hidden`, or `flex` would keep a hidden window on screen.
                  isOverview || windowState.minimized ? 'hidden' : 'flex',
                  'os-window absolute flex-col overflow-hidden',
                )}
                style={windowState.maximized
                  ? { inset: 0, zIndex: windowState.z }
                  : tile
                    ? { left: tilePair[0] === app ? 0 : 'calc(50% + 3px)', top: 0, width: 'calc(50% - 3px)', height: '100%', zIndex: windowState.z }
                    : {
                        left: 'clamp(0px, ' + windowState.x + 'px, 100% - ' + width + ')',
                        top: 'clamp(0px, ' + windowState.y + 'px, 100% - ' + height + ')',
                        width, height, zIndex: windowState.z,
                      }}
              >
                <div
                  data-caption=""
                  className={cn('touch-none', !windowState.maximized && !tile && 'cursor-move')}
                  onPointerDown={(event) => {
                    if ((event.target as HTMLElement).closest('button')) return
                    beginDrag(app, event.currentTarget.parentElement!, event.clientX, event.clientY)
                  }}
                  onDoubleClick={(event) => {
                    if (!(event.target as HTMLElement).closest('button')) toggleMaximize(app)
                  }}
                >
                  <DesktopBadge app={app} />
                  <b className="shrink-0 font-semibold text-[var(--workspace-text-strong)]">{label}</b>
                  <span className="min-w-0 truncate text-[11.5px] text-[var(--workspace-text-muted)]">{hostTarget}</span>
                  <span className={cn(
                    'ml-1 shrink-0 rounded-md px-1.5 text-[11px] leading-5',
                    front ? 'bg-[var(--workspace-status-good-bg)] text-[var(--workspace-status-good-text)]' : 'bg-[var(--workspace-surface-800)] text-[var(--workspace-text-muted)]',
                  )}>
                    {t(front ? 'workspace.desktop.currentWindow' : 'workspace.desktop.backgroundWindow')}
                  </span>
                  <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <button type="button" onClick={() => minimizeWindow(app)} className={WINDOW_BUTTON} aria-label={t('workspace.desktop.minimizeWindow')} title={t('workspace.desktop.minimizeWindow')}>
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleMaximize(app)}
                      className={WINDOW_BUTTON}
                      aria-label={t(windowState.maximized ? 'workspace.desktop.restoreWindow' : 'workspace.desktop.maximizeWindow')}
                      title={t(windowState.maximized ? 'workspace.desktop.restoreWindow' : 'workspace.desktop.maximizeWindow')}
                    >
                      {windowState.maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => closeWindow(app)}
                      className={cn(WINDOW_BUTTON, 'hover:bg-[var(--workspace-status-bad-bg)] hover:text-[var(--workspace-status-bad-text)]')}
                      aria-label={t('workspace.desktop.closeWindow', { app: label })}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div
                  data-testid="workspace-window-body"
                  className={cn(
                    'os-body min-h-0 flex-1',
                    app === 'browser'
                      ? 'overflow-hidden p-0'
                      : 'overflow-auto p-4 md:p-5',
                  )}
                  onMouseDown={() => { if (!front) focusWindow(app) }}
                >
                  {renderApp(app, unobstructed && !isOverview && !windowState.minimized && (front || tile))}
                </div>
                {!windowState.maximized && !tile && (
                  <WindowResizeHandle
                    onFocus={() => { if (!front) focusWindow(app) }}
                    onResize={(width, height) => resizeWindow(app, width, height)}
                  />
                )}
              </section>
            )
          })}
        </div>
      )}
    </DesktopChrome>
  )
}
