import type { WorkspaceAppId } from '@/lib/workspace'
import { t } from '@/lib/i18n'

const APP_LABEL_KEYS: Record<WorkspaceAppId, string> = {
  overview: 'workspace.app.overview',
  charts: 'workspace.app.charts',
  assetInventory: 'workspace.app.assetInventory',
  fileTransfer: 'workspace.app.fileTransfer',
  fileSystem: 'workspace.app.fileSystem',
  processes: 'workspace.app.processes',
  services: 'workspace.app.services',
  network: 'workspace.network.title',
  toolManager: 'workspace.app.toolManager',
  logs: 'workspace.app.logs',
  browser: 'workspace.app.browser',
  terminal: 'workspace.app.terminal',
  docker: 'workspace.app.docker',
  sitesSsl: 'workspace.app.sitesSsl',
  scheduledTasks: 'workspace.app.scheduledTasks',
}

export function appLabel(app: WorkspaceAppId) {
  return t(APP_LABEL_KEYS[app])
}
