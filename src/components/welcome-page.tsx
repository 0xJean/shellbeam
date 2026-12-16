import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  Activity, ArrowLeft, ArrowLeftRight, ArrowRight, BookOpen, Cable, Check, ChevronDown,
  CircleCheck, Code2, Eye, EyeOff, FileInput, FolderOpen, Globe2, LayoutGrid, Loader2,
  LockKeyhole, Moon, Plus, QrCode, RefreshCw, Route, ShieldAlert, Sparkles, SquareTerminal, Sun, Vault,
  type LucideIcon,
} from 'lucide-react'
import { LOCALE_OPTIONS, useT, type LocalePreference } from '@/lib/i18n'
import { welcomeLockCopy } from '@/lib/locales/app-extras'
import { fill } from '@/lib/locales/probe-install'
import { useApp } from '@/contexts/app-context'
import { useHosts } from '@/contexts/hosts-context'
import { useVault } from '@/contexts/vault-context'
import { parseSshConfig, isGitHostingHost, type SshConfigEntry } from '@/lib/hosts'
import { updateVault } from '@/lib/vaults'
import { claimVaultSetup, useVaultSetupSubmit } from '@/lib/vault-setup-handoff'
import { SshImportDialog } from '@/components/ssh-import-dialog'
import { WelcomeVault } from './welcome-vault'
import { useMobileBackHandler } from '@/lib/mobile-back'
import { WelcomeIllustration } from '@/components/welcome-illustration'
import logoUrl from '@/assets/logo.png'
import '@/styles/welcome.css'

type Copy = (typeof welcomeLockCopy)[keyof typeof welcomeLockCopy]
type Choice = 'import' | 'manual' | 'sync'

const FEATURES = [
  { icon: SquareTerminal, titleKey: 'welcome.sshTerminal' },
  { icon: FolderOpen, titleKey: 'welcome.sftpTransfer' },
  { icon: ArrowLeftRight, titleKey: 'welcome.portForwarding' },
  { icon: Sparkles, titleKey: 'welcome.aiAssistant' },
  { icon: Activity, titleKey: 'welcome.monitor' },
  { icon: RefreshCw, titleKey: 'welcome.crossDeviceSync' },
  { icon: Code2, titleKey: 'welcome.snippets' },
  { icon: Cable, titleKey: 'welcome.mcp' },
] as const

const STRENGTH_COLOR = ['', 'var(--workspace-status-bad)', 'var(--workspace-status-warn)', 'var(--workspace-primary-500)', 'var(--workspace-status-good)']
const PREVIEW_COUNT = 3

function passwordStrength(pw: string, c: Copy) {
  if (!pw) return { level: 0, label: '' }
  if (pw.length < 8) return { level: 1, label: c.tooShort }
  let score = 0
  if (/[a-z]/.test(pw)) score++
  if (/[A-Z]/.test(pw)) score++
  if (/[0-9]/.test(pw)) score++
  if (/[^a-zA-Z0-9]/.test(pw)) score++
  if (pw.length >= 12) score++
  if (score <= 2) return { level: 2, label: c.weak }
  if (score <= 3) return { level: 3, label: c.good }
  return { level: 4, label: c.strong }
}

const introQuery = '(max-width: 879px), (max-height: 540px)'
function subscribeIntro(change: () => void) {
  const media = window.matchMedia?.(introQuery)
  media?.addEventListener('change', change)
  return () => media?.removeEventListener('change', change)
}
function compactIntro() {
  return window.matchMedia?.(introQuery).matches ?? false
}

