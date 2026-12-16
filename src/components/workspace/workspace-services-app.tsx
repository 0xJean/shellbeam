import { WorkspaceArtwork } from './workspace-artwork'
import nginxIcon from '@/assets/file-icons/nginx.svg'
import dockerIcon from '@/assets/file-icons/docker.svg'
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CircleAlert,
  Clock,
  Code2,
  Database,
  Layers3,
  Search,
  Settings,
  ShieldCheck,
  Info,
  Play,
  Power,
  PowerOff,
  RotateCw,
  ScrollText,
  Square,
  SquareTerminal,
} from 'lucide-react'
import { useMobileBackHandler } from '@/lib/mobile-back'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { HostProfile } from '@/lib/hosts'
import { useT } from '@/lib/i18n'
import { workspaceProcSvcCopy } from '@/lib/locales/workspace-extras'
import { cn } from '@/lib/utils'
import { resolveWorkspaceHost, runWorkspaceRemoteCommand } from '@/lib/workspace-remote'
import { runConfirmedOperation, type OperationJob } from '@/lib/operation-job'
import { WorkspaceEmptyState } from './workspace-empty-state'
import { WorkspaceOperationRecoveryNotice } from './workspace-operation-recovery-notice'
import {
  executeVerifiedServiceAction,
  safeDiagnosticService,
  type DiagnosticServiceAction,
} from '@/lib/workspace-diagnostics'

const SERVICES_COMMAND = 'systemctl list-units --type=service --all --no-pager --plain --no-legend | head -n 40'

interface ServiceRow {
  name: string
  load: string
  active: string
  sub: string
  description: string
}

interface WorkspaceServicesAppProps {
  selectedHostId?: string | null
  hostAddress?: string | null
  hosts: HostProfile[]
  resolveAuthSecret: (host: HostProfile) => Promise<string>
  vaultId?: string
  mobileVisible?: boolean
  onOpenLogs?: (service: string) => void
}

function parseServices(output: string): ServiceRow[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', load = '', active = '', sub = '', ...rest] = line.split(/\s+/)
      return {
        name,
        load,
        active,
        sub,
        description: rest.join(' '),
      }
    })
    .filter((row) => row.name.endsWith('.service'))
}

type ServiceFilter = 'all' | 'active' | 'failed' | 'inactive'

function serviceTone(active: string): Exclude<ServiceFilter, 'all'> {
  if (active === 'active') return 'active'
  if (active === 'failed') return 'failed'
  return 'inactive'
}

function ServiceMark({ name }: { name: string }) {
  const unit = name.replace(/\.service$/, '')
  const logo = unit === 'nginx' ? nginxIcon : unit === 'docker' ? dockerIcon : null
  const Icon = unit.startsWith('postgresql')
    ? Database
    : unit.startsWith('redis')
      ? Layers3
      : unit === 'cron'
        ? Clock
        : Settings
  return (
    <span className="svc-mark" aria-hidden="true">
      {logo ? <img alt="" src={logo} /> : <Icon size={18} />}
    </span>
  )
}

function isSafeServiceName(name: string) {
  return safeDiagnosticService(name)
}

function operationOutput(job: OperationJob, output: string) {
  const summary = `job=${job.jobId} audit=${job.auditId} status=${job.status}`
  return output ? `${summary}\n\n${output}` : summary
}

// Remount on a new target so a delayed status or operation result cannot appear on another host.
export function WorkspaceServicesApp(props: WorkspaceServicesAppProps) {
  const host = resolveWorkspaceHost(props.hosts, {
    selectedHostId: props.selectedHostId,
    hostAddress: props.hostAddress,
  })
  const key = JSON.stringify([props.vaultId ?? host?.vaultId, host?.id, host?.address])
  return <ServicePanel key={key} {...props} host={host} />
}

