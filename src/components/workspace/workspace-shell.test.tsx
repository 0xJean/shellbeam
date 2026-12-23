import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hostConnectionKey, type HostProfile } from '@/lib/hosts'
import { TERMINAL_AI_TOGGLE_EVENT } from '@/lib/terminal-events'
import { WORKSPACE_APPS } from '@/lib/workspace'
import { WorkspaceShell } from './workspace-shell'

vi.mock('@/lib/sessions', () => ({
  runSshCommand: vi.fn(async () => ({
    stdout: 'nginx started',
    stderr: '',
    exitCode: 0,
    durationMs: 12,
  })),
}))

vi.mock('./workspace-file-transfer-app', () => ({
  WorkspaceFileTransferApp: () => <div>Mock File Transfer App</div>,
}))

vi.mock('./workspace-file-system-app', () => ({
  WorkspaceFileSystemApp: () => <div>Mock File System App</div>,
}))

vi.mock('./workspace-tool-manager-app', () => ({
  WorkspaceToolManagerApp: ({ vaultId }: { vaultId?: string }) => <div data-testid="workspace-tool-manager-app" data-vault={vaultId}>Mock Tool Manager App</div>,
}))

vi.mock('./workspace-asset-inventory-app', () => ({
  WorkspaceAssetInventoryApp: ({
    hosts = [],
    onOpenTerminal,
    onEditHost,
  }: {
    hosts?: Array<{ id: string }>
    onOpenTerminal?: (host: { id: string }) => void
    onEditHost?: (host: { id: string }) => void
  }) => (
    <div>
      <button type="button" data-testid="workspace-asset-inventory-app" onClick={() => hosts[0] && onOpenTerminal?.(hosts[0])}>Mock Asset Inventory App</button>
      <button type="button" data-testid="workspace-asset-edit" onClick={() => hosts[0] && onEditHost?.(hosts[0])}>Mock Asset Edit</button>
    </div>
  ),
}))

