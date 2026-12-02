import { useState } from 'react'
import { CheckCircle2, XCircle, ChevronDown, ChevronRight } from 'lucide-react'
import type { HistoryEntry } from '@/lib/history'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

export function HistoryEntryRow({ entry, compact }: { entry: HistoryEntry; compact?: boolean }) {
  const { t } = useT()
  const [expanded, setExpanded] = useState(false)

  return (
    <div className={compact ? 'border-b border-border/30' : 'rounded-lg border border-border/50 bg-card/50'}>
      <button
        type="button"
        className={cn(
          'flex w-full items-center text-left transition-colors hover:bg-muted/30',
          compact ? 'gap-2 px-3 py-2 text-[11px]' : 'gap-3 px-4 py-2.5 text-sm',
        )}
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded
          ? <ChevronDown className={cn('shrink-0 text-muted-foreground', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />
          : <ChevronRight className={cn('shrink-0 text-muted-foreground', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />}
        {entry.status === 'success'
          ? <CheckCircle2 className={cn('shrink-0 text-emerald-500', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />
          : <XCircle className={cn('shrink-0 text-red-500', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />}
        <code className={cn('min-w-0 flex-1 truncate font-mono', compact ? 'text-[11px]' : 'text-xs')}>{entry.command}</code>
        {!compact && (
          <>
            <span className="shrink-0 text-[10px] text-muted-foreground">{entry.host}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">{new Date(entry.createdAt).toLocaleString()}</span>
          </>
        )}
      </button>
      {expanded && (
        <div className={cn('border-t border-border/20 text-xs', compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-3')}>
          <div className={cn('gap-2 text-muted-foreground', compact ? 'space-y-1' : 'grid grid-cols-2')}>
            <p>{t('history.host')} {entry.host}</p>
            <p>{t('history.exitCode')} {entry.result.exitCode}</p>
            <p>{t('history.duration')} {entry.result.durationMs}ms</p>
            {entry.errorType && <p>{t('history.error')} {entry.errorType}</p>}
          </div>
          {entry.result.stdout && (
            <div className="mt-1.5">
              <span className="text-muted-foreground">{t('history.output')}</span>
              <pre className={cn(
                'mt-1 overflow-auto rounded bg-muted/30 font-mono',
                compact ? 'max-h-20 p-1.5 text-[10px]' : 'max-h-32 p-2 text-[11px]',
              )}>{entry.result.stdout.slice(0, compact ? 500 : 2000)}</pre>
            </div>
          )}
          {entry.result.stderr && (
            <div className="mt-1.5">
              <span className="text-red-400">{t('history.stderr')}</span>
              <pre className={cn(
                'mt-1 overflow-auto rounded bg-red-500/5 font-mono text-red-300',
                compact ? 'max-h-20 p-1.5 text-[10px]' : 'max-h-32 p-2 text-[11px]',
              )}>{entry.result.stderr.slice(0, compact ? 500 : 2000)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
