import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WelcomePage } from './welcome-page'
import { useWelcomePage } from '@/hooks/use-welcome-page'
import { I18nProvider } from '@/lib/i18n'
import { offerVaultSetup } from '@/lib/vault-setup-handoff'
import { parseSshConfig } from '@/lib/hosts'
import { updateVault } from '@/lib/vaults'

const mocks = vi.hoisted(() => ({
  vault: {
    vaultStatusState: { initialized: false, unlocked: false, secretCount: 0 } as { initialized: boolean; unlocked: boolean; secretCount: number } | null,
    vaults: [{ id: 'personal', name: 'Personal', createdAt: 0, isDefault: true }],
    activeVaultId: 'personal',
    refreshVaults: vi.fn(async () => {}),
  },
  app: { setPcSidebarNav: vi.fn(), theme: 'light', toggleTheme: vi.fn() },
  hosts: { setPcOpenAddHost: vi.fn(), refreshHosts: vi.fn(async () => {}) },
}))

vi.mock('@/contexts/vault-context', () => ({ useVault: () => mocks.vault }))
vi.mock('@/contexts/app-context', () => ({ useApp: () => mocks.app }))
vi.mock('@/contexts/hosts-context', () => ({ useHosts: () => mocks.hosts }))
vi.mock('@/lib/hosts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/hosts')>()
  return {
    ...actual,
    parseSshConfig: vi.fn(),
  }
})
vi.mock('@/lib/vaults', () => ({ updateVault: vi.fn(async () => ({})) }))
vi.mock('@/components/ssh-import-dialog', () => ({
  SshImportDialog: ({ onImported }: { onImported: () => void }) => <button type="button" data-testid="ssh-import-dialog" onClick={onImported} />,
}))

