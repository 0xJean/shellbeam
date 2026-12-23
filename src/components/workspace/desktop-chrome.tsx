import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  AppWindow,
  BookOpen,
  Check,
  Columns2,
  Grid2X2,
  Image,
  Laptop,
  LayoutGrid,
  Maximize2,
  Minus,
  Monitor,
  Palette,
  PanelLeft,
  Search,
  Settings2,
  Settings,
  Boxes,
  ChartNoAxesCombined,
  Container,
  Folder,
  ScrollText,
  SquareTerminal,
  Server,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react'
import { t, useT } from '@/lib/i18n'
import { openSettingsCategory } from '@/lib/settings-request'
import type { WorkspaceAppId } from '@/lib/workspace'
import logo from '@/assets/logo.png'
import { DesktopBadge } from './workspace-artwork'
import { DesktopWallpaper } from './desktop-wallpaper'
import { appLabel } from './desktop-apps'

const apps: WorkspaceAppId[] = [
  'terminal',
  'fileSystem',
  'fileTransfer',
  'browser',
  'charts',
  'assetInventory',
  'processes',
  'services',
  'network',
  'logs',
  'docker',
  'scheduledTasks',
  'sitesSsl',
  'toolManager',
]
const dockApps: Partial<Record<WorkspaceAppId, LucideIcon>> = {
  terminal: SquareTerminal,
  fileTransfer: Folder,
  charts: ChartNoAxesCombined,
  services: Boxes,
  logs: ScrollText,
  docker: Container,
}
const pins = Object.keys(dockApps) as WorkspaceAppId[]
const orderKey = 'shellbeam.workspace.icon-order'
const wallKey = 'shellbeam.workspace.wallpaper'

function readOrder() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(orderKey) ?? '[]')
    if (Array.isArray(saved))
      return [...new Set([...saved.filter((app): app is WorkspaceAppId => apps.includes(app)), ...apps])]
  } catch {
    /* A missing or unreadable preference uses the default order. */
  }
  return apps
}

function DesktopIcons({ open, onSelect }: { open: Set<WorkspaceAppId>; onSelect: (app: WorkspaceAppId) => void }) {
  const [order, setOrder] = useState(readOrder)
  const touch = useRef(false)
  function swap(a: WorkspaceAppId, b: string) {
    const from = order.find((app) => app === b)
    if (!from || a === from) return
    const next = order.map((app) => (app === a ? from : app === from ? a : app))
    setOrder(next)
    try {
      localStorage.setItem(orderKey, JSON.stringify(next))
    } catch {
      /* Keep the session preference. */
    }
  }
  return (
    <nav className="os-icons" aria-label={t('workspace.layout.apps')} data-testid="workspace-desktop-rail">
      {order.map((app) => (
        <button
          key={app}
          type="button"
          aria-label={appLabel(app)}
          title={t('workspace.desktop.open', { app: appLabel(app) })}
          data-app={app}
          data-open={open.has(app) || undefined}
          draggable
          onDragStart={(event) => event.dataTransfer.setData('text/sb-icon', app)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            swap(app, event.dataTransfer.getData('text/sb-icon'))
          }}
          onPointerDown={(event) => {
            touch.current = event.pointerType === 'touch'
          }}
          onClick={(event) => {
            if (event.detail === 0 || touch.current) onSelect(app)
          }}
          onDoubleClick={() => {
            if (!touch.current) onSelect(app)
          }}
        >
          <DesktopBadge app={app} />
          <b>{appLabel(app)}</b>
        </button>
      ))}
    </nav>
  )
}

function Clock({ large = false }: { large?: boolean }) {
  const { locale } = useT()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <time data-testid={large ? undefined : 'workspace-desktop-clock'} className={large ? 'ds-bigtime' : undefined}>
      <span>{now.toLocaleDateString(locale, { month: 'short', day: 'numeric', weekday: 'short' })}</span>
      <b>{now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}</b>
    </time>
  )
}

