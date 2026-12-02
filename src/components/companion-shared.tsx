import { ChevronRight, Loader2, Smartphone, Sparkles, Terminal } from 'lucide-react'
import { AIProviderLogo } from '@/components/ai-provider-logo'
import { Button } from '@/components/ui/button'
import { AI_CLI_AGENTS } from '@/lib/agents'
import type { AIBrandId } from '@/lib/ai-brand'
import {
  localizeSessionStatus,
  openRemoteDesktopSession,
  resolveDesktopSessionTitle,
  type CliBackendInfo,
  type CompanionRemoteWorkspaceState,
} from '@/lib/companion'
import type { HostProfile } from '@/lib/hosts'
import type { companionCopy } from '@/lib/locales/companion'
import { cn } from '@/lib/utils'

type CompanionLocaleCopy = (typeof companionCopy)[keyof typeof companionCopy]

const CLI_META: Record<string, { label: string; brand: AIBrandId }> = Object.fromEntries(
  AI_CLI_AGENTS.map((agent) => [agent.cliBackend, { label: agent.cliLabel ?? agent.name, brand: agent.id }]),
)

export const DEFAULT_CLI_BACKENDS: CliBackendInfo[] = AI_CLI_AGENTS.map((agent) => ({
  backend: agent.cliBackend,
  available: false,
}))

export function DesktopSessionList({
  workspace,
  hosts,
  copy,
  variant = 'panel',
  maxItems,
  onBeforeOpen,
}: {
  workspace: CompanionRemoteWorkspaceState
  hosts: HostProfile[]
  copy: CompanionLocaleCopy
  variant?: 'panel' | 'mobile-card' | 'mobile-sheet' | 'popover'
  maxItems?: number
  onBeforeOpen?: () => void
}) {
  const items = maxItems ? workspace.sessions.slice(0, maxItems) : workspace.sessions

  if (variant === 'popover') {
    return (
      <div className="space-y-1.5">
        {items.map((sess) => {
          const aiSnap = workspace.aiBySession[sess.sessionId]
          const { title } = resolveDesktopSessionTitle(sess, aiSnap, hosts, copy.localShellLabel)
          const statusInfo = localizeSessionStatus(sess.status, copy)
          return (
            <button
              key={sess.sessionId}
              type="button"
              onClick={() => {
                onBeforeOpen?.()
                openRemoteDesktopSession(sess.sessionId)
              }}
              className="flex w-full items-center gap-2 rounded-lg bg-[var(--workspace-surface-900)] px-2.5 py-2 text-left hover:bg-[var(--workspace-surface-800)]"
            >
              {aiSnap && (aiSnap.messages.length > 0 || aiSnap.pendingCommand)
                ? <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--workspace-accent-text)]" />
                : <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--workspace-accent-text)]" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-[var(--workspace-text-strong)]">{title}</p>
                <p className="truncate text-[10.5px] text-[var(--workspace-text-muted)]">
                  {aiSnap?.modelLabel ? `${aiSnap.modelLabel} · ${statusInfo.label}` : statusInfo.label}
                </p>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--workspace-text-subtle)]" />
            </button>
          )
        })}
      </div>
    )
  }

  const isSheet = variant === 'mobile-sheet'
  const isMobileCard = variant === 'mobile-card'
  const listClass = isMobileCard || isSheet
    ? 'sb-card divide-y divide-[color:var(--workspace-border-soft)] overflow-hidden'
    : 'divide-y divide-[color:var(--workspace-border-soft)]'

  return (
    <ul className={listClass}>
      {items.map((sess) => {
        const aiSnap = workspace.aiBySession[sess.sessionId]
        const hasPending = Boolean(aiSnap?.pendingCommand)
        const { title } = resolveDesktopSessionTitle(sess, aiSnap, hosts, copy.localShellLabel)
        const statusInfo = localizeSessionStatus(sess.status, copy)
        return (
          <li key={sess.sessionId}>
            <button
              type="button"
              onClick={() => {
                onBeforeOpen?.()
                openRemoteDesktopSession(sess.sessionId)
              }}
              className={cn(
                'flex w-full items-center gap-3 text-left',
                isSheet
                  ? 'min-h-[54px] px-3.5 py-2 active:bg-[var(--workspace-surface-800)]'
                  : isMobileCard
                    ? 'min-h-[58px] px-3.5 py-2.5 active:bg-[var(--workspace-surface-800)]'
                    : 'px-4 py-3 hover:bg-[var(--workspace-surface-800)]',
              )}
            >
              {isSheet ? (
                <span className={cn('h-2 w-2 shrink-0 rounded-full', statusInfo.live ? 'bg-emerald-400' : 'bg-[var(--workspace-text-subtle)]')} />
              ) : (
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                    isMobileCard
                      ? 'bg-emerald-500/12 text-emerald-400'
                      : 'bg-[var(--workspace-surface-800)] text-[var(--workspace-accent-text)]',
                  )}
                >
                  {aiSnap && (aiSnap.messages.length > 0 || hasPending || aiSnap.isStreaming)
                    ? <Sparkles className="h-4 w-4" />
                    : <Terminal className="h-4 w-4" />}
                </span>
              )}
              <span className="min-w-0 flex-1">
                {isSheet ? (
                  <span className="block truncate text-[14.5px] text-[var(--workspace-text-strong)]">{title}</span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', statusInfo.live ? 'bg-emerald-400' : 'bg-[var(--workspace-text-subtle)]')} />
                    <span className={cn('truncate font-medium text-[var(--workspace-text-strong)]', isMobileCard ? 'text-[15px]' : 'text-[14px]')}>{title}</span>
                    {hasPending && (
                      <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
                        {copy.pendingApprovalBadge}
                      </span>
                    )}
                  </span>
                )}
                <span className={cn('block truncate text-[var(--workspace-text-muted)]', isSheet ? 'text-[11.5px]' : 'mt-0.5 text-xs')}>
                  {aiSnap?.modelLabel ? `${aiSnap.modelLabel} · ${statusInfo.label}` : statusInfo.label}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--workspace-text-subtle)]" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function CliBackendsGrid({
  backends,
  installedTitle,
  notInstalledTitle,
  showExecutableTooltip = false,
}: {
  backends: CliBackendInfo[]
  installedTitle?: string
  notInstalledTitle?: string
  showExecutableTooltip?: boolean
}) {
  return (
    <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
      {backends.map((cli) => {
        const meta = CLI_META[cli.backend] ?? { label: cli.backend, brand: 'custom' as AIBrandId }
        return (
          <div
            key={cli.backend}
            title={showExecutableTooltip ? (cli.executable || meta.label) : undefined}
            className={cn(
              'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[12px] transition-colors',
              cli.available
                ? 'border-emerald-500/25 bg-emerald-500/8 text-[var(--workspace-text-strong)]'
                : 'border-[color:var(--workspace-border-soft)] bg-[var(--workspace-surface-900)]/50 text-[var(--workspace-text-subtle)] opacity-70',
            )}
          >
            <AIProviderLogo brand={meta.brand} className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-medium">{meta.label}</span>
            <span
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                cli.available ? 'bg-emerald-400' : 'bg-[var(--workspace-border-strong)]',
              )}
              title={installedTitle && notInstalledTitle ? (cli.available ? installedTitle : notInstalledTitle) : undefined}
            />
          </div>
        )
      })}
    </div>
  )
}

