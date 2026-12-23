import type { HostProfile } from '@/lib/hosts'
import type { WorkspaceAppId } from '@/lib/workspace'
import { WorkspaceAssetInventoryApp } from './workspace-asset-inventory-app'
import { WorkspaceBrowserApp } from './workspace-browser-app'
import { WorkspaceChartsApp } from './workspace-charts-app'
import { WorkspaceEmptyApp } from './workspace-empty-app'
import { WorkspaceFileSystemApp } from './workspace-file-system-app'
import { WorkspaceFileTransferApp } from './workspace-file-transfer-app'
import { WorkspaceLogsApp } from './workspace-logs-app'
import { WorkspaceProcessesApp } from './workspace-processes-app'
import { WorkspaceServicesApp } from './workspace-services-app'
import { WorkspaceToolManagerApp } from './workspace-tool-manager-app'
import { DockerOpsPanel } from './docker-ops-panel'
import { NetworkOpsPanel } from './network-ops-panel'
import { ScheduledTasksPanel } from './scheduled-tasks-panel'
import { SessionVaultMismatchCard } from './session-state-card'
import { SitesSslPanel } from '../sites-ssl-panel'

export interface WorkspaceAppContentProps {
  app: WorkspaceAppId
  transferTitle?: HTMLDivElement | null
  presentation: 'window' | 'mobile'
  sessionId: string
  sessionVaultMismatch: boolean
  activeVaultId?: string
  hostId?: string | null
  hostAddress?: string | null
  activeHost: HostProfile | null
  hosts: HostProfile[]
  surfaceVisible: boolean
  diagnosticLogUnit: string
  resolveAuthSecret?: (host: HostProfile) => Promise<string>
  onSelectApp: (app: WorkspaceAppId) => void
  onOpenTerminal?: (host: HostProfile) => void
  onOpenProviderConsole?: (url: string, host: HostProfile) => void
  onEditHost?: (host: HostProfile) => void
  onBrowserCloseRequest?: () => void
  openDiagnosticLogs: (unit: string) => void
  openDiagnosticTerminal: (command: string) => void
}

export function WorkspaceAppContent({
  app,
  transferTitle,
  presentation,
  sessionId,
  sessionVaultMismatch,
  activeVaultId,
  hostId,
  hostAddress,
  activeHost,
  hosts,
  surfaceVisible,
  diagnosticLogUnit,
  resolveAuthSecret,
  onSelectApp,
  onOpenTerminal,
  onOpenProviderConsole,
  onEditHost,
  onBrowserCloseRequest,
  openDiagnosticLogs,
  openDiagnosticTerminal,
}: WorkspaceAppContentProps) {
  if (sessionVaultMismatch && app !== 'terminal') {
    return <SessionVaultMismatchCard sessionId={sessionId} onContinueInTerminal={() => onSelectApp('terminal')} />
  }
  if (app === 'assetInventory') {
    if (resolveAuthSecret) {
      return (
        <WorkspaceAssetInventoryApp
          activeVaultId={activeVaultId}
          selectedHostId={hostId}
          hostAddress={hostAddress}
          hosts={hosts}
          resolveAuthSecret={resolveAuthSecret}
          presentation={presentation === 'mobile' ? 'mobile' : undefined}
          onOpenTerminal={onOpenTerminal}
          onOpenProviderConsole={onOpenProviderConsole}
          onEditHost={onEditHost}
        />
      )
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'fileTransfer') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceFileTransferApp transferTitle={transferTitle} vaultId={activeVaultId} presentation={presentation} selectedHostId={hostId} selectedHostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'fileSystem') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceFileSystemApp vaultId={activeVaultId} presentation={presentation} sessionId={sessionId} selectedHostId={hostId} selectedHostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'processes') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceProcessesApp onOpenTerminal={openDiagnosticTerminal} vaultId={activeVaultId} selectedHostId={hostId} hostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'services') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceServicesApp mobileVisible={presentation === 'mobile' && surfaceVisible} onOpenLogs={openDiagnosticLogs} vaultId={activeVaultId} selectedHostId={hostId} hostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'network') {
    if (activeHost && resolveAuthSecret) {
      return <NetworkOpsPanel host={activeHost} vaultId={activeVaultId} resolveAuthSecret={resolveAuthSecret} onOpenServices={() => onSelectApp('services')} onOpenLogs={() => openDiagnosticLogs('')} onOpenTerminal={openDiagnosticTerminal} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'toolManager') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceToolManagerApp vaultId={activeVaultId} selectedHostId={hostId} hostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} onOpenTerminal={onOpenTerminal} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'logs') {
    if ((hostId || hostAddress) && resolveAuthSecret) {
      return <WorkspaceLogsApp key={`${activeVaultId ?? ''}:${hostId ?? hostAddress}:${diagnosticLogUnit}`} initialUnit={diagnosticLogUnit} vaultId={activeVaultId} selectedHostId={hostId} hostAddress={hostAddress} hosts={hosts} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'docker') {
    if (activeHost && resolveAuthSecret) {
      return <DockerOpsPanel host={activeHost} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'charts') {
    return activeHost ? <WorkspaceChartsApp host={activeHost} vaultId={activeVaultId} /> : <WorkspaceEmptyApp app={app} />
  }
  if (app === 'sitesSsl') {
    if (activeHost && resolveAuthSecret) {
      return <SitesSslPanel host={activeHost} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'scheduledTasks') {
    if (activeHost && resolveAuthSecret) {
      return <ScheduledTasksPanel activeVaultId={activeVaultId} host={activeHost} resolveAuthSecret={resolveAuthSecret} />
    }
    return <WorkspaceEmptyApp app={app} />
  }
  if (app === 'browser') {
    return <WorkspaceBrowserApp sessionId={sessionId} visible={surfaceVisible} onCloseRequest={onBrowserCloseRequest ?? (() => onSelectApp('overview'))} />
  }
  return <WorkspaceEmptyApp app={app} />
}
