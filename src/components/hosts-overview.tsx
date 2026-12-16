import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Activity, ArrowRightLeft, Box, Clock3, CloudOff, HeartPulse, Layers, Radar, RotateCw, Siren, X } from 'lucide-react'
import { WelcomeIllustration } from './welcome-illustration'
import { Button } from '@/components/ui/button'
import { ProbeBatchInstallDialog } from '@/components/probe-batch-install'
import { loadProbeInstallReadiness, PROBE_DEPLOYMENT_CHANGED_EVENT } from '@/hooks/use-probe-install-readiness'
import { hasSshConnection, type HostProfile } from '@/lib/hosts'
import { formatMoney, type FleetBillingSummary } from '@/lib/host-billing'
import { useT } from '@/lib/i18n'
import { KOMARI_MAPPING_CHANGED_EVENT } from '@/lib/komari-persistence'
import { hostMoveCopy, hostsOverviewCopy } from '@/lib/locales/app-extras'
import { fill } from '@/lib/locales/probe-install'
import { MAX_BATCH_HOSTS } from '@/lib/multi-host-operations'
import type { MultiHostOperationKind } from '@/components/multi-host-operations-panel'
import { offersProbeInstall } from '@/lib/probe-install'
import { cn } from '@/lib/utils'

export interface HostReading { host: HostProfile; cpu: number | null | undefined; disk: number | null | undefined; os?: string | null }

function HostStat({ icon, label, value, onClick, tone }: {
  icon: ReactNode
  label: string
  value: number
  onClick?: () => void
  tone: string
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className="host-stat" onClick={onClick}>
      <span><span style={{ color: tone }}>{icon}</span>{label}</span>
      <strong>{value}</strong>
    </Tag>
  )
}

/** Fleet summary above the host list; every number is derived from current samples only. */
export function HostKpiRow({
  total,
  online,
  offline,
  stale,
  openAlerts,
  readings,
  onOpenAlerts,
  billingSummary,
  expiringOnly = false,
  onToggleExpiring,
}: {
  total: number
  online: number
  offline: number
  stale: number
  openAlerts: number
  readings: HostReading[]
  onOpenAlerts?: () => void
  billingSummary?: FleetBillingSummary
  expiringOnly?: boolean
  onToggleExpiring?: () => void
}) {
  const { locale } = useT()
  const c = hostsOverviewCopy[locale]
  const stat = (key: 'cpu' | 'disk') => {
    const known = readings.filter((row) => typeof row[key] === 'number' && Number.isFinite(row[key])) as Array<HostReading & Record<typeof key, number>>
    if (!known.length) return null
    const top = known.reduce((a, b) => (b[key] > a[key] ? b : a))
    return { average: Math.round(known.reduce((sum, row) => sum + row[key], 0) / known.length), peak: Math.round(top[key]), host: top.host.name }
  }
  const cpu = stat('cpu'); const disk = stat('disk')
  if (total === 0) return null
  const monthlySummary = billingSummary?.monthlyByCurrency.length
    ? billingSummary.monthlyByCurrency.map((item) => formatMoney(item.amount, item.currency)).join(' + ')
    : null
  const onlineSubBase = offline || stale ? fill(c.onlineSub, { offline, stale }) : c.onlineAll
  const onlineSub = monthlySummary
    ? `${onlineSubBase} · ${locale === 'zh-CN' ? '月均' : 'Est.'} ${monthlySummary}/${locale === 'zh-CN' ? '月' : 'mo'}`
    : onlineSubBase
  const expiringBadge = billingSummary && billingSummary.expiringCount > 0 ? (
    <button
      type="button"
      data-testid="host-kpi-expiring"
      aria-pressed={expiringOnly}
      onClick={(event) => { event.stopPropagation(); onToggleExpiring?.() }}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-px font-mono text-[10px] font-semibold tabular-nums transition-colors',
        expiringOnly
          ? 'border-[color:var(--workspace-status-warn)] bg-[var(--workspace-status-warn)] text-black'
          : billingSummary.expiredCount > 0
            ? 'border-[color:var(--workspace-status-bad-border)] bg-[var(--workspace-status-bad-bg)] text-[color:var(--workspace-status-bad-text)] hover:opacity-90'
            : 'border-[color:var(--workspace-status-warn-border)] bg-[var(--workspace-status-warn-bg)] text-[color:var(--workspace-status-warn-text)] hover:opacity-90',
      )}
    >
      {locale === 'zh-CN' ? `到期 ${billingSummary.expiringCount}` : `Expiring ${billingSummary.expiringCount}`}
    </button>
  ) : undefined
  const zh = locale === 'zh-CN'
  return (
    <div data-testid="host-kpis" className="host-summary">
      <div className="host-strip sb-card">
        <div className="host-stat host-count">
          <WelcomeIllustration hosts />
          <span>{zh ? '全部主机' : 'All hosts'}</span>
          <strong>{total}</strong>
        </div>
        <HostStat label={c.online} icon={<Activity size={16} />} tone="var(--workspace-status-good)" value={online} />
        <HostStat label={zh ? '离线' : 'Offline'} icon={<CloudOff size={16} />} tone="var(--workspace-status-bad)" value={offline} />
        <HostStat label={zh ? '待更新' : 'Stale'} icon={<Clock3 size={16} />} tone="var(--workspace-text-muted)" value={stale} />
        <HostStat label={c.alerts} icon={<Siren size={16} />} tone="var(--workspace-status-warn)" value={openAlerts} onClick={openAlerts > 0 ? onOpenAlerts : undefined} />
      </div>
      <div className="host-stat-notes">
        <span className={monthlySummary ? '' : 'sr-only'}>{onlineSub}</span>
        {expiringBadge}
        <span title={cpu ? fill(c.cpuSub, { value: cpu.peak, host: cpu.host }) : c.noData}>{c.cpu} {cpu ? `${cpu.average}%` : '—'}</span>
        <span title={disk ? fill(c.diskSub, { value: disk.peak, host: disk.host }) : c.noData}>{c.disk} {disk ? `${disk.average}%` : '—'}</span>
      </div>
    </div>
  )
}