describe('workspace shell', () => {
  // These cover the windowed desktop layout; the list layout is the default.
  beforeEach(() => { localStorage.setItem('shellbeam.workspace.layout', 'desktop') })
  const sessionId = 'session-1'
  it('blocks new operations on an old connection after the default changes or SSH is removed', () => {
    const host: HostProfile = { id: 'h', name: 'WEB', address: 'old.test', port: 22, username: 'ops', authType: 'password', group: 'Custom', tags: [], createdAt: 1, updatedAt: 1 }
    const onOpenTerminal = vi.fn(), onEditHost = vi.fn()
    const props = { sessionId, sessionConnectionKey: hostConnectionKey(host), hostId: host.id, hostName: host.name, hostAddress: host.address, mobile: false, activeApp: 'overview' as const, onSelectApp: vi.fn(), onOpenTerminal, onEditHost }
    const changed = { ...host, address: 'new.test' }
    const { rerender } = render(<WorkspaceShell {...props} hosts={[changed]} />)
    expect(screen.queryByTestId('workspace-desktop-shell')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Connect with new details' }))
    expect(onOpenTerminal).toHaveBeenCalledWith(changed)
    const pure = { ...host, connections: [], address: '', username: '', port: 0 }
    rerender(<WorkspaceShell {...props} hosts={[pure]} />)
    expect(screen.queryByRole('button', { name: 'Connect with new details' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Configure SSH' }))
    expect(onEditHost).toHaveBeenCalledWith(pure)
  })
  it('renders the desktop shell when mobile is false', () => {
    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        sessionStatus="connected"
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="overview"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByTestId('workspace-desktop-shell')).toHaveClass('w-full', 'min-w-0', 'flex-1', 'bg-workspace-desktop-wallpaper')
    expect(screen.getByTestId('workspace-desktop-taskbar')).toHaveClass('w-full', 'min-w-0', 'bg-[var(--workspace-surface-900)]')
    expect(screen.getByRole('button', { name: 'Back to desktop' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('workspace-desktop-rail')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-desktop-metrics')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-desktop-host-status')).toHaveTextContent('Production API · Connected')
    expect(screen.getAllByText('Production API').length).toBeGreaterThan(0)
  })

  it('keeps all saved desktop shortcuts and drag ordering across window changes and reopening', () => {
    const key = 'shellbeam.workspace.icon-order'
    const props = { sessionId, mobile: false, hostName: 'Web', hostAddress: 'example.test', onSelectApp: vi.fn() }
    const icons = () => within(screen.getByTestId('workspace-desktop-rail')).getAllByRole('button')
    localStorage.setItem(key, JSON.stringify(['logs', 'fileTransfer', 'logs']))
    try {
      const first = render(<WorkspaceShell {...props} activeApp="overview" />)
      expect(icons().slice(0, 2).map(icon => icon.dataset.app)).toEqual(['logs', 'fileTransfer'])
      expect(icons()).toHaveLength(WORKSPACE_APPS.length - 1)
      const dataTransfer = { setData: vi.fn(), getData: () => 'fileTransfer' }
      fireEvent.dragStart(icons()[1], { dataTransfer })
      expect(dataTransfer.setData).toHaveBeenCalledWith('text/sb-icon', 'fileTransfer')
      fireEvent.drop(icons()[0], { dataTransfer })
      expect(props.onSelectApp).not.toHaveBeenCalled()
      first.rerender(<WorkspaceShell {...props} activeApp="fileTransfer" />)
      expect(icons()[0]).toHaveAttribute('data-app', 'fileTransfer')
      first.unmount()
      render(<WorkspaceShell {...props} activeApp="overview" />)
      expect(icons().slice(0, 2).map(icon => icon.dataset.app)).toEqual(['fileTransfer', 'logs'])
      fireEvent.doubleClick(icons()[0])
      expect(props.onSelectApp).toHaveBeenCalledExactlyOnceWith('fileTransfer')
    } finally {
      localStorage.removeItem(key)
    }
  })

  it('uses the current session for assistant and chart shortcuts, and suppresses them on vault mismatch', () => {
    const props = { sessionId, mobile: false, hostName: 'Web', hostAddress: 'example.test', activeVaultId: 'v1', sessionVaultId: 'v1', onSelectApp: vi.fn() }
    const listener = vi.fn()
    window.addEventListener(TERMINAL_AI_TOGGLE_EVENT, listener)
    try {
      const view = render(<WorkspaceShell {...props} activeApp="fileTransfer" sessionStatus="closed" />)
      expect(screen.getByTestId('workspace-desktop-host-status')).toHaveTextContent('Disconnected')
      const metrics = screen.getByTestId('workspace-desktop-metrics')
      expect(metrics).not.toHaveTextContent('%')
      fireEvent.click(within(metrics).getByRole('button', { name: 'Details' }))
      expect(props.onSelectApp).toHaveBeenCalledExactlyOnceWith('charts')
      const assistants = screen.getAllByRole('button', { name: /ai assistant/i })
      expect(assistants).toHaveLength(2)
      assistants.forEach(button => fireEvent.click(button))
      expect(listener).toHaveBeenCalledTimes(2)
      for (const [event] of listener.mock.calls) expect(event.detail).toEqual({ sessionId })
      view.rerender(<WorkspaceShell {...props} activeApp="fileTransfer" activeVaultId="v2" />)
      expect(screen.queryByTestId('workspace-desktop-metrics')).toBeNull()
      expect(screen.queryByRole('button', { name: /ai assistant/i })).toBeNull()
    } finally {
      window.removeEventListener(TERMINAL_AI_TOGGLE_EVENT, listener)
    }
  })

  it('keeps background windows mounted and lets the taskbar minimize, restore and maximize them', () => {
    const onSelectApp = vi.fn()
    const props = { sessionId, mobile: false, hostName: 'Production API', hostAddress: '10.0.0.15', onSelectApp }
    const { rerender } = render(<WorkspaceShell {...props} activeApp="services" />)
    rerender(<WorkspaceShell {...props} activeApp="logs" />)

    const services = screen.getByTestId('workspace-desktop-window-services')
    const logs = screen.getByTestId('workspace-desktop-window-logs')
    expect(within(services).getByText('Background · content kept')).toBeInTheDocument()
    expect(within(logs).getByText('Current window')).toBeInTheDocument()
    expect(within(services).getByTestId('workspace-window-body')).not.toHaveTextContent(/background/i)
    expect(screen.getByTestId('workspace-taskbar-logs')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(logs).getByRole('button', { name: 'Maximize window' }))
    expect(logs).toHaveStyle({ inset: '0' })
    fireEvent.click(within(logs).getByRole('button', { name: 'Restore window' }))
    expect(logs).not.toHaveStyle({ inset: '0' })

    fireEvent.click(within(logs).getByRole('button', { name: 'Minimize window' }))
    expect(logs).not.toBeVisible()
    expect(onSelectApp).toHaveBeenLastCalledWith('services')
    expect(screen.getByTestId('workspace-taskbar-logs')).toHaveAttribute('title', 'Logs (minimized)')

    fireEvent.click(screen.getByTestId('workspace-taskbar-logs'))
    expect(onSelectApp).toHaveBeenLastCalledWith('logs')
    expect(logs).toBeVisible()
  })

  it('launches exactly the chosen app, tiles existing windows, and keeps the desktop navigable', () => {
    const onSelectApp = vi.fn()
    const onNavigate = vi.fn()
    const props = { sessionId, mobile: false, hostName: 'Test API', hostAddress: '192.0.2.1', onSelectApp, onNavigate }
    const view = render(<WorkspaceShell {...props} activeApp="overview" />)
    const rail = screen.getByTestId('workspace-desktop-rail')
    const shortcuts = within(rail).getAllByRole('button').map((button) => button.dataset.app)
    expect(shortcuts.sort()).toEqual(WORKSPACE_APPS.filter((app) => app !== 'overview').sort())
    fireEvent.doubleClick(within(rail).getByRole('button', { name: 'Services' }))
    expect(onSelectApp).toHaveBeenCalledExactlyOnceWith('services')
    view.rerender(<WorkspaceShell {...props} activeApp="services" />)
    const services = screen.getByTestId('workspace-desktop-window-services')
    expect(screen.queryByTestId('workspace-desktop-window-processes')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'All apps' }))
    const dialog = screen.getByRole('dialog', { name: 'All apps' })
    const search = within(dialog).getByRole('textbox')
    fireEvent.change(search, { target: { value: 'logs' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onSelectApp).toHaveBeenLastCalledWith('logs')
    expect(dialog).not.toBeInTheDocument()
    view.rerender(<WorkspaceShell {...props} activeApp="logs" />)
    const logs = screen.getByTestId('workspace-desktop-window-logs')
    fireEvent.click(screen.getByRole('button', { name: 'Tile side by side' }))
    expect(logs).toHaveAttribute('data-tile', 'true')
    expect(services).toHaveAttribute('data-tile', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Cascade windows' }))
    expect(services).not.toHaveAttribute('data-tile')
    fireEvent.click(within(logs).getByRole('button', { name: /close logs window/i }))
    expect(onSelectApp).toHaveBeenLastCalledWith('services')
    expect(screen.getByTestId('workspace-desktop-window-services')).toBe(services)
    fireEvent.click(screen.getByRole('button', { name: /ShellBeam Logs/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Hosts' }))
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('hosts')
  })

  it('renders the mobile shell when mobile is true', () => {
    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="overview"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByTestId('workspace-mobile-shell')).toHaveClass('bg-workspace-shell')
    expect(screen.getAllByText('Production API').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: /overview/i }).length).toBeGreaterThan(0)
  })

  it('routes app selection through the shared shell callbacks', () => {
    const onSelectApp = vi.fn()

    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="overview"
        onSelectApp={onSelectApp}
      />,
    )

    fireEvent.click(screen.getAllByRole('button', { name: /logs/i })[0])

    expect(onSelectApp).toHaveBeenCalledWith('logs')
  })

  it('lets desktop windows close back to the desktop surface', () => {
    const onSelectApp = vi.fn()

    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="services"
        onSelectApp={onSelectApp}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /close services window/i }))

    expect(onSelectApp).toHaveBeenCalledWith('overview')
  })

  it('lets mobile apps return to the home screen', () => {
    const onSelectApp = vi.fn()

    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="fileTransfer"
        onSelectApp={onSelectApp}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /back to home screen/i }))

    expect(onSelectApp).toHaveBeenCalledWith('overview')
  })

  it('keeps the file transfer window close action available when file transfer is open', () => {
    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[
          {
            id: 'host-1',
            name: 'Production API',
            address: '10.0.0.15',
            port: 22,
            username: 'root',
            group: 'Default',
            authType: 'password',
            tags: [],
            createdAt: 0,
            updatedAt: 0,
          },
        ]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="fileTransfer"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByRole('button', { name: /close file transfer window/i })).toBeInTheDocument()
  })

  it('renders the tool manager desktop window when selected', () => {
    render(
      <WorkspaceShell
        sessionId={sessionId}
        activeVaultId="tools-vault"
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[
          {
            id: 'host-1',
            name: 'Production API',
            address: '10.0.0.15',
            port: 22,
            username: 'root',
            group: 'Default',
            authType: 'password',
            tags: [],
            createdAt: 0,
            updatedAt: 0,
          },
        ]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="toolManager"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByTestId('workspace-desktop-window-toolManager')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tool-manager-app')).toHaveAttribute('data-vault', 'tools-vault')
    expect(screen.getByRole('button', { name: /close tool manager window/i })).toBeInTheDocument()
  })

  it('renders the asset inventory desktop window when selected', () => {
    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[
          {
            id: 'host-1',
            name: 'Production API',
            address: '10.0.0.15',
            port: 22,
            username: 'root',
            group: 'Default',
            authType: 'password',
            tags: [],
            createdAt: 0,
            updatedAt: 0,
          },
        ]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="assetInventory"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByTestId('workspace-desktop-window-assetInventory')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-asset-inventory-app')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /close vps assets window/i })).toBeInTheDocument()
  })

  it('routes the asset inventory terminal action through the terminal callback', () => {
    const onOpenTerminal = vi.fn()
    const host = {
      id: 'host-1',
      name: 'Production API',
      address: '10.0.0.15',
      port: 22,
      username: 'root',
      group: 'Default',
      authType: 'password' as const,
      tags: [],
      createdAt: 0,
      updatedAt: 0,
    }

    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[host]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="assetInventory"
        onSelectApp={() => {}}
        onOpenTerminal={onOpenTerminal}
      />,
    )

    fireEvent.click(screen.getByTestId('workspace-asset-inventory-app'))

    expect(onOpenTerminal).toHaveBeenCalledWith(host)
  })

  it('routes the asset inventory edit action through the edit callback', () => {
    const onEditHost = vi.fn()
    const host = {
      id: 'host-1',
      name: 'Production API',
      address: '10.0.0.15',
      port: 22,
      username: 'root',
      group: 'Default',
      authType: 'password' as const,
      tags: [],
      createdAt: 0,
      updatedAt: 0,
    }

    render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[host]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="assetInventory"
        onSelectApp={() => {}}
        onEditHost={onEditHost}
      />,
    )

    fireEvent.click(screen.getByTestId('workspace-asset-edit'))

    expect(onEditHost).toHaveBeenCalledWith(host)
  })

  it('renders file transfer, file system, and logs app shells when selected', async () => {
    const { rerender } = render(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="fileTransfer"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getAllByText('File Transfer').length).toBeGreaterThan(0)
    expect(screen.getByText(/scaffolded and ready/i)).toBeInTheDocument()

    rerender(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        activeApp="fileSystem"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getAllByText('File System').length).toBeGreaterThan(0)
    // The file transfer window stays open behind it with its own content.
    expect(within(screen.getByTestId('workspace-desktop-window-fileSystem')).getByText(/scaffolded and ready/i)).toBeInTheDocument()
    expect(screen.getAllByText(/scaffolded and ready/i)).toHaveLength(2)

    rerender(
      <WorkspaceShell
        sessionId={sessionId}
        mobile={false}
        hostName="Production API"
        hostAddress="10.0.0.15"
        hostId="host-1"
        hosts={[
          {
            id: 'host-1',
            name: 'Production API',
            address: '10.0.0.15',
            port: 22,
            username: 'root',
            group: 'Default',
            authType: 'password',
            tags: [],
            createdAt: 0,
            updatedAt: 0,
          },
        ]}
        resolveAuthSecret={async () => 'secret'}
        activeApp="logs"
        onSelectApp={() => {}}
      />,
    )

    expect(screen.getByRole('group', { name: 'Log Sources' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /run journalctl/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('nginx started')).toBeInTheDocument()
    })
  })
})

