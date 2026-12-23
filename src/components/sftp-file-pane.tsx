import { useMemo, useState } from 'react'
import { useT } from '@/lib/i18n'
import {
  RefreshCw,
  Ellipsis,
  Folder,
  FileCode2,
  FileText,
  ArrowUp,
  CornerLeftUp,
  Filter,
  Trash2,
  Pencil,
  FolderPlus,
  Check,
  X,
  Shield,
  Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fill } from '@/lib/locales/probe-install'
import { sftpCopyFor } from '@/lib/locales/workspace-extras'
import { formatBytes } from '@/lib/sftp-transfers'
import { cn } from '@/lib/utils'
import { FileTypeIcon } from './file-type-icon'

export type UnifiedEntry = {
  path: string
  fileName: string
  /** For a symbolic link, whether its target is a directory. */
  isDir: boolean
  size?: number
  modifiedAt?: number
  isSymlink?: boolean
  linkTarget?: string
  linkBroken?: boolean
}

const entryTimeFormatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function formatTime(ms?: number) {
  if (!ms) return '-'
  return entryTimeFormatter.format(ms)
}

export interface FilePaneProps {
  windowControls?: {
    footer: string
    label: string
    icon: React.ReactNode
    enabled: boolean
    transfer: () => void
  }
  title: string
  icon: React.ReactNode
  badge?: React.ReactNode
  entries: UnifiedEntry[]
  currentDir: string
  loading: boolean
  selectedPaths: Set<string>
  onDirChange: (dir: string) => void
  onRefresh: () => void
  onGoUp: () => void
  onEnterDir: (path: string) => void
  onToggleSelect: (path: string) => void
  onSelectAll: (paths: string[]) => void
  onClearSelection: () => void
  filter: string
  onFilterChange: (v: string) => void
  placeholder?: React.ReactNode
  onDelete?: (path: string) => void
  onDeletePaths?: (paths: string[]) => void
  onRename?: (oldPath: string, newName: string) => void
  onCreateDir?: (name: string) => void
  onChmod?: (path: string, mode: number) => void
  onDropFiles?: (files: FileList) => void
  mutationsDisabled?: boolean
  /** Touch multi-select: tapping a row toggles it, folders included, instead of opening it. */
  selectionMode?: boolean
}