/** Segmented health filter that lists only the states present in the fleet. */
export function HostStatusSegments<S extends string>({ value, counts, labels, label, onChange }: { value: S | 'all'; counts: Record<S, number>; labels: Record<S | 'all', string>; label: string; onChange: (value: S | 'all') => void }) {
  const total = (Object.values(counts) as number[]).reduce((a, b) => a + b, 0)
  const present = (Object.keys(counts) as S[]).filter((key) => counts[key] > 0 || key === value)
  const option = (key: S | 'all', count: number) => (
    <button key={key} type="button" role="radio" aria-checked={value === key} data-testid={`host-status-${key}`} onClick={() => onChange(key)}
      className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
        value === key ? 'bg-[var(--workspace-surface-900)] text-[var(--workspace-text-strong)] shadow-sm ring-1 ring-[color:var(--workspace-border-soft)]' : 'text-[var(--workspace-text-muted)] hover:text-[var(--workspace-text-strong)]')}>
      {labels[key]}<span className="font-mono text-[10px] text-[var(--workspace-text-subtle)]">{count}</span>
    </button>
  )
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[var(--workspace-surface-800)] p-0.5">
      {option('all', total)}{present.map((key) => option(key, counts[key]))}
    </div>
  )
}

const DISMISS_KEY = 'shellbeam.probeBanner.dismissedAt'