function WelcomeHero({ c, hosts, children }: { c: Copy; hosts: boolean; children?: ReactNode }) {
  const { t } = useT()
  const [expanded, setExpanded] = useState(false)

  return (
    <aside className="welcome-hero">
      <div className="welcome-scene">
        <div className="relative">
          {hosts ? <WelcomeIllustration hosts /> : <WelcomeVault openLabel={c.openSafe} closeLabel={c.closeSafe} />}
          <ul id="welcome-features" hidden={!expanded} className="welcome-features">
            {FEATURES.map(({ icon: Icon, titleKey }) => (
              <li key={titleKey} className="flex items-center gap-2.5">
                <Icon size={17} className="shrink-0 text-sky-300" />{t(titleKey)}
              </li>
            ))}
          </ul>
        </div>
        <h2 className="text-[clamp(24px,2.4vw,34px)] font-semibold tracking-tight">{hosts ? c.title : c.vaultTitle}</h2>
        <p className="mx-auto mt-3 max-w-[86%] text-balance text-sm leading-relaxed text-blue-100/80">{hosts ? c.intro : c.vaultIntro}</p>
        {children}
        <button type="button" aria-expanded={expanded} aria-controls="welcome-features"
          className="mt-5 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] text-sky-200 hover:bg-white/10 hover:text-white"
          onClick={() => setExpanded(!expanded)}>
          <LayoutGrid size={15} />{expanded ? c.hideFeatures : c.features}
          <ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
        </button>
      </div>
    </aside>
  )
}

function WelcomeToolbar({ onBack, onSkip }: { onBack?: () => void; onSkip?: () => void }) {
  const { t, locale, preference, setLocale } = useT()
  const { theme, toggleTheme } = useApp()
  return (
    <header className="welcome-toolbar">
      {onBack && <button type="button" aria-label={welcomeLockCopy[locale].backToIntro} onClick={onBack} className="entry-return"><ArrowLeft size={20} /></button>}
      <div className="welcome-brand">
        <img src={logoUrl} alt="" className="w-10" />ShellBeam
      </div>
      {onSkip && <button type="button" className="entry-skip" onClick={onSkip}>{t('guide.skip')}</button>}
      <div className="welcome-options flex items-center gap-2 text-[color:var(--workspace-text)]">
        <label className="relative flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium hover:bg-[color:var(--workspace-surface-800)]">
          <Globe2 size={16} />{LOCALE_OPTIONS.find(item => item.value === locale)?.label}<ChevronDown size={14} />
          <select aria-label={t('settings.language')} value={preference} onChange={event => setLocale(event.target.value as LocalePreference)}
            className="absolute inset-0 w-full cursor-pointer opacity-0">
            <option value="system">{t('settings.languageSystem')}</option>
            {LOCALE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <span className="h-4 w-px bg-[color:var(--workspace-border-soft)]" />
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[color:var(--workspace-surface-800)]"
          onClick={toggleTheme} aria-label={t('cmdPalette.toggleTheme')} title={t('cmdPalette.toggleTheme')}>
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </header>
  )
}

function SetupProgress({ c, step }: { c: Copy; step: 1 | 2 }) {
  return (
    <ol className="welcome-steps">
      <li aria-current={step === 1 ? 'step' : undefined}>
        <span>{step === 2 ? <Check size={15} strokeWidth={2.5} /> : 1}</span>{c.step1}
      </li>
      <li aria-current={step === 2 ? 'step' : undefined}>
        <span>2</span>{c.step2}
      </li>
    </ol>
  )
}

export function WelcomePage({ onDismiss, onOpenGuide }: { onDismiss: () => void; onOpenGuide: () => void }) {
  const { t, locale } = useT()
  const c = welcomeLockCopy[locale]
  const vault = useVault()
  const [view, setView] = useState<1 | 2 | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState<Choice | null>(null)

  useEffect(() => claimVaultSetup(), [])

  // The gate publishes "initialized" before an optional rename has finished.
  const current = busy ? 1 : view ?? (vault.vaultStatusState?.initialized ? 2 : 1)
  const compact = useSyncExternalStore(subscribeIntro, compactIntro, () => false)
  const [entered, setEntered] = useState(false)
  const canIntroduce = compact && current === 1 && !vault.vaultStatusState?.initialized && !busy
  const intro = canIntroduce && !entered
  const backToIntro = () => setEntered(false)
  useMobileBackHandler(canIntroduce && entered, backToIntro)
  const vaultName = vault.vaults.find(item => item.id === vault.activeVaultId)?.name ?? ''

  return (
    <div className="welcome" lang={locale} data-intro={intro || undefined} data-step={current}>
      <WelcomeToolbar onBack={canIntroduce && entered ? backToIntro : undefined} onSkip={intro ? onDismiss : undefined} />
      {(!compact || intro) && <WelcomeHero c={c} hosts={current === 2}>
        {intro && <div className="entry-controls">
          <button type="button" className="welcome-primary entry-next" onClick={() => setEntered(true)}>{c.createTitle}<ArrowRight size={18} /></button>
          <button type="button" className="entry-lesson" onClick={onOpenGuide}><BookOpen size={16} />{t('guide.start')}</button>
        </div>}
      </WelcomeHero>}
      <main className="welcome-main" key={current} hidden={intro} onFocusCapture={() => setEntered(true)}>
        <div className="welcome-content">
          <SetupProgress c={c} step={current} />
          <span className="sr-only" role="status">{fill(c.stepOf, { n: current })}</span>
          {current === 1
            ? <VaultStep c={c} vaultName={vaultName} busy={busy} setBusy={setBusy}
                onContinue={(warning) => { setNotice(warning); setView(2) }} />
            : <HostStep c={c} notice={notice} choice={choice} onChoice={setChoice} onBack={() => setView(1)} onDismiss={onDismiss} />}
          <footer className="welcome-footer">
            <button type="button" disabled={busy} onClick={onOpenGuide}><BookOpen size={15} />{t('guide.start')}</button>
            <span className="h-3 w-px bg-[color:var(--workspace-border-strong)]" />
            <button type="button" disabled={busy} data-testid="welcome-enter" onClick={onDismiss}>{t('guide.skip')}</button>
          </footer>
        </div>
      </main>
    </div>
  )
}

function StepHeader({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="welcome-heading">
      <h1>{title}</h1>
      <p>{desc}</p>
    </div>
  )
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 break-words rounded-lg bg-[color:var(--workspace-status-bad-bg)] px-3 py-2 text-[13px] text-[color:var(--workspace-status-bad-text)]">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0">{children}</span>
    </div>
  )
}