export function FilePane({
  windowControls, title, icon, badge, entries, currentDir, loading, selectedPaths,
  onDirChange, onRefresh, onGoUp, onEnterDir, onToggleSelect,
  onSelectAll, onClearSelection, filter, onFilterChange, placeholder,
  onDelete, onDeletePaths, onRename, onCreateDir, onChmod, onDropFiles, mutationsDisabled = false, selectionMode = false,
}: FilePaneProps) {
  const { t, locale } = useT()
  const c = sftpCopyFor(locale)
  const filtered = useMemo(() => {
    if (!filter.trim()) return entries
    const q = filter.toLowerCase()
    return entries.filter((e) => e.fileName.toLowerCase().includes(q))
  }, [entries, filter])

  const allVisibleSelected = filtered.length > 0 && filtered.every(entry => selectedPaths.has(entry.path))
  const [toolsOpen, setToolsOpen] = useState(false)
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [creatingDir, setCreatingDir] = useState(false)
  const [newDirName, setNewDirName] = useState('')
  const [chmodPath, setChmodPath] = useState<string | null>(null)
  const [chmodValue, setChmodValue] = useState('755')
  const [dragging, setDragging] = useState(false)
  const [dragCount, setDragCount] = useState(0)

  const hasActions = !!(onDelete || onDeletePaths || onRename || onCreateDir || onChmod)
  const selectedEntry = selectedPaths.size === 1
    ? entries.find((e) => selectedPaths.has(e.path)) ?? null
    : null

  function startRename() {
    if (!selectedEntry || !onRename) return
    setRenamingPath(selectedEntry.path)
    setRenameValue(selectedEntry.fileName)
  }

  function confirmRename() {
    if (!renamingPath || !renameValue.trim() || !onRename) return
    onRename(renamingPath, renameValue.trim())
    setRenamingPath(null)
    setRenameValue('')
  }

  function confirmCreateDir() {
    if (!newDirName.trim() || !onCreateDir) return
    onCreateDir(newDirName.trim())
    setCreatingDir(false)
    setNewDirName('')
  }

  const loadingSkeleton = (
    <div data-testid="sftp-file-pane-skeleton" className="space-y-2 px-3 py-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          data-testid="sftp-file-row-skeleton"
          className="flex items-center gap-3 rounded-lg px-1 py-1.5"
        >
          <div className="h-3 w-3 animate-pulse rounded-sm bg-[var(--workspace-surface-700)]" />
          <div className="h-3.5 w-3.5 shrink-0 animate-pulse rounded bg-[var(--workspace-surface-700)]" />
          <div className="min-w-0 flex-1">
            <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-[var(--workspace-surface-700)]" />
          </div>
          <div className="hidden w-16 shrink-0 sm:block">
            <div className="h-2.5 w-full animate-pulse rounded-full bg-[var(--workspace-surface-700)]" />
          </div>
          <div className="hidden w-28 shrink-0 lg:block">
            <div className="h-2.5 w-full animate-pulse rounded-full bg-[var(--workspace-surface-800)]" />
          </div>
        </div>
      ))}
    </div>
  )

  const iconButton = 'h-7 w-7 p-0 text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-700)] hover:text-[var(--workspace-text-strong)]'
  const canDrop = !!onDropFiles && !mutationsDisabled
  const canGoUp = currentDir.replace(/\/$/, '').split('/').length > 1

  const goUp = (
    <Button variant="ghost" size="sm" className={iconButton} onClick={onGoUp} title={t('sftpPane.parentDir')}>
      <ArrowUp className="h-3.5 w-3.5" />
    </Button>
  )
  const actions = <>
    {onCreateDir && (
      <Button variant="ghost" size="sm" className={iconButton} title={t('sftpPane.newFolder')}
        disabled={mutationsDisabled} onClick={() => { setCreatingDir(true); setNewDirName('') }}>
        <FolderPlus className="h-3.5 w-3.5" />
      </Button>
    )}
    {onRename && (
      <Button variant="ghost" size="sm" className={iconButton} title={t('sftpPane.rename')}
        disabled={!selectedEntry || mutationsDisabled} onClick={startRename}>
        <Pencil className="h-3.5 w-3.5" />
      </Button>
    )}
    {onChmod && (
      <Button variant="ghost" size="sm" className={iconButton} title={t('sftpPane.chmod')}
        disabled={!selectedEntry || mutationsDisabled}
        onClick={() => { if (selectedEntry) { setChmodPath(selectedEntry.path); setChmodValue('755') } }}>
        <Shield className="h-3.5 w-3.5" />
      </Button>
    )}
    {(onDelete || onDeletePaths) && (
      <Button variant="ghost" size="sm" className={cn(iconButton, 'hover:text-[var(--workspace-status-bad)]')} title={t('sftpPane.delete')}
        disabled={selectedPaths.size === 0 || mutationsDisabled}
        onClick={() => {
          if (onDeletePaths) onDeletePaths([...selectedPaths])
          else for (const p of selectedPaths) onDelete?.(p)
        }}>
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    )}
  </>

  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-[var(--workspace-text)]', windowControls ? 'os-directory' : 'sb-card')}>
      <div className="sftp-tools flex min-h-[48px] items-center gap-2 border-b border-[color:var(--workspace-border-soft)] px-3 py-2">
        <span className="shrink-0 text-[var(--workspace-text-muted)]">{icon}</span>
        <span title={title} className="min-w-0 truncate text-[13px] font-semibold text-[var(--workspace-text-strong)]">{title}</span>
        {badge && (
          <span className="min-w-0 truncate rounded-md bg-[var(--workspace-surface-800)] px-2 py-0.5 text-xs text-[var(--workspace-text-muted)]">{badge}</span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {!windowControls && goUp}
          <Button variant="ghost" size="sm" className={iconButton} onClick={onRefresh} disabled={loading} title={c.refresh}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </Button>
          {windowControls ? (
            <>
              {hasActions && <Button variant="ghost" size="sm" className={iconButton} title={t('sftpPane.actions')}
                aria-label={t('sftpPane.actions')} aria-expanded={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
                <Ellipsis />
              </Button>}
              <Button variant="ghost" size="sm" className={iconButton} title={windowControls.label}
                aria-label={windowControls.label} disabled={!windowControls.enabled} onClick={windowControls.transfer}>
                {windowControls.icon}
              </Button>
            </>
          ) : actions}
          {!hasActions && !windowControls && (
            <span className="ml-1 shrink-0 text-[11px] text-[var(--workspace-text-subtle)]">{entries.length} items</span>
          )}
        </div>
      </div>

      {windowControls && hasActions && toolsOpen && (
        <div className="os-file-actions" role="group" aria-label={t('sftpPane.actions')}>
          {actions}
        </div>
      )}
      <div className="sftp-path flex items-center gap-2 border-b border-[color:var(--workspace-border-soft)] px-3 py-1.5">
        {windowControls && goUp}
        <input
          aria-label={t('sftpPane.path')}
          type="text"
          value={currentDir}
          onChange={(e) => onDirChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onRefresh() }}
          className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1 py-1 font-mono text-xs text-[var(--workspace-text-muted)] outline-none focus:bg-[var(--workspace-surface-800)] focus:text-[var(--workspace-text-strong)] focus:ring-1 focus:ring-[hsl(var(--primary)/0.4)]"
        />
        <label data-filtered={!!filter || undefined} className="flex w-28 shrink-0 items-center gap-1.5 rounded-md bg-[var(--workspace-surface-800)] px-2 py-1 sm:w-36">
          <Filter className="h-3 w-3 shrink-0 text-[var(--workspace-text-subtle)]" />
          <input
            type="text"
            aria-label={t('sftpPane.filter')}
            value={filter}
            onChange={(e) => onFilterChange(e.target.value)}
            placeholder={t('sftpPane.filter')}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--workspace-text-strong)] outline-none placeholder:text-[var(--workspace-text-subtle)]"
          />
        </label>
        {!windowControls && selectedPaths.size > 0 && (
          <span className="shrink-0 text-xs font-medium text-[var(--workspace-text-strong)]">{t('sftpPane.selected', { n: selectedPaths.size })}</span>
        )}
      </div>

      <div className="sftp-fields flex items-center gap-2 border-b border-[color:var(--workspace-border-soft)] px-3 py-2 text-xs font-medium text-[var(--workspace-text-subtle)]">
        <input
          type="checkbox"
          aria-label={t('sftpPane.selectAll')}
          checked={allVisibleSelected}
          disabled={filtered.length === 0}
          onChange={() => { if (allVisibleSelected) onClearSelection(); else onSelectAll(filtered.map(entry => entry.path)) }}
          className="h-3 w-3 shrink-0 accent-[hsl(var(--primary))]"
        />
        <span className="min-w-0 flex-1">{t('sftpPane.name')}</span>
        <span className="hidden w-16 text-right sm:block">{t('sftpPane.size')}</span>
        <span className="hidden w-28 text-right lg:block">{t('sftpPane.modified')}</span>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col"
        onDragOver={(e) => { if (canDrop) { e.preventDefault(); setDragging(true); setDragCount(e.dataTransfer?.items?.length ?? 0) } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (canDrop && e.dataTransfer.files.length) onDropFiles?.(e.dataTransfer.files) }}>
      <div className="min-h-0 flex-1 overflow-auto">
        {chmodPath && onChmod && (
          <div className="flex items-center gap-1.5 border-b border-[color:var(--workspace-border-soft)] bg-[var(--workspace-accent-subtle)] px-3 py-1.5">
            <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--workspace-accent-text)]" />
            <span className="text-xs text-[var(--workspace-text-muted)]">chmod</span>
            <input type="text" value={chmodValue} onChange={(e) => setChmodValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { const m = parseInt(chmodValue, 8); if (!isNaN(m)) { onChmod(chmodPath, m); setChmodPath(null) } }
                if (e.key === 'Escape') setChmodPath(null)
              }}
              placeholder="755" autoFocus maxLength={4}
              className="w-16 bg-transparent font-mono text-xs outline-none" />
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0"
              onClick={() => { const m = parseInt(chmodValue, 8); if (!isNaN(m)) { onChmod(chmodPath, m); setChmodPath(null) } }}>
              <Check className="h-3 w-3 text-[var(--workspace-status-good)]" />
            </Button>
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => setChmodPath(null)}>
              <X className="h-3 w-3" />
            </Button>
          </div>
        )}
        {creatingDir && (
          <div className="flex items-center gap-1.5 border-b border-[color:var(--workspace-border-soft)] bg-[var(--workspace-accent-subtle)] px-3 py-1.5">
            <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[var(--workspace-accent-text)]" />
            <input type="text" value={newDirName} onChange={(e) => setNewDirName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') confirmCreateDir(); if (e.key === 'Escape') setCreatingDir(false) }}
              placeholder={t('sftpPane.folderName')} autoFocus
              className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none" />
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={confirmCreateDir}><Check className="h-3 w-3 text-[var(--workspace-status-good)]" /></Button>
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => setCreatingDir(false)}><X className="h-3 w-3" /></Button>
          </div>
        )}
        {placeholder ? placeholder : loading ? (
          loadingSkeleton
        ) : (
          <>
            {canGoUp && !windowControls && (
              <button type="button" onClick={onGoUp} title={c.parentDir}
                className="flex w-full items-center gap-2 border-b border-[color:var(--workspace-border-soft)] px-3 py-2 text-left text-xs text-[var(--workspace-text-muted)] transition-colors hover:bg-[var(--workspace-surface-800)] md:py-1.5">
                <span className="h-3 w-3 shrink-0" />
                <CornerLeftUp className="h-3.5 w-3.5 shrink-0" />
                <span>..</span>
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--workspace-text-subtle)]">{t('sftpPane.emptyDir')}</p>
            ) : filtered.map((entry) => (
              <div
                key={entry.path}
                data-selected={selectedPaths.has(entry.path) || undefined}
                className={cn(
                  'sftp-entry flex items-center gap-2 border-b border-[color:var(--workspace-border-soft)] px-3 py-2.5 text-xs transition-colors md:py-1.5',
                  selectionMode && 'min-h-[48px] gap-3 text-sm',
                  selectedPaths.has(entry.path)
                    ? 'bg-[var(--workspace-surface-row-selected)] shadow-[inset_3px_0_0_hsl(var(--primary))]'
                    : 'hover:bg-[var(--workspace-surface-800)]',
                )}
              >
                <input
                  type="checkbox"
                  aria-label={entry.fileName}
                  checked={selectedPaths.has(entry.path)}
                  onChange={() => onToggleSelect(entry.path)}
                  className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))] md:h-3 md:w-3"
                />
                {renamingPath === entry.path ? (
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <FileTypeIcon fileName={entry.fileName} isDir={entry.isDir} isSymlink={entry.isSymlink} linkBroken={entry.linkBroken} />
                    <input type="text" value={renameValue} onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') confirmRename(); if (e.key === 'Escape') setRenamingPath(null) }}
                      autoFocus className="min-w-0 flex-1 rounded bg-[var(--workspace-surface-800)] px-1 text-xs outline-none focus:ring-1 focus:ring-[hsl(var(--primary)/0.4)]" />
                    <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={confirmRename}><Check className="h-3 w-3 text-[var(--workspace-status-good)]" /></Button>
                    <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => setRenamingPath(null)}><X className="h-3 w-3" /></Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    title={entry.fileName}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => {
                      if (entry.isDir && !selectionMode && window.matchMedia('(max-width: 767px)').matches) {
                        onEnterDir(entry.path)
                      } else {
                        onToggleSelect(entry.path)
                      }
                    }}
                    onDoubleClick={() => { if (entry.isDir && !selectionMode) onEnterDir(entry.path) }}
                  >
                    {windowControls && !entry.isSymlink && !entry.linkBroken
                      ? <DirectoryGlyph entry={entry} />
                      : <FileTypeIcon fileName={entry.fileName} isDir={entry.isDir} isSymlink={entry.isSymlink} linkBroken={entry.linkBroken} />}
                    <span className={cn('truncate', entry.linkBroken ? 'text-[var(--workspace-text-muted)] line-through decoration-[var(--workspace-status-bad)]' : 'text-[var(--workspace-text-strong)]')}>{entry.fileName}</span>
                    {entry.isSymlink && entry.linkTarget && <span className="min-w-0 shrink truncate text-[var(--workspace-text-subtle)]" title={entry.linkBroken ? `${entry.linkTarget} (${t('sftpPane.linkBroken')})` : entry.linkTarget}>
                      → {entry.linkTarget}{entry.linkBroken && <span className="ml-1 text-[var(--workspace-status-bad)]">({t('sftpPane.linkBroken')})</span>}
                    </span>}
                  </button>
                )}
                <span className="hidden w-16 shrink-0 text-right font-mono text-[var(--workspace-text-muted)] sm:block">{entry.isDir ? '—' : formatBytes(entry.size)}</span>
                <span className="hidden w-28 shrink-0 text-right text-[var(--workspace-text-subtle)] lg:block">{formatTime(entry.modifiedAt)}</span>
              </div>
            ))}
          </>
        )}
      </div>
      {dragging && canDrop && (
        <div data-testid="sftp-drop-hint" className="pointer-events-none absolute inset-x-3 bottom-3 flex h-16 items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-[hsl(var(--primary))] bg-[var(--workspace-accent-subtle)] px-3 text-xs font-medium text-[var(--workspace-accent-text)]">
          <Upload className="h-4 w-4 shrink-0" />
          <span className="truncate">{dragCount > 0 ? fill(c.dropHint, { n: dragCount, dir: currentDir }) : fill(c.dropHintAny, { dir: currentDir })}</span>
        </div>
      )}
      </div>
      {windowControls && (
        <footer>
          <span className="truncate">{loading || placeholder ? '—' : t('sftpPane.itemCount', { n: filtered.length })}
            {selectedPaths.size > 0 && ' · ' + t('sftpPane.selected', { n: selectedPaths.size })}
          </span>
          <span className="truncate">{windowControls.footer}</span>
        </footer>
      )}
    </div>
  )
}

function DirectoryGlyph({ entry }: { entry: UnifiedEntry }) {
  if (entry.isDir) return <Folder className="shrink-0 fill-[#71bdff] text-[#4ba5fb]" />
  const Icon = /\.(html?|[cm]?[jt]sx?|json|py|sh|rs|go|vue|yaml|toml)$/i.test(entry.fileName) ? FileCode2 : FileText
  return <Icon className="shrink-0" />
}
