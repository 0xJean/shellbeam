import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'

const sources = import.meta.glob<string>('../assets/welcome/*.webp', { eager: true, query: '?url', import: 'default' })
const frames = Object.keys(sources).sort().map(key => sources[key])
const last = frames.length - 1

/** The vault is rendered in 3D offline. Only decode frames close to the playhead. */
export function WelcomeVault({ openLabel, closeLabel }: { openLabel: string; closeLabel: string }) {
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(true)
  const [touched, setTouched] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  const index = useRef(0)

  useEffect(() => {
    const target = image.current
    if (!target) return
    const goal = open ? last : 0
    const show = (i: number) => {
      index.current = i
      target.src = frames[i]
      const progress = Math.min(1, Math.max(0, (i - 19) / 38))
      target.parentElement?.style.setProperty('--travel', String(progress * progress * (3 - 2 * progress)))
    }
    if (reduced || index.current === goal) {
      show(goal)
      return
    }

    const direction = open ? 1 : -1
    const cache = new Map<number, HTMLImageElement>()
    const interval = 1000 / (open ? 30 : 38)
    let tick = 0
    let previous = 0
    const play = (time: number) => {
      const current = index.current
      for (let offset = 1; offset <= Math.min(5, Math.abs(goal - current)); offset++) {
        const i = current + offset * direction
        if (cache.has(i)) continue
        const next = new Image()
        next.src = frames[i]
        cache.set(i, next)
      }
      const next = cache.get(current + direction)
      if (time - previous >= interval && next?.complete) {
        if (!next.naturalWidth) {
          show(goal)
          return
        }
        cache.delete(current + direction)
        show(current + direction)
        previous = time - Math.min(interval / 2, time - previous - interval)
      }
      if (index.current !== goal) tick = requestAnimationFrame(play)
    }
    const timer = window.setTimeout(() => { tick = requestAnimationFrame(play) }, touched ? 0 : 280)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(tick)
    }
  }, [open, reduced, touched])

  return (
    <button className="welcome-vault" type="button" aria-label={open ? closeLabel : openLabel}
      onClick={() => { setTouched(true); setOpen(value => !value) }}>
      <img ref={image} src={frames[0]} width={800} height={800} alt="" draggable={false} />
    </button>
  )
}