export function DeviceInitCard({
  inputId,
  title,
  description,
  label,
  placeholder,
  submitLabel,
  prefilledHint,
  deviceName,
  onDeviceNameChange,
  loading,
  onInit,
}: {
  inputId: string
  title: string
  description: string
  label: string
  placeholder: string
  submitLabel: string
  prefilledHint?: string
  deviceName: string
  onDeviceNameChange: (value: string) => void
  loading: boolean
  onInit: () => void
}) {
  return (
    <section className="sb-card mx-auto flex max-w-lg flex-col items-center gap-4 px-7 py-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--workspace-accent-subtle)] text-[color:var(--workspace-accent-text)]">
        <Smartphone className="h-5 w-5" />
      </div>
      <div>
        <h2 className="text-[16px] font-semibold text-[var(--workspace-text-strong)]">{title}</h2>
        <p className="mt-1 text-[12.5px] text-[var(--workspace-text-muted)]">{description}</p>
      </div>
      <div className="w-full max-w-sm space-y-1.5 text-left">
        <label htmlFor={inputId} className="text-[12px] font-medium text-[var(--workspace-text-strong)]">
          {label}
        </label>
        <input
          id={inputId}
          type="text"
          value={deviceName}
          onChange={(e) => onDeviceNameChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 w-full rounded-lg border border-[color:var(--workspace-border-soft)] bg-[var(--workspace-surface-900)] px-3 text-[13px] text-[var(--workspace-text-strong)] outline-none focus:border-[color:var(--workspace-primary-500)]"
        />
        {prefilledHint && <p className="text-[11px] text-[var(--workspace-text-subtle)]">{prefilledHint}</p>}
        <Button className="mt-2 h-10 w-full" disabled={loading} onClick={onInit}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : submitLabel}
        </Button>
      </div>
    </section>
  )
}