export interface DesktopWindowState {
  app: WorkspaceAppId
  moved?: boolean
  x: number
  y: number
  width?: number
  height?: number
  z: number
  minimized: boolean
  maximized: boolean
}
type Menu = 'start' | 'view' | 'windows' | 'launch' | 'context'
interface ChromeProps {
  current: WorkspaceAppId
  windows: DesktopWindowState[]
  tiled: boolean
  host: ReactNode
  onNavigate?: (page: 'dashboard' | 'hosts' | 'guide' | 'settings') => void
  onOpen: (app: WorkspaceAppId) => void
  onHide: (app: WorkspaceAppId) => void
  onMaximize: (app: WorkspaceAppId) => void
  onClose: (app: WorkspaceAppId) => void
  onArrange: () => void
  onAssistant?: () => void
  onList: () => void
  surfaceVisible: boolean
  children: (unobstructed: boolean) => ReactNode
}

export function DesktopChrome({
  current,
  windows,
  tiled,
  host,
  onNavigate,
  onOpen,
  onHide,
  onClose,
  onMaximize,
  onArrange,
  onList,
  onAssistant,
  surfaceVisible,
  children,
}: ChromeProps) {
  const { t } = useT()
  const root = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const [wall, setWall] = useState(() => {
    try {
      const value = Number(localStorage.getItem(wallKey))
      return value === 1 || value === 2 ? value : 0
    } catch {
      return 0
    }
  })
  const launcherOpen = menu === 'launch'
  useEffect(() => {
    if (!surfaceVisible || launcherOpen) return
    // The mode switch is outside the desktop. Return '/' to the active desktop
    // on entry and when the launcher unmounts, without stealing editor focus.
    const focused = document.activeElement
    if (focused === document.body || focused?.matches('[data-workspace-mode="workspace"]')) {
      root.current?.focus({ preventScroll: true })
    }
  }, [surfaceVisible, launcherOpen])

  const active = windows.find((w) => w.app === current)
  const canTile = !!active && windows.filter((w) => !w.minimized).length === 2
  const matches = apps.filter((app) => (app + appLabel(app)).toLowerCase().includes(query.trim().toLowerCase()))
  const other = windows.map((w) => w.app).filter((app) => !pins.includes(app))
  const open = new Set(windows.map((w) => w.app))
  const changeWallpaper = () => {
    const next = (wall + 1) % 3
    setWall(next)
    try {
      localStorage.setItem(wallKey, String(next))
    } catch {
      /* Keep the session preference. */
    }
  }
  function toggle(name: Menu) {
    setQuery('')
    setMenu((old) => (old === name ? null : name))
  }
  function launch(app: WorkspaceAppId) {
    setMenu(null)
    onOpen(app)
  }
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => {
      const target = event.target
      if (
        !(target instanceof Element) ||
        !root.current?.contains(target) ||
        !target.closest('.os-pop,.os-menu-btn,.os-launch-dialog')
      )
        setMenu(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  const item = (text: string, run: () => void, Icon: LucideIcon, disabled = false, hint = '') => (
    <button
      type="button"
      key={text}
      disabled={disabled}
      onClick={() => {
        setMenu(null)
        run()
      }}
    >
      <Icon size={15} />
      <span>{text}</span>
      <small>{hint}</small>
    </button>
  )
  const openSettings = () => onNavigate ? onNavigate('settings') : openSettingsCategory('general')
  const desktopItems = (
    <>
      {item(t('workspace.desktop.home'), () => launch('overview'), Monitor)}
      {item(t('workspace.desktop.allApps'), () => toggle('launch'), LayoutGrid, false, '/')}
      <hr />
      {item(t('workspace.desktop.wallpaper'), changeWallpaper, Image)}
      {item(t('workspace.desktop.list'), onList, PanelLeft)}
      {item(t('settings.appearance'), () => openSettingsCategory('general'), Palette)}
    </>
  )
  const arrangeLabel = t(tiled ? 'workspace.desktop.cascade' : 'workspace.desktop.tile')
  function menuButton(title: ReactNode, id: Menu, items: ReactNode) {
    return (
      <div className="os-menu">
        <button type="button" aria-expanded={menu === id} onClick={() => toggle(id)} className="os-menu-btn">
          {title}
        </button>
        {menu === id && <div className="os-pop">{items}</div>}
      </div>
    )
  }
  function dockIcon(app: WorkspaceAppId) {
    const Icon = dockApps[app]
    const win = windows.find((w) => w.app === app)
    const title = win?.minimized ? t('workspace.desktop.minimized', { app: appLabel(app) }) : appLabel(app)
    return (
      <button
        key={app}
        type="button"
        data-testid={win ? 'workspace-taskbar-' + app : undefined}
        aria-label={appLabel(app)}
        title={title}
        aria-pressed={current === app}
        data-open={!!win || undefined}
        data-minimized={win?.minimized || undefined}
        onClick={() => (current === app && !win?.minimized ? onHide(app) : launch(app))}
      >
        {Icon ? <span className="ds-badge" data-art={app}><Icon /></span> : <DesktopBadge app={app} />}
        <em>{title}</em>
      </button>
    )
  }
  return (
    <div
      ref={root}
      data-testid="workspace-desktop-shell"
      className="workspace-desktop h-full min-h-0 w-full min-w-0 flex-1 overflow-hidden bg-workspace-desktop-wallpaper text-foreground"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          surfaceVisible &&
          event.key === '/' &&
          !event.repeat &&
          !event.nativeEvent.isComposing &&
          !event.defaultPrevented &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !(event.target as Element).closest('input,textarea,[contenteditable],.os-window')
        ) {
          event.preventDefault()
          toggle('launch')
        }
      }}
      onContextMenu={(event) => {
        if ((event.target as Element).closest('.os-window,.os-bar,.os-deck,.os-pop,.os-launch-dialog,.os-widgets')) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        setPosition({
          left: Math.max(0, Math.min(event.clientX - bounds.left, bounds.width - 238)),
          top: Math.max(0, Math.min(event.clientY - bounds.top, bounds.height - 205)),
        })
        setMenu('context')
      }}
    >
      <DesktopWallpaper wall={wall} />
      <header className="os-bar" inert={menu === 'launch'}>
        <div className="os-start">
          {menuButton(
            <>
              <img src={logo} alt="ShellBeam" />
              <strong>{current === 'overview' ? t('workspace.desktop.desktop') : appLabel(current)}</strong>
            </>,
            'start',
            <>
              {onNavigate && (
                <>
                  {item(t('tab.dashboard'), () => onNavigate('dashboard'), Grid2X2)}
                  {item(t('nav.hosts'), () => onNavigate('hosts'), Laptop)}
                  {item(t('workspace.desktop.guide'), () => onNavigate('guide'), BookOpen)}
                  <hr />
                </>
              )}
              {item(
                t('nav.settings'),
                openSettings,
                Settings2
              )}
            </>
          )}
          {menuButton(t('workspace.desktop.view'), 'view', desktopItems)}
          {menuButton(
            t('workspace.desktop.window'),
            'windows',
            <>
              {item(t('workspace.desktop.minimizeWindow'), () => onHide(current), Minus, !active)}
              {item(
                t(active?.maximized ? 'workspace.desktop.restoreWindow' : 'workspace.desktop.maximizeWindow'),
                () => onMaximize(current),
                Maximize2,
                !active
              )}
              {item(arrangeLabel, onArrange, Columns2, !canTile)}
              {item(t('common.close'), () => onClose(current), X, !active)}
              {windows.length > 0 && <hr />}
              {windows.map((w) =>
                item(
                  w.minimized ? t('workspace.desktop.minimized', { app: appLabel(w.app) }) : appLabel(w.app),
                  () => launch(w.app),
                  current === w.app ? Check : AppWindow
                )
              )}
            </>
          )}
        </div>
        {host}
        <div className="os-tray">
          <button
            type="button"
            aria-label={t('workspace.desktop.search')}
            title={t('workspace.desktop.search') + ' (/)'}
            className="os-menu-btn"
            onClick={() => toggle('launch')}
          >
            <Search size={15} />
          </button>
          {canTile && (
            <button
              type="button"
              className="tile-choice"
              onClick={onArrange}
              title={arrangeLabel}
              aria-label={arrangeLabel}
              aria-pressed={tiled}
            >
              <Columns2 size={15} />
            </button>
          )}
          <button
            type="button"
            data-testid="workspace-layout-list"
            title={t('workspace.desktop.list')}
            onClick={onList}
          >
            <PanelLeft size={15} />
            {t('workspace.layout.list')}
          </button>
          <button type="button" onClick={() => launch('overview')} aria-label={t('workspace.desktop.home')} title={t('workspace.desktop.home')} aria-pressed={current === 'overview'}>
            <Monitor size={16} />
          </button>
          <Clock />
        </div>
      </header>
      {menu === 'context' && (
        <div className="os-pop" style={position}>
          {desktopItems}
        </div>
      )}
      <div className="os-surface" data-home={current === 'overview' || undefined} inert={menu === 'launch'}>
        {current === 'overview' && (
          <div className="os-time">
            <Clock large />
          </div>
        )}
        <DesktopIcons open={open} onSelect={launch} />
        {/* Native browser views composite above React menus regardless of z-index. */}
        {children(surfaceVisible && menu === null)}
      </div>
      <div
        className="os-deck w-full min-w-0 bg-[var(--workspace-surface-900)]"
        data-testid="workspace-desktop-taskbar"
        inert={menu === 'launch'}
      >
        <div className="os-dock" style={{ '--dock-count': pins.length + other.length + (onAssistant ? 3 : 2) } as CSSProperties}>
          <button
            type="button"
            aria-label={t('workspace.desktop.allApps')}
            className="os-menu-btn"
            onClick={() => toggle('launch')}
          >
            <span className="ds-badge" data-art="launcher"><Server /></span>
            <em>{t('workspace.desktop.allApps')}</em>
          </button>
          {pins.map(dockIcon)}
          {other.length > 0 && <span className="os-separator" />}
          {other.map(dockIcon)}
          <span className="os-separator" />
          {onAssistant && (
            <button type="button" onClick={onAssistant} aria-label={t('tab.aiAssistant')}>
              <span className="ds-badge" data-art="assistant"><Sparkles /></span>
              <em>{t('tab.aiAssistant')}</em>
            </button>
          )}
          <button type="button" onClick={openSettings} aria-label={t('nav.settings')}>
            <span className="ds-badge" data-art="settings"><Settings /></span>
            <em>{t('nav.settings')}</em>
          </button>
        </div>
      </div>
      {menu === 'launch' && (
        <div className="os-curtain">
          <section
            className="os-launch-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t('workspace.desktop.allApps')}
          >
            <label className="ds-find">
              <Search size={17} />
              <input
                autoFocus
                aria-label={t('workspace.desktop.search')}
                placeholder={t('workspace.desktop.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length) launch(matches[0])
                }}
              />
              <button type="button" aria-label={t('common.close')} onClick={() => setMenu(null)}>
                <X size={16} />
              </button>
            </label>
            <div className="os-palette">
              {matches.map((app) => (
                <button type="button" key={app} onClick={() => launch(app)}>
                  <DesktopBadge app={app} />
                  <span>{appLabel(app)}</span>
                </button>
              ))}
              {!matches.length && <p className="os-none">{t('workspace.desktop.empty')}</p>}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