describe('workspace list layout', () => {
  beforeEach(() => { localStorage.removeItem('shellbeam.workspace.layout') })

  it('is the default PC layout and lists every app beside one panel', () => {
    const onSelectApp = vi.fn()
    render(<WorkspaceShell sessionId="session-1" mobile={false} hostName="Production API" hostAddress="10.0.0.15" activeApp="overview" onSelectApp={onSelectApp} />)
    expect(screen.getByTestId('workspace-list-shell')).toBeInTheDocument()
    expect(screen.queryByTestId('workspace-desktop-shell')).not.toBeInTheDocument()
    expect(screen.getByTestId('workspace-app-list-overview')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByTestId('workspace-app-list-processes'))
    expect(onSelectApp).toHaveBeenCalledWith('processes')
  })

  it('follows the v3 layout: host card with the layout toggle, grouped apps, overview header', () => {
    const onSelectApp = vi.fn()
    render(<WorkspaceShell sessionId="session-1" mobile={false} hostName="Production API" hostAddress="10.0.0.15" activeApp="overview" onSelectApp={onSelectApp} />)
    const card = screen.getByTestId('workspace-host-card')
    expect(card).toHaveTextContent('Production API')
    expect(within(card).getByTestId('workspace-layout-desktop')).toBeInTheDocument()
    const nav = screen.getByTestId('workspace-app-list')
    expect(nav).toHaveTextContent(/Sessions.*Observe.*Manage/)
    expect(within(nav).getAllByRole('button')).toHaveLength(15)
    expect(within(nav).getAllByRole('group')).toHaveLength(3)
    fireEvent.click(within(screen.getByTestId('workspace-list-overview')).getByRole('button', { name: 'Docker' }))
    expect(onSelectApp).toHaveBeenCalledWith('docker')
    expect(screen.getByTestId('workspace-list-overview')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Terminal' }))
    expect(onSelectApp).toHaveBeenCalledWith('terminal')
  })

  it('switches to the desktop layout and remembers the choice', () => {
    const view = render(<WorkspaceShell sessionId="session-1" mobile={false} hostName="Production API" hostAddress="10.0.0.15" activeApp="overview" onSelectApp={() => {}} />)
    fireEvent.click(screen.getByTestId('workspace-layout-desktop'))
    expect(screen.getByTestId('workspace-desktop-shell')).toBeInTheDocument()
    expect(localStorage.getItem('shellbeam.workspace.layout')).toBe('desktop')
    view.unmount()
    render(<WorkspaceShell sessionId="session-1" mobile={false} hostName="Production API" hostAddress="10.0.0.15" activeApp="overview" onSelectApp={() => {}} />)
    expect(screen.getByTestId('workspace-desktop-shell')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('workspace-layout-list'))
    expect(screen.getByTestId('workspace-list-shell')).toBeInTheDocument()
  })
})