/** Prompts for hosts that can still get a managed probe and opens batch install for them. */
export function ProbeCoverageBanner({ hosts, osOf }: { hosts: HostProfile[]; osOf: (host: HostProfile) => string | null | undefined }) {
  const { locale } = useT()
  const c = hostsOverviewCopy[locale]
  const [eligible, setEligible] = useState<HostProfile[]>([])
  const [dismissed, setDismissed] = useState(() => { try { return Number(localStorage.getItem(DISMISS_KEY)) || 0 } catch { return 0 } })
  const [open, setOpen] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const candidates = useMemo(() => hosts.filter((host) => host.vaultId && hasSshConnection(host)), [hosts])

  useEffect(() => {
    const bump = () => setEpoch((value) => value + 1)
    window.addEventListener(KOMARI_MAPPING_CHANGED_EVENT, bump)
    window.addEventListener(PROBE_DEPLOYMENT_CHANGED_EVENT, bump)
    return () => { window.removeEventListener(KOMARI_MAPPING_CHANGED_EVENT, bump); window.removeEventListener(PROBE_DEPLOYMENT_CHANGED_EVENT, bump) }
  }, [])

  useEffect(() => {
    let live = true
    void (async () => {
      const rows = await Promise.all(candidates.map(async (host) => {
        const { readiness } = await loadProbeInstallReadiness(host)
        return offersProbeInstall(readiness, osOf(host)) ? host : null
      }))
      if (live) setEligible(rows.filter((host): host is HostProfile => !!host))
    })()
    return () => { live = false }
  // osOf is derived from the same host list; re-reading on every render would refetch needlessly.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, epoch])

  // A dismissed banner returns only when more hosts become eligible than were dismissed.
  if (eligible.length === 0 || eligible.length <= dismissed) return null
  const batch = eligible.slice(0, MAX_BATCH_HOSTS)
  return (
    <div data-testid="probe-coverage-banner" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 ring-1 ring-primary/20 [background:linear-gradient(90deg,hsl(var(--primary)/0.10),transparent_60%)]">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-[var(--workspace-accent-text)]"><Radar className="h-4 w-4" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-0">
        <b className="block text-[13px] font-semibold text-[var(--workspace-text-strong)]">{fill(c.bannerTitle, { count: eligible.length })}</b>
        <span className="block text-xs text-[var(--workspace-text-muted)]">{c.bannerBody}{eligible.length > MAX_BATCH_HOSTS ? ` ${fill(c.bannerMore, { count: MAX_BATCH_HOSTS })}` : ''}</span>
      </div>
      <Button size="sm" variant="ghost" onClick={() => { setDismissed(eligible.length); try { localStorage.setItem(DISMISS_KEY, String(eligible.length)) } catch { /* session-only preference */ } }}>{c.bannerLater}</Button>
      <Button size="sm" variant="outline" data-testid="probe-coverage-install" className="gap-1.5" onClick={() => setOpen(true)}><Layers className="h-3.5 w-3.5" />{c.bannerInstall}</Button>
      {open && <ProbeBatchInstallDialog hosts={batch} open onOpenChange={setOpen} />}
    </div>
  )
}

/**
 * Floating action pill for batch selection (v3 host table): the count, a
 * probe install for the selection, and shortcuts that preset the batch
 * operations panel below the list.
 */
/** `onMoveToVault` is passed only when another Vault exists to move into. */
export function HostBatchFloatingBar({ hosts, onOperation, onExit, onMoveToVault }: { hosts: HostProfile[]; onOperation: (operation: MultiHostOperationKind) => void; onExit: () => void; onMoveToVault?: () => void }) {
  const { t, locale } = useT()
  const c = hostsOverviewCopy[locale]
  const [installing, setInstalling] = useState(false)
  if (hosts.length === 0) return null
  const action = 'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-700)]'
  return (
    <div data-testid="host-batch-bar" role="toolbar" aria-label={fill(c.selected, { count: hosts.length })}
      className="sb-card fixed bottom-6 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto px-2 py-1.5 shadow-[var(--workspace-shadow-overlay)]">
      <span className="shrink-0 whitespace-nowrap px-2 text-xs font-semibold text-[var(--workspace-text-strong)]">{fill(c.selected, { count: hosts.length })}</span>
      <span className="mx-1 h-5 w-px shrink-0 bg-[color:var(--workspace-border-soft)]" />
      <button type="button" data-testid="probe-batch-entry" className={cn(action, 'bg-[var(--workspace-accent-subtle)] text-[var(--workspace-accent-text)]')} onClick={() => setInstalling(true)}><Radar className="h-3.5 w-3.5" />{c.installProbe}</button>
      <button type="button" className={action} onClick={() => onOperation('health-check')}><HeartPulse className="h-3.5 w-3.5" />{t('multiHost.operations.healthCheck')}</button>
      <button type="button" className={action} onClick={() => onOperation('service.restart')}><RotateCw className="h-3.5 w-3.5" />{t('multiHost.operations.serviceRestart')}</button>
      <button type="button" className={action} onClick={() => onOperation('docker.restart')}><Box className="h-3.5 w-3.5" />{t('multiHost.operations.dockerRestart')}</button>
      {onMoveToVault && <button type="button" data-testid="host-move-entry" className={action} onClick={onMoveToVault}><ArrowRightLeft className="h-3.5 w-3.5" />{hostMoveCopy[locale].action}</button>}
      <span className="mx-1 h-5 w-px shrink-0 bg-[color:var(--workspace-border-soft)]" />
      <button type="button" aria-label={c.exitBatch} title={c.exitBatch} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-700)]" onClick={onExit}><X className="h-4 w-4" /></button>
      {installing && <ProbeBatchInstallDialog hosts={hosts.slice(0, MAX_BATCH_HOSTS)} open onOpenChange={setInstalling} />}
    </div>
  )
}