function PasswordField({ id, c, label, placeholder, value, onChange, busy, invalid, feedback }: {
  id: string
  c: Copy
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  busy: boolean
  invalid?: boolean
  feedback?: ReactNode
}) {
  const [reveal, setReveal] = useState(false)
  return (
    <div>
      <div className="welcome-label">
        <label id={`${id}-label`} htmlFor={id}>{label}</label>
        <span id={`${id}-feedback`} role="status" className="inline-flex items-center gap-1.5 text-xs font-medium">{feedback}</span>
      </div>
      <div className="welcome-input">
        <LockKeyhole size={17} />
        <input id={id} data-testid={id} type={reveal ? 'text' : 'password'} value={value} placeholder={placeholder}
          onChange={event => onChange(event.target.value)} autoComplete="new-password" disabled={busy}
          aria-invalid={invalid} aria-describedby={`${id}-feedback`} />
        <button type="button" disabled={busy} aria-label={reveal ? c.hidePassword : c.showPassword} aria-controls={id} aria-describedby={`${id}-label`}
          onClick={() => setReveal(!reveal)}>
          {reveal ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  )
}

function VaultStep({ c, vaultName, onContinue, busy, setBusy }: {
  c: Copy
  vaultName: string
  onContinue: (warning: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
}) {
  const vault = useVault()
  const submit = useVaultSetupSubmit()
  const status = vault.vaultStatusState
  const [name, setName] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [ack, setAck] = useState(false)
  const [error, setError] = useState('')

  if (status?.initialized && !busy) {
    return (
      <>
        <CircleCheck size={40} className="mb-5 text-[color:var(--workspace-status-good)]" />
        <StepHeader title={c.vaultReady} desc={status.unlocked ? fill(c.vaultReadyDesc, { name: vaultName }) : c.vaultLocked} />
        <button type="button" onClick={() => onContinue('')} className="welcome-primary">{c.continue}<ArrowRight size={17} /></button>
      </>
    )
  }

  const nameValue = name ?? vaultName
  const strength = passwordStrength(password, c)
  const matches = confirm.length > 0 && confirm === password
  const canCreate = !!submit && !busy && password.length >= 8 && matches && ack

  async function handleCreate() {
    if (!submit || !canCreate) return
    setBusy(true)
    setError('')
    try {
      await submit(password)
      let warning = ''
      const nextName = nameValue.trim()
      if (nextName && nextName !== vaultName) {
        try {
          await updateVault(vault.activeVaultId, nextName)
          await vault.refreshVaults()
        } catch (e) {
          warning = fill(c.renameFailed, { error: String(e instanceof Error ? e.message : e) })
        }
      }
      setPassword('')
      setConfirm('')
      onContinue(warning)
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form data-testid="welcome-vault-form" onSubmit={event => { event.preventDefault(); void handleCreate() }}>
      <StepHeader title={c.createTitle} desc={c.createDesc} />
      <div className="space-y-5">
        <div>
          <label htmlFor="welcome-name" className="welcome-label">{c.vaultName}</label>
          <div className="welcome-input">
            <Vault size={17} />
            <input id="welcome-name" value={nameValue} placeholder={vaultName} onChange={event => setName(event.target.value)} disabled={busy} autoComplete="off" />
          </div>
        </div>
        <PasswordField c={c} id="welcome-master-password" label={c.masterPassword} placeholder={c.tooShort}
          value={password} onChange={setPassword} busy={busy}
          feedback={strength.level > 0 && <>
            <span aria-hidden="true" className="flex gap-1">
              {[1, 2, 3, 4].map(i => (
                <span key={i} className="h-1 w-4 rounded-full" style={{ background: i <= strength.level ? STRENGTH_COLOR[strength.level] : 'var(--workspace-meter-track)' }} />
              ))}
            </span>
            {strength.label}
          </>} />
        <PasswordField c={c} id="welcome-confirm-password" label={c.confirmPassword} placeholder={c.confirmHint}
          value={confirm} onChange={setConfirm} busy={busy} invalid={!!confirm && !matches}
          feedback={confirm && (matches
            ? <span className="inline-flex items-center gap-1 text-[color:var(--workspace-status-good-text)]"><Check size={14} />{c.match}</span>
            : <span className="text-[color:var(--workspace-status-bad-text)]">{c.mismatch}</span>)} />
        <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-5">
          <input data-testid="welcome-vault-ack" type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} disabled={busy}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--workspace-primary-500)]" />
          {c.ack}
        </label>
        {error && <ErrorLine>{error}</ErrorLine>}
        <button data-testid="welcome-create-vault" type="submit" disabled={!canCreate} className="welcome-primary">
          {busy ? <><Loader2 size={17} className="animate-spin" />{c.creating}</> : <>{c.createContinue}<ArrowRight size={17} /></>}
        </button>
      </div>
    </form>
  )
}

