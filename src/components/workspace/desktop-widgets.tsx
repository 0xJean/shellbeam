import { Sparkline } from '@/components/charts/chart-primitives'
import type { ReactNode } from 'react'
import { ArrowDown, ChevronRight, Cpu, HardDrive, MemoryStick, Sparkles, X } from 'lucide-react'
import { useHostMetricHistory } from '@/hooks/use-host-metric-history'
import { useT } from '@/lib/i18n'
import { terminalSidebarCopy } from '@/lib/locales/workspace-extras'
import { formatBytesRate } from '@/lib/metric-series'
import type { ServerMonitorSnapshot } from '@/lib/server-monitor'
import { shortOsLabel } from '@/lib/workspace-overview-display'
import { WorkspaceOsIcon } from './workspace-os-icon'

function NetworkHistory({ vaultId, hostId }: { vaultId?: string; hostId?: string }) {
  const { t } = useT()
  const history = useHostMetricHistory(vaultId, hostId, 1)
  const values = history.map(({ metrics }) => {
    const rate = metrics.networkRxBytesPerSec
    return rate != null && Number.isFinite(rate) && rate >= 0 ? rate : null
  })
  if (!values.some((value, i) => value != null && values[i + 1] != null)) return null
  return (
    <div className="os-history" role="img" aria-label={t('workspace.desktop.networkHistory')}>
      <Sparkline values={values} color="#a3f4ff" width={220} height={44} />
    </div>
  )
}

interface DesktopWidgetsProps {
  hostId?: string
  vaultId?: string
  name: string
  address: string
  os?: string
  connection: string
  connected: boolean
  snapshot: ServerMonitorSnapshot | null
  metadata?: ReactNode
  showHost: boolean
  onCloseHost?: () => void
  onDetails: () => void
  onAssistant: () => void
}

export function DesktopWidgets({
  hostId, vaultId, name, address, os, connection, connected, snapshot,
  metadata, showHost, onCloseHost, onDetails, onAssistant,
}: DesktopWidgetsProps) {
  const { t, locale } = useT()
  const copy = terminalSidebarCopy[locale] ?? terminalSidebarCopy.en
  const latency = snapshot?.latencyMs
  const rx = snapshot?.networkRxBytesPerSec
  const meters = [
    { label: t('workspace.status.cpu'), Icon: Cpu, value: snapshot?.cpuPercent, color: '#88e9ed' },
    { label: t('workspace.status.memory'), Icon: MemoryStick, value: snapshot?.memoryPercent, color: '#c0b2ff' },
    { label: t('workspace.status.disk'), Icon: HardDrive, value: snapshot?.diskPercent, color: '#ffb2ca' },
  ]
  return (
    <>
      {showHost && (
        <section className="os-glass os-identity" aria-label={name}>
          <div className="flex items-center gap-3">
            <span className="os-system"><WorkspaceOsIcon os={os} className="size-6" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-semibold" title={name}>{name}</h2>
              <p className="truncate text-white/85" title={os || address}>{shortOsLabel(os) || address}</p>
            </div>
            {onCloseHost && <button type="button" onClick={onCloseHost} aria-label={t('workspace.desktop.closeIntro')} className="rounded-full p-1 text-white/75 hover:bg-white/15"><X size={15}/></button>}
          </div>
          {metadata}
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <i className={connected ? 'size-2 shrink-0 rounded-full bg-emerald-300' : 'size-2 shrink-0 rounded-full bg-white/60'} />
              <span className="truncate">{connection}</span>
            </span>
            {connected && latency != null && Number.isFinite(latency) && latency >= 0 && <span title={t('workspace.monitor.latency')}>{Math.round(latency)} ms</span>}
          </div>
        </section>
      )}
      <section className="os-glass os-readings" data-testid="workspace-desktop-metrics">
        <header className="flex items-center justify-between gap-1">
          <h2 className="font-semibold">{copy.live}</h2>
          <button type="button" className="flex items-center gap-1 text-sm text-white/85 hover:text-white" onClick={onDetails}>
            {t('workspace.desktop.details')}<ChevronRight size={15} />
          </button>
        </header>
        {meters.map(({ label, Icon, value, color }) => {
          const amount = value != null && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null
          return <div key={label}>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2"><Icon size={16} />{label}</span>
              <b className="font-semibold">{amount == null ? '—' : Math.round(amount) + '%'}</b>
            </div>
            <div className="os-track">{amount != null && <i style={{ width: amount + '%', background: color }} />}</div>
          </div>
        })}
        {snapshot && rx != null && Number.isFinite(rx) && rx >= 0 && (
          <div className="os-trend">
            <span className="flex items-center gap-1.5 text-xs text-white/85"><ArrowDown size={13}/>{copy.network} · {formatBytesRate(rx)}</span>
            <NetworkHistory vaultId={vaultId} hostId={hostId} />
          </div>
        )}
        {!snapshot && <p className="text-xs leading-relaxed text-white/85">{copy.noSample}</p>}
      </section>
      <button type="button" className="os-glass os-assistant" onClick={onAssistant}>
        <Sparkles size={22}/>{t('tab.aiAssistant')}<ChevronRight size={17}/>
      </button>
    </>
  )
}
