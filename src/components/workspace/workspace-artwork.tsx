import { memo, useId, type CSSProperties } from 'react'
import {
  type LucideIcon,
  LayoutGrid,
  SquareTerminal,
  Globe,
  ChartNoAxesCombined,
  Activity,
  Boxes,
  Workflow,
  ScrollText,
  ArrowLeftRight,
  Folder,
  HardDrive,
  Box,
  CalendarClock,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import type { WorkspaceAppId } from '@/lib/workspace'
import docker from '@/assets/file-icons/docker.svg'

const art: Record<WorkspaceAppId, [LucideIcon, string]> = {
  overview: [LayoutGrid, '#669bfa'],
  terminal: [SquareTerminal, '#5f7495'],
  browser: [Globe, '#1caff4'],
  charts: [ChartNoAxesCombined, '#02b799'],
  processes: [Activity, '#34ba76'],
  services: [Boxes, '#8573fa'],
  network: [Workflow, '#1bb5cf'],
  logs: [ScrollText, '#e29346'],
  fileTransfer: [ArrowLeftRight, '#24abd3'],
  fileSystem: [Folder, '#528fff'],
  assetInventory: [HardDrive, '#697eec'],
  docker: [Box, '#2499f4'],
  scheduledTasks: [CalendarClock, '#df7c51'],
  sitesSsl: [ShieldCheck, '#28b288'],
  toolManager: [Wrench, '#a365df'],
}

export const DesktopBadge = memo(function DesktopBadge({ app }: { app: WorkspaceAppId }) {
  const [Icon, color] = art[app]
  return (
    <span className="ds-badge" data-art={app} aria-hidden="true" style={{ '--icon': color } as CSSProperties}>
      {app === 'docker' ? (
        <img className="os-whale" alt="" src={docker} />
      ) : app in glyphs ? (
        <Glyph app={app} />
      ) : (
        <Icon size={16} strokeWidth={2.05} />
      )}
    </span>
  )
})

const glyphs: Partial<Record<WorkspaceAppId, (id: string) => React.ReactNode>> = {
  terminal: () => (
    <g strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 14l10 9-10 9" stroke="white" />
      <path d="M25 32h10" stroke="#68f8b3" />
    </g>
  ),
  fileSystem: (id) => (
    <g>
      <path d="M5 14q0-3 3-3h11l4 4h17q3 0 3 3v17H5Z" fill="#aeeaff" />
      <rect x="8" y="17" width="32" height="17" rx="1.5" fill="white" />
      <rect x="4.5" y="19" width="39" height="19" rx="3.5" fill={'url(#' + id + ')'} stroke="#fff9" strokeWidth="1" />
    </g>
  ),
  browser: () => (
    <g>
      <circle cx="24" cy="24" r="19" fill="#148dde" stroke="#fff" strokeWidth="2.3" />
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={i % 3 ? 'M24 7v1' : 'M24 7v2'}
          stroke="white"
          opacity=".84"
          transform={'rotate(' + i * 15 + ' 24 24)'}
        />
      ))}
      <path d="M35 12 28 27 21 20Z" fill="#ff514d" />
      <path d="M13 36 21 20 28 27Z" fill="#fff" />
      <path d="M13 36 35 12 28 27Z" fill="#11254b" opacity=".2" />
    </g>
  ),
  charts: () => (
    <g fill="white">
      <rect x="9" y="28" width="8" height="9" rx="2" opacity=".84" />
      <rect x="20" y="21" width="8" height="16" rx="2" opacity=".94" />
      <rect x="31" y="12" width="8" height="25" rx="2" />
      <path d="M10 21l9-9h7" stroke="white" strokeWidth="2" strokeLinecap="round" />
    </g>
  ),
  processes: () => (
    <g strokeLinecap="round">
      <rect x="5" y="7" width="38" height="34" rx="6" fill="#172835" stroke="#d2fbeb" strokeWidth="1.8" />
      <path d="M8 17h32M8 24h32M8 31h32M16 10v28M24 10v28M32 10v28" stroke="#347057" strokeWidth=".75" />
      <path d="M8 25h8l4-11 6 19 4-11 2 3h8" fill="none" stroke="#6dff9e" strokeWidth="2.7" strokeLinejoin="round" />
    </g>
  ),
  services: () => (
    <g>
      {[
        [12, 25],
        [32, 25],
        [22, 12],
      ].map(([x, y], i) => (
        <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
          <path d="M-7 0 2-4.8 11 0 2 5Z" fill="#fff" />
          <path d="M-7 0 2 5V15L-7 10Z" fill="#dbdaff" />
          <path d="M11 0 2 5V15L11 10Z" fill="#aba2ff" />
        </g>
      ))}
    </g>
  ),
  scheduledTasks: () => (
    <g>
      <rect x="7" y="8" width="34" height="33" rx="6" fill="#fff" />
      <path d="M7 15v-2q0-5 6-5h22q6 0 6 5v3H7Z" fill="#f15157" />
      <circle cx="24" cy="28" r="9" stroke="#525782" strokeWidth="2.3" />
      <path d="M24 22v6l4 2" stroke="#525782" strokeLinecap="round" strokeWidth="2.4" />
    </g>
  ),
  logs: () => (
    <g>
      <rect x="10" y="6" width="28" height="36" rx="4" fill="#fff" />
      <path d="M10 15h28" stroke="#fbd98d" strokeWidth="4" />
      <path d="M15 22h17m-17 5h17m-17 5h11" stroke="#8a7563" strokeWidth="1.7" strokeLinecap="round" />
    </g>
  ),
  assetInventory: () => (
    <g>
      {[8, 20, 32].map((y, i) => (
        <g key={i} transform={'translate(6 ' + y + ')'}>
          <rect width="36" height="10" rx="3" fill={i ? '#deedff' : '#ffffff'} />
          <circle cx="6" cy="5" r="2" fill="#26b779" />
          <path d="M21 5h10" stroke="#8498c6" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
    </g>
  ),
}

function Glyph({ app }: { app: WorkspaceAppId }) {
  const id = useId()
  return (
    <svg className="os-glyph" viewBox="0 0 48 48" fill="none">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#d0f4ff" />
          <stop offset="1" stopColor="#69c5ff" />
        </linearGradient>
      </defs>
      {glyphs[app]?.(id)}
    </svg>
  )
}

export function WorkspaceArtwork({ kind }: { kind: 'services' | 'processes' }) {
  const fid = useId(),
    id = (k: number) => fid + k,
    url = (k: number) => 'url(#' + id(k) + ')'
  return (
    <svg width="106" height="80" viewBox="0 0 126 98" className="ds-hero" aria-hidden="true" fill="none">
      <defs>
        {(
          [
            [0, 'var(--shine)', 'var(--ac)'],
            [1, 'var(--lit)', 'var(--core)'],
            [2, 'var(--core)', 'var(--shade)'],
            [3, '#fcfdff', 'var(--lit)'],
          ] as const
        ).map(([k, a, b]) => (
          <linearGradient id={id(k)} key={k} x1="0" y1="0" x2="0.75" y2="1">
            <stop stopColor={a} />
            <stop offset="1" stopColor={b} />
          </linearGradient>
        ))}
      </defs>
      <g stroke="var(--ac)" strokeWidth="1" opacity=".72" strokeLinejoin="round">
        <path d="M1 48l25 12h31L113 87M0 78l41-21h48l35-18M16 91l22-12 19 0 44-22h19M8 28l32 16M79 32l26-14h11" />
        {[
          [1, 48],
          [8, 28],
          [16, 91],
          [117, 18],
          [123, 39],
          [113, 87],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="2" fill="var(--ac)" />
        ))}
      </g>
      <path d="M10 66 64 40 117 66 64 93Z" fill="var(--ac)" opacity=".23" />
      <path d="M19 63v7l45 22v-7Z" fill={url(1)} />
      <path d="M109 63v7L64 92v-7Z" fill={url(2)} />
      <path d="M19 63 64 41 109 63 64 85Z" fill={url(0)} stroke="var(--lit)" />
      <path d="M26 63 64 45 102 63 64 81Z" stroke="white" opacity=".55" />
      {kind === 'services' ? (
        <g>
          {[
            [41, 43],
            [84, 43],
            [63, 54],
            [63, 26],
          ].map(([x, y], i) => (
            <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
              <path d="M-19 0v17L0 27V10Z" fill={url(1)} stroke="var(--lit)" strokeWidth=".85" />
              <path d="M19 0v17L0 27V10Z" fill={url(2)} stroke="var(--ac)" strokeWidth=".8" />
              <path d="M-19 0 0-10 19 0 0 10Z" fill={url(i === 3 ? 3 : 0)} stroke="var(--shine)" />
              <path d="M-14 12l4 2" stroke="white" strokeWidth="2" strokeLinecap="round" />
              <path d="M6 17l8-4m-8 1 8-4" stroke="var(--lit)" strokeWidth="1.1" />
            </g>
          ))}
          <path d="M38 19v-7m-4 3h8m48 15V20m-5 5h10" stroke="var(--lit)" strokeWidth="1.5" />
        </g>
      ) : (
        <g>
          <path d="M37 16l10-5 49 20v33l-12 5" fill={url(1)} />
          <g transform="matrix(1 .39 0 1 33 13)">
            <rect rx="5" width="55" height="38" fill={url(2)} stroke="var(--shine)" />
            <path d="M5 21h10L21 6l10 24 6-14 4 5h8" stroke="var(--shine)" strokeWidth="2.5" strokeLinejoin="round" />
          </g>
        </g>
      )}
    </svg>
  )
}