const SSH_ENTRIES = [
  { alias: 'prod-web-01', hostName: '47.242.18.6', port: null, user: 'root', identityFile: null, proxyJump: null },
  { alias: 'db-master', hostName: '10.0.3.12', port: 2222, user: 'postgres', identityFile: '~/.ssh/id', proxyJump: 'bastion' },
]

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('shellbeam.locale', 'en')
  mocks.vault.vaultStatusState = { initialized: false, unlocked: false, secretCount: 0 }
  vi.mocked(parseSshConfig).mockResolvedValue(SSH_ENTRIES)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function fillVaultForm(password = 'Str0ng!Passw0rd') {
  fireEvent.change(screen.getByTestId('welcome-master-password'), { target: { value: password } })
  fireEvent.change(screen.getByTestId('welcome-confirm-password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('checkbox'))
}

describe('welcome onboarding', () => {
  it('keeps mobile intro navigation separate from vault creation and retains a draft', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('879px'), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }))
    const dismiss = vi.fn()
    render(<WelcomePage onDismiss={dismiss} onOpenGuide={vi.fn()} />)
    expect(screen.getByTestId('welcome-vault-form')).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Close the safe' }))
    expect(screen.getByRole('button', { name: 'Open the safe' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create a vault' }))
    const name = screen.getByLabelText('Vault name')
    fireEvent.change(name, { target: { value: 'My devices' } })
    fireEvent.click(screen.getByRole('button', { name: 'Back to welcome' }))
    expect(name).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Create a vault' }))
    expect(name).toHaveValue('My devices')
    expect(dismiss).not.toHaveBeenCalled()
  })
  it('offers the tutorial, skip, monitoring, and MCP without initiating any action', () => {
    const onDismiss = vi.fn()
    const onOpenGuide = vi.fn()
    render(<WelcomePage onDismiss={onDismiss} onOpenGuide={onOpenGuide} />)
    expect(screen.getByText('Native server monitoring')).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Explore features' }))
    expect(screen.getByText('Native server monitoring')).toBeVisible()
    expect(screen.getByText('Agent access (MCP)')).toBeVisible()
    expect(onDismiss).not.toHaveBeenCalled()
    expect(onOpenGuide).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Start the guided tour' }))
    expect(onOpenGuide).toHaveBeenCalledOnce()
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Go straight to the app' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
  it('keeps form values when switching language and toggles each password separately', () => {
    render(<I18nProvider><WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} /></I18nProvider>)
    const password = screen.getByTestId('welcome-master-password')
    expect(password).toHaveAttribute('placeholder', 'At least 8 characters')
    fillVaultForm()
    fireEvent.click(screen.getAllByRole('button', { name: 'Show password' })[0])
    expect(password).toHaveAttribute('type', 'text')
    expect(screen.getByTestId('welcome-confirm-password')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: /Toggle dark/ }))
    expect(mocks.app.toggleTheme).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'zh-CN' } })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('创建保管库')
    expect(screen.getByText('两次输入一致')).toBeVisible()
    expect(screen.getByRole('checkbox')).toBeChecked()
  })
  it('creates the vault through the gate handler and moves on to adding hosts', async () => {
    const submit = vi.fn(async () => {})
    render(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
    let release = () => {}
    act(() => { release = offerVaultSetup(submit) })
    const create = screen.getByTestId('welcome-create-vault')
    expect(create).toBeDisabled()
    fireEvent.change(screen.getByTestId('welcome-master-password'), { target: { value: 'Str0ng!Passw0rd' } })
    fireEvent.change(screen.getByTestId('welcome-confirm-password'), { target: { value: 'different' } })
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
    expect(create).toBeDisabled()
    fireEvent.change(screen.getByTestId('welcome-confirm-password'), { target: { value: 'Str0ng!Passw0rd' } })
    expect(create).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(create).toBeEnabled()
    fireEvent.click(create)
    await screen.findByText('Step 2 of 2')
    expect(submit).toHaveBeenCalledWith('Str0ng!Passw0rd')
    expect(updateVault).not.toHaveBeenCalled()
    expect(await screen.findByText('prod-web-01')).toBeInTheDocument()
    expect(screen.getByText(/postgres@10\.0\.3\.12:2222/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Import 2 hosts' })).toBeEnabled()
    act(release)
  })
  it('keeps the form open with the error when creation fails, and cannot create without the gate handler', async () => {
    render(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
    fillVaultForm()
    expect(screen.getByTestId('welcome-create-vault')).toBeDisabled()
    let release = () => {}
    act(() => { release = offerVaultSetup(vi.fn(async () => { throw new Error('disk full') })) })
    fireEvent.click(screen.getByTestId('welcome-create-vault'))
    expect(await screen.findByText('disk full')).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
    act(release)
  })
  it('renames the vault when the name was changed', async () => {
    render(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
    let release = () => {}
    act(() => { release = offerVaultSetup(vi.fn(async () => {})) })
    fireEvent.change(screen.getByDisplayValue('Personal'), { target: { value: 'Work' } })
    fillVaultForm()
    fireEvent.click(screen.getByTestId('welcome-create-vault'))
    await screen.findByText('Step 2 of 2')
    expect(updateVault).toHaveBeenCalledWith('personal', 'Work')
    expect(mocks.vault.refreshVaults).toHaveBeenCalled()
    act(release)
  })
  it('waits for a pending rename before leaving the vault form and reports any failure', async () => {
    let rejectRename!: (error: Error) => void
    vi.mocked(updateVault).mockImplementationOnce(() => new Promise((_, reject) => { rejectRename = reject }))
    const release = offerVaultSetup(vi.fn(async () => {}))
    const page = <WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />
    const { rerender } = render(page)
    try {
      fireEvent.change(screen.getByDisplayValue('Personal'), { target: { value: 'Work' } })
      fillVaultForm()
      fireEvent.click(screen.getByTestId('welcome-create-vault'))
      await waitFor(() => expect(updateVault).toHaveBeenCalledOnce())
      mocks.vault.vaultStatusState = { initialized: true, unlocked: true, secretCount: 0 }
      rerender(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
      expect(screen.getByTestId('welcome-enter')).toBeDisabled()
      expect(parseSshConfig).not.toHaveBeenCalled()
      rejectRename(new Error('name taken'))
      expect(await screen.findByRole('alert')).toHaveTextContent('name taken')
      expect(await screen.findByText('prod-web-01')).toBeVisible()
    } finally {
      release()
    }
  })
  it('starts at host setup for an existing vault and opens the existing add-host and import flows', async () => {
    mocks.vault.vaultStatusState = { initialized: true, unlocked: true, secretCount: 2 }
    const onDismiss = vi.fn()
    render(<WelcomePage onDismiss={onDismiss} onOpenGuide={vi.fn()} />)
    expect(screen.getByText('Step 2 of 2')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 hosts' }))
    fireEvent.click(screen.getByTestId('ssh-import-dialog'))
    expect(mocks.hosts.refreshHosts).toHaveBeenCalled()
    expect(mocks.app.setPcSidebarNav).toHaveBeenCalledWith('hosts')
    expect(onDismiss).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('radio', { name: /Add manually/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Add host' }))
    expect(mocks.hosts.setPcOpenAddHost).toHaveBeenCalledWith(true)
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })
  it('falls back to manual add when ~/.ssh/config has no hosts', async () => {
    mocks.vault.vaultStatusState = { initialized: true, unlocked: true, secretCount: 0 }
    vi.mocked(parseSshConfig).mockResolvedValue([])
    render(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('No hosts found in ~/.ssh/config')).toBeInTheDocument())
    expect(screen.getByRole('radio', { name: /Add manually/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Import SSH config/ })).toBeDisabled()
    expect(screen.queryByText('Recommended')).not.toBeInTheDocument()
  })
  it('keeps the chosen source when going back to a ready vault and continuing to sync', async () => {
    mocks.vault.vaultStatusState = { initialized: true, unlocked: true, secretCount: 0 }
    const onDismiss = vi.fn()
    render(<WelcomePage onDismiss={onDismiss} onOpenGuide={vi.fn()} />)
    await screen.findByText('prod-web-01')
    fireEvent.click(screen.getByRole('radio', { name: /Sync from another device/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Vault is ready')
    expect(screen.getByText('Vault')).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByTestId('welcome-master-password')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Recommended')
    expect(screen.queryByText('prod-web-01')).not.toBeInTheDocument()
    expect(screen.getByText('Hosts')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('radio', { name: /Sync from another device/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Open sync' }))
    expect(mocks.app.setPcSidebarNav).toHaveBeenCalledWith('sync')
    expect(onDismiss).toHaveBeenCalledOnce()
  })
  it('only recommends import for eligible hosts and uses singular copy for one host', async () => {
    mocks.vault.vaultStatusState = { initialized: true, unlocked: true, secretCount: 0 }
    vi.mocked(parseSshConfig).mockResolvedValue([SSH_ENTRIES[0], { ...SSH_ENTRIES[1], hostName: 'github.com' }])
    render(<WelcomePage onDismiss={vi.fn()} onOpenGuide={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Import 1 host' })).toBeEnabled()
    expect(screen.getByText('Recommended')).toBeVisible()
    expect(screen.queryByText('db-master')).not.toBeInTheDocument()
  })
  it('shows on first launch and respects existing welcomeSeen on later launches', () => {
    const first = renderHook(useWelcomePage)
    expect(first.result.current.show).toBe(true)
    act(() => first.result.current.dismiss())
    expect(first.result.current.show).toBe(false)
    first.unmount()
    const later = renderHook(useWelcomePage)
    expect(later.result.current.show).toBe(false)
    expect(localStorage.getItem('shellbeam.guide.v1')).toBeNull()
  })
  it('can dismiss even if local storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const { result } = renderHook(useWelcomePage)
    act(() => result.current.dismiss())
    expect(result.current.show).toBe(false)
  })
})