function HostStep({ c, notice, choice, onChoice, onBack, onDismiss }: {
  c: Copy
  notice: string
  choice: Choice | null
  onChoice: (value: Choice) => void
  onBack: () => void
  onDismiss: () => void
}) {
  const app = useApp()
  const hosts = useHosts()
  const vault = useVault()
  const [entries, setEntries] = useState<SshConfigEntry[] | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  useEffect(() => {
    let alive = true
    parseSshConfig()
      .then(res => { if (alive) setEntries(res.filter(e => !isGitHostingHost(e))) })
      .catch(() => { if (alive) setEntries([]) })
    return () => { alive = false }
  }, [])

  const found = entries?.length ?? 0
  const canImport = found > 0
  const preferred = choice ?? 'import'
  const active = preferred === 'import' && entries?.length === 0 ? 'manual' : preferred
  const importHint = !entries ? c.importScanning
    : !canImport ? c.importNone
    : found === 1 ? c.importOne
    : fill(c.importFound, { count: found })
  const action = {
    import: !entries ? c.importScanning : found === 1 ? c.importSingle : fill(c.importN, { count: found }),
    manual: c.addHost,
    sync: c.openSync,
  }

  function proceed() {
    if (active === 'import') { if (canImport) setImportOpen(true); return }
    if (active === 'manual') {
      app.setPcSidebarNav('hosts')
      hosts.setPcOpenAddHost(true)
    } else {
      app.setPcSidebarNav('sync')
    }
    onDismiss()
  }

  return (
    <>
      <StepHeader title={c.hostsTitle} desc={c.hostsDesc} />
      {notice && <div className="mb-4"><ErrorLine>{notice}</ErrorLine></div>}
      <div role="radiogroup" aria-label={c.hostsTitle} className="space-y-3">
        <ChoiceCard value="import" selected={active === 'import'} disabled={!canImport} onSelect={onChoice}
          icon={FileInput} title={c.importSsh} sub={importHint} badge={canImport ? c.recommended : undefined}>
          {active === 'import' && canImport && entries && (
            <span className="welcome-preview">
              {entries.slice(0, PREVIEW_COUNT).map((entry, i) => (
                <span key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                    <span className="truncate" title={entry.alias}>{entry.alias}</span>
                    {entry.proxyJump && <span title={c.viaJump}><Route size={13} aria-label={c.viaJump} /></span>}
                  </span>
                  <span className="truncate font-mono text-[color:var(--workspace-text-muted)]">
                    {entry.user ? `${entry.user}@` : ''}{entry.hostName || entry.alias}{entry.port && entry.port !== 22 ? `:${entry.port}` : ''}
                  </span>
                </span>
              ))}
              {found > PREVIEW_COUNT && <span>{fill(c.more, { count: found - PREVIEW_COUNT })}</span>}
            </span>
          )}
        </ChoiceCard>
        <ChoiceCard value="manual" selected={active === 'manual'} onSelect={onChoice} title={c.manual} sub={c.manualSub} icon={Plus} />
        <ChoiceCard value="sync" selected={active === 'sync'} onSelect={onChoice} title={c.sync} sub={c.syncSub} icon={QrCode} />
      </div>
      <div className="mt-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="welcome-back"><ArrowLeft size={16} />{c.back}</button>
        <button data-testid="welcome-host-action" type="button" onClick={proceed} disabled={active === 'import' && !canImport} className="welcome-primary">
          {action[active]}<ArrowRight size={17} />
        </button>
      </div>
      {importOpen && (
        <SshImportDialog
          vaultId={vault.activeVaultId}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false)
            void hosts.refreshHosts()
            app.setPcSidebarNav('hosts')
            onDismiss()
          }}
        />
      )}
    </>
  )
}

function ChoiceCard({ value, selected, disabled, onSelect, title, sub, icon: Icon, badge, children }: {
  value: Choice
  selected: boolean
  disabled?: boolean
  onSelect: (value: Choice) => void
  title: string
  sub: string
  icon: LucideIcon
  badge?: string
  children?: ReactNode
}) {
  return (
    <label className="welcome-choice">
      <span className="welcome-choice-icon"><Icon size={18} /></span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-semibold text-[color:var(--workspace-text-strong)]">
          {title}
          {badge && <span className="rounded bg-[color:var(--workspace-accent-soft)] px-1.5 py-px text-[11px] font-medium text-[color:var(--workspace-accent-text)]">{badge}</span>}
        </span>
        <span id={`welcome-${value}-hint`} className="mt-1 block text-xs leading-relaxed text-[color:var(--workspace-text-muted)]">{sub}</span>
      </span>
      <input type="radio" name="welcome-host-source" aria-label={title} aria-describedby={`welcome-${value}-hint`} value={value} checked={selected} disabled={disabled}
        onChange={() => onSelect(value)} className="h-4 w-4 cursor-pointer accent-[color:var(--workspace-primary-500)]" />
      {children}
    </label>
  )
}