function ServicePanel({
  host,
  mobileVisible = false,
  resolveAuthSecret,
  vaultId,
  onOpenLogs,
}: WorkspaceServicesAppProps & { host: HostProfile | null }) {
  const { t, locale } = useT()
  const copy = workspaceProcSvcCopy[locale]
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unsupported, setUnsupported] = useState(false)
  const [rows, setRows] = useState<ServiceRow[]>([])
  const [selectedServiceName, setSelectedServiceName] = useState<string | null>(null)
  const [actionOutput, setActionOutput] = useState('')
  const [actionLoading, setActionLoading] = useState<DiagnosticServiceAction | 'status' | null>(null)
  const [snapshotScope, setSnapshotScope] = useState('')
  const [statusFilter, setStatusFilter] = useState<ServiceFilter>('all')
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState(false)
  const [commandVisible, setCommandVisible] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const loadGeneration = useRef(0)
  const panelRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)

  const scope = `${vaultId ?? ''}:${host?.id ?? ''}`

  const selectedService = useMemo(
    () => (snapshotScope === scope ? (rows.find((row) => row.name === selectedServiceName) ?? rows[0] ?? null) : null),
    [rows, selectedServiceName, snapshotScope, scope]
  )

  const scopedRows = snapshotScope === scope ? rows : []
  const filterCounts = { all: scopedRows.length, active: 0, failed: 0, inactive: 0 }
  for (const row of scopedRows) filterCounts[serviceTone(row.active)]++
  const query = search.trim().toLowerCase()
  const visibleRows = scopedRows.filter(
    (row) =>
      (statusFilter === 'all' || serviceTone(row.active) === statusFilter) &&
      (!query || row.name.toLowerCase().includes(query) || row.description.toLowerCase().includes(query))
  )

  useMobileBackHandler(mobileVisible && detail && !!selectedService, () => setDetail(false))
  useLayoutEffect(() => {
    // Only narrow panels replace the list. Keep the inspector and its return action in view.
    if (detail && backRef.current?.offsetHeight) {
      panelRef.current?.scrollIntoView({ block: 'start' })
      backRef.current.focus({ preventScroll: true })
    }
  }, [detail])

  function selectRow(row: ServiceRow) {
    if (row.name !== selectedService?.name) setActionOutput('')
    setSelectedServiceName(row.name)
    setDetail(true)
  }

  async function runRemoteCommand(command: string, audit?: { action: string; target: string }) {
    if (!host) throw new Error(t('workspace.services.noHostSelected'))
    return runWorkspaceRemoteCommand({
      host,
      resolveAuthSecret,
      vaultId,
      command,
      audit,
    })
  }

  async function loadServices() {
    if (!host) return
    const generation = ++loadGeneration.current

    setLoading(true)
    setError('')
    setUnsupported(false)

    try {
      const result = await runRemoteCommand(SERVICES_COMMAND, {
        action: 'service.list',
        target: 'bounded systemd service list',
      })
      if (generation !== loadGeneration.current) return
      const combined = [result.stdout, result.stderr].filter(Boolean).join('\n')
      if (result.exitCode !== 0 && /systemd|not been booted|command not found/i.test(combined))
        throw new Error(combined)
      const parsed = parseServices(combined)
      setRows(parsed)
      setSnapshotScope(scope)
      setSelectedServiceName((current) => current ?? parsed[0]?.name ?? null)
      if (parsed.length === 0 && combined) {
        setActionOutput(combined)
      }
    } catch (caught) {
      if (generation !== loadGeneration.current) return
      const message = caught instanceof Error ? caught.message : String(caught)
      if (/systemd|not been booted/i.test(message)) {
        setUnsupported(true)
        setActionOutput('')
      } else {
        setError(message)
      }
      setRows([])
    } finally {
      if (generation === loadGeneration.current) setLoading(false)
    }
  }

  async function runServiceAction(action: DiagnosticServiceAction | 'status') {
    if (!host || !selectedService || actionLoading) return

    if (!isSafeServiceName(selectedService.name)) {
      setError(t('workspace.services.invalidService'))
      return
    }

    setActionLoading(action)
    setError('')

    try {
      const command = `systemctl status --no-pager -- ${selectedService.name}`

      if (action === 'status') {
        const result = await runRemoteCommand(command, { action: 'service.status', target: selectedService.name })
        const combined = [result.stdout, result.stderr].filter(Boolean).join('\n')
        setActionOutput(
          combined || t('workspace.services.actionCompleted', { action: t('workspace.services.action.status') })
        )
      } else {
        const confirmation = t('workspace.operation.confirm', {
          action: t(
            action === 'enable' || action === 'disable'
              ? `workspace.diagnostics.action.${action}`
              : `workspace.services.action.${action}`
          ),
          target: selectedService.name,
        })
        const execution = await runConfirmedOperation({
          host,
          vaultId,
          action: `service.${action}`,
          target: selectedService.name,
          risk: action === 'start' || action === 'enable' ? 'low' : 'high',
          paramsSummary: `systemctl ${action} ${selectedService.name}`,
          confirmMessage: confirmation,
          execute: () => executeVerifiedServiceAction(runRemoteCommand, selectedService.name, action),
          getResult: (result) => result,
        })
        if (!execution) {
          setActionOutput(t('workspace.operation.cancelled'))
          return
        }
        const result = execution.value
        const combined = [result.stdout, result.stderr].filter(Boolean).join('\n')
        setActionOutput(operationOutput(execution.job, `${result.resultSummary}\n${combined}`))
        await loadServices()
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setActionLoading(null)
    }
  }

  useEffect(() => {
    if (!host) return
    const generation = loadGeneration
    void loadServices()
    return () => {
      generation.current++
    }
    // Host/vault changes reload; refresh and action callbacks request other reads explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host?.id, vaultId])

  if (!host) {
    return (
      <WorkspaceEmptyState title={t('workspace.app.services')} description={t('workspace.services.emptyDescription')} />
    )
  }

  const filters: { key: ServiceFilter; label: string }[] = [
    { key: 'all', label: copy.filterAll },
    { key: 'active', label: copy.filterActive },
    { key: 'failed', label: copy.filterFailed },
    { key: 'inactive', label: copy.filterInactive },
  ]
  const actionButton = (
    action: DiagnosticServiceAction | 'status',
    label: string,
    fullLabel: string,
    icon: ReactNode,
    testId?: string
  ) => (
    <button
      type="button"
      disabled={actionLoading !== null || loading}
      data-testid={testId}
      aria-label={actionLoading === action ? undefined : fullLabel}
      onClick={() => void runServiceAction(action)}
    >
      {icon}
      {actionLoading === action ? t('workspace.services.running') : label}
    </button>
  )

  return (
    <div
      ref={panelRef}
      data-testid="workspace-services-app"
      data-host-id={host.id}
      data-vault-id={vaultId ?? host.vaultId}
      data-selected-service={selectedService?.name}
      className="ds-services min-w-0 space-y-4"
    >
      <header className="ds-banner">
        <div className="ds-b-title">
          <WorkspaceArtwork kind="services" />
          <div>
            <h2>{t('workspace.app.services')}</h2>
            <p>{copy.svcSubtitle}</p>
          </div>
        </div>
        <div className="ds-b-controls">
          <button type="button" aria-expanded={commandVisible} onClick={() => setCommandVisible(!commandVisible)}>
            <Code2 size={15} />
            {t('workspace.desktop.command')}
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="ds-primary"
            disabled={loading || !!actionLoading}
            onClick={() => void loadServices()}
          >
            <RotateCw size={14} className={cn(loading && 'animate-spin')} />
            {loading ? t('workspace.services.loading') : t('workspace.services.reload')}
          </button>
        </div>
      </header>
      {commandVisible && (
        <div className="ds-command">
          <SquareTerminal size={15} />
          <code>{SERVICES_COMMAND}</code>
          <span>{copy.maxUnits}</span>
        </div>
      )}
      <WorkspaceOperationRecoveryNotice host={host} vaultId={vaultId} />
      {unsupported ? (
        <WorkspaceEmptyState
          title={t('workspace.services.unsupportedTitle')}
          description={t('workspace.services.unsupportedDescription')}
        />
      ) : error ? (
        <div
          role="alert"
          data-testid="workspace-services-error"
          className="rounded-xl border border-[color:var(--workspace-status-bad-border)] bg-[var(--workspace-status-bad-bg)] px-4 py-3 text-sm text-[var(--workspace-status-bad-text)]"
        >
          {error}
        </div>
      ) : (
        <div
          className="ds-split"
          data-detail={(detail && !!selectedService) || undefined}
          data-empty={!scopedRows.length || undefined}
        >
          <section className="ds-units">
            <div role="group" aria-label={copy.statusFilter} className="ds-filters">
              {filters.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={statusFilter === key}
                  data-state={key}
                  onClick={() => setStatusFilter(key)}
                >
                  {key !== 'all' && <i />}
                  {label}
                  <b>{filterCounts[key]}</b>
                </button>
              ))}
            </div>
            <label className="ds-find">
              <Search size={15} />
              <input
                type="search"
                aria-label={t('workspace.desktop.searchService')}
                placeholder={t('workspace.desktop.searchService')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setSearch('')
                  if (
                    event.key === 'Enter' &&
                    !event.nativeEvent.isComposing &&
                    visibleRows.length &&
                    !actionLoading &&
                    !loading
                  )
                    selectRow(visibleRows[0])
                }}
              />
            </label>
            <div className="ds-unit-row ds-thead">
              <span>{t('workspace.services.column.service')}</span>
              <span>{t('workspace.services.column.load')}</span>
              <span>{t('workspace.services.column.active')}</span>
              <span>{t('workspace.services.column.sub')}</span>
            </div>
            <div className="ds-scroll" data-testid="workspace-services-list">
              {loading || !visibleRows.length ? (
                <div className="ds-blank">
                  {loading
                    ? t('workspace.services.loadingServices')
                    : scopedRows.length
                      ? copy.filteredEmpty
                      : t('workspace.services.emptyList')}
                </div>
              ) : (
                visibleRows.map((row) => (
                  <button
                    key={row.name}
                    type="button"
                    className="ds-unit-row"
                    disabled={!!actionLoading}
                    data-testid="workspace-service-row"
                    data-service-unit={row.name}
                    data-active-state={row.active}
                    aria-pressed={row.name === selectedService?.name}
                    onClick={() => selectRow(row)}
                  >
                    <span className="ds-identity">
                      <ServiceMark name={row.name} />
                      <span>
                        <b title={row.name}>{row.name}</b>
                        <small>{row.description || t('workspace.services.noDescription')}</small>
                        <span className="sr-only">
                          {t('workspace.services.column.load')}: {row.load}
                        </span>
                      </span>
                    </span>
                    <span>{row.load}</span>
                    <span className="ds-state" data-state={serviceTone(row.active)}>
                      <i />
                      {row.active}
                    </span>
                    <span>{row.sub}</span>
                  </button>
                ))
              )}
            </div>
          </section>
          <aside className="ds-inspector">
            <button ref={backRef} type="button" className="ds-back" onClick={() => setDetail(false)}>
              <ChevronLeft size={16} />
              {t('workspace.desktop.back')}
            </button>
            {selectedService ? (
              <div className="ds-sel">
                <div className="ds-unit">
                  <ServiceMark name={selectedService.name} />
                  <div>
                    <h3>{selectedService.name}</h3>
                    <p>
                      <span className="sr-only">{copy.descriptionLabel}</span>
                      {selectedService.description || t('workspace.services.noDescription')}
                    </p>
                  </div>
                  <span className="ds-state" data-state={serviceTone(selectedService.active)}>
                    <i />
                    {selectedService.active}
                  </span>
                </div>
                <div className="ds-kv">
                  <span>
                    {copy.loadLabel}
                    <b>{selectedService.load}</b>
                  </span>
                  <span>
                    {t('workspace.services.column.sub')}
                    <b>{selectedService.sub}</b>
                  </span>
                </div>
                <div className="svc-read" role="group" aria-label={copy.readOnly}>
                  {actionButton(
                    'status',
                    copy.viewStatus,
                    t('workspace.services.actionLabel.status', { service: selectedService.name }),
                    <Info className="h-3.5 w-3.5" />,
                    'workspace-service-status'
                  )}
                  {onOpenLogs && (
                    <button
                      type="button"
                      disabled={actionLoading !== null}
                      aria-label={t('workspace.diagnostics.serviceLogs', { service: selectedService.name })}
                      onClick={() => onOpenLogs(selectedService.name)}
                    >
                      <ScrollText className="h-3.5 w-3.5" />
                      {copy.viewLogs}
                    </button>
                  )}
                </div>
                <section className="svc-controls">
                  <h4>
                    <ShieldCheck size={14} />
                    {copy.lowRisk}
                  </h4>
                  <div>
                    {actionButton(
                      'start',
                      t('workspace.services.action.start'),
                      t('workspace.services.actionLabel.start', { service: selectedService.name }),
                      <Play className="h-3.5 w-3.5" />
                    )}
                    {actionButton(
                      'enable',
                      t('workspace.diagnostics.action.enable'),
                      t('workspace.diagnostics.enable', { service: selectedService.name }),
                      <Power className="h-3.5 w-3.5" />
                    )}
                  </div>
                </section>
                <section className="svc-controls sensitive">
                  <h4>
                    <CircleAlert size={14} />
                    {copy.highRisk}
                  </h4>
                  <div>
                    {actionButton(
                      'restart',
                      t('workspace.services.action.restart'),
                      t('workspace.services.actionLabel.restart', { service: selectedService.name }),
                      <RotateCw className="h-3.5 w-3.5" />,
                      'workspace-service-restart'
                    )}
                    {actionButton(
                      'stop',
                      t('workspace.services.action.stop'),
                      t('workspace.services.actionLabel.stop', { service: selectedService.name }),
                      <Square className="h-3.5 w-3.5" />
                    )}
                    {actionButton(
                      'disable',
                      t('workspace.diagnostics.action.disable'),
                      t('workspace.diagnostics.disable', { service: selectedService.name }),
                      <PowerOff className="h-3.5 w-3.5" />
                    )}
                  </div>
                </section>
              </div>
            ) : (
              <p className="ds-blank">{t('workspace.services.selectHint')}</p>
            )}
            <div className={cn('ds-out', expanded && 'expanded')}>
              <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                <SquareTerminal size={15} />
                <span>{t('workspace.services.terminalOutput')}</span>
                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              <pre data-testid="workspace-services-output" className="max-h-[20rem] overflow-auto">
                {actionOutput || t('workspace.services.outputHint')}
              </pre>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
