import { useRef } from 'react'
import { useT } from '@/lib/i18n'

interface ResizeProps {
  onFocus: () => void
  onResize: (width?: number, height?: number) => void
}

export function WindowResizeHandle({ onFocus, onResize }: ResizeProps) {
  const { t } = useT()
  const drag = useRef<{ width: number; height: number; x: number; y: number } | null>(null)

  function resize(frame: HTMLElement, width: number, height: number) {
    const container = frame.offsetParent
    if (!container) return
    onResize(
      Math.min(container.clientWidth - frame.offsetLeft, Math.max(420, width)),
      Math.min(container.clientHeight - frame.offsetTop, Math.max(342, height))
    )
  }

  return (
    <button
      type="button"
      className="ds-grip"
      aria-label={t('workspace.desktop.resize')}
      title={t('workspace.desktop.resizeHint')}
      onPointerDown={(event) => {
        event.preventDefault()
        const frame = event.currentTarget.parentElement!
        drag.current = { width: frame.offsetWidth, height: frame.offsetHeight, x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture(event.pointerId)
        onFocus()
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (start)
          resize(
            event.currentTarget.parentElement!,
            start.width + event.clientX - start.x,
            start.height + event.clientY - start.y
          )
      }}
      onDoubleClick={() => onResize()}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onKeyDown={(event) => {
        if (!event.key.startsWith('Arrow')) return
        event.preventDefault()
        const frame = event.currentTarget.parentElement!
        const dx = event.key === 'ArrowRight' ? 28 : event.key === 'ArrowLeft' ? -28 : 0
        const dy = event.key === 'ArrowDown' ? 28 : event.key === 'ArrowUp' ? -28 : 0
        resize(frame, frame.offsetWidth + dx, frame.offsetHeight + dy)
      }}
    >
      <svg viewBox="0 0 15 15" width="14" height="14" aria-hidden="true">
        <path d="M3 12l9-9M8 12l4-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.3" />
      </svg>
    </button>
  )
}
