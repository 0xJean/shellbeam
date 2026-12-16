import { useId } from 'react'
import {
  ArrowRightLeft,
  Check,
  Activity,
  Server,
  Boxes,
  FolderOpen,
  Network,
  KeyRound,
  Code2,
  ShieldCheck,
  History,
  RefreshCw,
  Smartphone,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react'

const marks = {
  dashboard: Activity,
  hosts: Server,
  inventory: Boxes,
  files: FolderOpen,
  ports: Network,
  keys: KeyRound,
  snippets: Code2,
  trusted: ShieldCheck,
  activity: History,
  sync: RefreshCw,
  companion: Smartphone,
  guide: BookOpen,
  settings: SlidersHorizontal,
}
type Page = keyof typeof marks

export function PageArtwork({ page }: { page: Page }) {
  const id = useId()
  const I = marks[page]

  return (
    <svg className="module-art" viewBox="0 0 124 104" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'face'} x1=".18" y1=".02" x2=".72" y2="1">
          <stop stopColor="var(--shine)" />
          <stop offset=".46" stopColor="var(--lit)" />
          <stop offset="1" stopColor="var(--core)" />
        </linearGradient>
        <linearGradient id={id + 'edge'}>
          <stop stopColor="var(--lit)" />
          <stop offset=".55" stopColor="var(--core)" />
          <stop offset="1" stopColor="var(--shade)" />
        </linearGradient>
        <linearGradient id={id + 'dark-edge'} x1=".1" y1=".8" x2=".93" y2=".3">
          <stop stopColor="var(--shade)" />
          <stop offset="1" stopColor="var(--core)" />
        </linearGradient>
      </defs>
      <g stroke="var(--lit)" opacity=".54" strokeWidth="1.1">
        <path d="M0 56l19 9h13l45 22h14l17 9M12 89l18-9h16l42-20h10l25-12M6 44l30 15m51 15 24 12M82 39l16-8h11l9-5" />
        <circle cx="12" cy="89" r="2" fill="var(--lit)" />
        <circle cx="109" cy="86" r="1.8" fill="var(--lit)" />
        <circle cx="118" cy="26" r="2" fill="var(--lit)" />
      </g>
      <path d="M11 69 62 44 113 69 62 95Z" fill="var(--core)" opacity=".14" />
      <path d="M22 68v6l40 20V88Z" fill={'url(#' + id + 'edge)'} />
      <path d="M102 68v6L62 94v-6Z" fill={'url(#' + id + 'dark-edge)'} />
      <path d="M22 68l40-20 40 20-40 20Z" fill={'url(#' + id + 'face)'} stroke="var(--shine)" />
      <path d="M33 68 62 53l30 15-30 15Z" stroke="white" strokeWidth=".6" opacity=".68" />
      {page === 'dashboard' ? (
        <g>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={'translate(' + (33 + i * 15) + ' ' + (58 + i * 7.6) + ')'}>
              <path d={'M0 0l13 6.5v-' + (24 + i * 15) + 'L0 -' + (24 + i * 15) + 'Z'} fill={'url(#' + id + 'face)'} />
              <path d={'M13 6.5l14-7v-' + (24 + i * 15) + 'l-14 7Z'} fill={'url(#' + id + 'dark-edge)'} />
              <path d={'M0 -' + (24 + i * 15) + 'l14-7 13 6.5-14 7Z'} stroke="var(--shine)" fill="var(--lit)" />
            </g>
          ))}
          <path
            d="M20 45l22-16 12 6 24-23m-9-1 10 0 -1 10"
            stroke="var(--lit)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : ['inventory', 'files', 'keys', 'snippets', 'trusted', 'activity', 'companion'].includes(page) ? (
        <Shape page={page} id={id} />
      ) : (
        <g>
          <g transform="matrix(1 .39 0 1 51 6)" opacity=".55">
            <rect x="0" y="0" width="49" height="48" rx="7" stroke="var(--lit)" fill="var(--lit)" fillOpacity=".15" />
          </g>
          <path
            d="M35 22q0-4 4-6l10-5q3-2 8 0l39 15q6 2 6 10v35q0 4-6 7l-13 6-44-17Z"
            fill={'url(#' + id + 'dark-edge)'}
          />
          <path d="M35 22q0-4 4-6l10-5q3-2 8 0l39 15q3 1 4 4l-16 9Z" fill="var(--shine)" />
          <g transform="matrix(1 .39 0 1 32 14)">
            <rect
              x=".5"
              y="0"
              width="53"
              height="50"
              rx="7"
              stroke="var(--shine)"
              strokeWidth="1.5"
              fill={'url(#' + id + 'face)'}
            />
            <rect x="4" y="4" width="46" height="42" rx="4" stroke="white" opacity=".25" />
            <I x={11} y={10} size={31} color="white" strokeWidth={2.1} />
          </g>
          <path d="M91 69l6-3m-6-2 6-3" stroke="var(--shine)" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )}
    </svg>
  )
}

function Shape({ page, id }: { page: Page; id: string }) {
  if (page === 'inventory')
    return (
      <g>
        {[0, 1, 2].map((i) => (
          <g key={i} transform={'translate(0 ' + -i * 17 + ')'}>
            <path d="M30 55 59 42 96 57 66 71Z" stroke="var(--shine)" fill={'url(#' + id + 'face)'} />
            <path d="M96 57v13L66 84V71Z" fill={'url(#' + id + 'dark-edge)'} stroke="var(--lit)" strokeWidth=".8" />
            <path d="M30 55 66 71V84L30 68Z" fill={'url(#' + id + 'face)'} stroke="var(--shine)" strokeWidth=".8" />
            <path d="M36 64l10 4.4m26 8 15-7" stroke="var(--shine)" strokeLinecap="round" strokeWidth="2" />
            <ellipse cx="58" cy="74" rx="2.1" ry="2.6" fill="white" />
          </g>
        ))}
        <path d="M46 21 59 15 79 23 66 29Z" stroke="white" opacity=".6" strokeWidth="1.4" />
      </g>
    )
  if (page === 'files')
    return (
      <g>
        <path d="M39 22L44 17l16 6 4 10 29 12q5 2 5 7l-4 19-18 10L39 63Z" fill={'url(#' + id + 'dark-edge)'} />
        <g transform="matrix(1 .39 0 1 42 10)">
          <rect width="41" height="46" x="5" y="0" rx="3" fill="var(--lit)" stroke="var(--shine)" />
          <rect width="41" height="46" rx="3" x="0" y="5" fill="var(--shine)" stroke="white" />
          <rect x="-6" y="10" width="41" height="46" rx="3" fill="white" stroke="var(--lit)" />
          <path d="M0 17h15m-15 6h27m-27 5h22" stroke="var(--lit)" strokeWidth="2" />
        </g>
        <path
          d="M32 64 23 28q-1-4 4-3l16 6 6 10 22 9 10 33Z"
          fill={'url(#' + id + 'edge)'}
          stroke="var(--shine)"
          strokeWidth="1.6"
        />
        <path d="M71 50 88 42l9 30-16 11Z" fill={'url(#' + id + 'dark-edge)'} />
        <ArrowRightLeft size={24} transform="matrix(1 .39 .21 1 39 38)" stroke="white" strokeWidth={2.3} />
      </g>
    )
  if (page === 'keys' || page === 'trusted') {
    const Symbol = page === 'trusted' ? ShieldCheck : KeyRound
    return (
      <g>
        <path d="M43 40V26c0-25 34-20 34 9v14" stroke={'url(#' + id + 'edge)'} strokeWidth="11" strokeLinecap="round" />
        <path d="M41 38V26c0-24 34-19 34 10v9" stroke="var(--shine)" strokeWidth="4" />
        <path d="M34 31l15-7 42 17v32l-16 8Z" fill={'url(#' + id + 'dark-edge)'} />
        <path d="M34 31l15-7 42 17-15 8Z" fill="var(--lit)" />
        <g transform="matrix(1 .39 0 1 32 29)">
          <rect width="45" height="36" rx="5" fill={'url(#' + id + 'face)'} stroke="var(--shine)" strokeWidth="1.5" />
          <Symbol x="10" y="6" size="25" color="white" />
        </g>
      </g>
    )
  }
  if (page === 'companion' || page === 'snippets' || page === 'activity')
    return (
      <g>
        {[2, 1, 0].map((i) => (
          <g
            key={i}
            transform={
              'matrix(1 .39 0 1 ' +
              (page === 'companion' ? 45 + 7 * i : 26 + 10 * i) +
              ' ' +
              (page === 'companion' ? 5 - i * 1 : 15 - i * 4) +
              ')'
            }
          >
            <rect
              width={page === 'companion' ? 34 : 54}
              height={page === 'companion' ? 62 : 46}
              rx="5"
              fill={i ? 'url(#' + id + 'dark-edge)' : 'url(#' + id + 'face)'}
              stroke={i ? 'var(--lit)' : 'var(--shine)'}
              strokeWidth="1.5"
            />
            {!i &&
              (page === 'companion' ? (
                <>
                  <rect x="3" y="4" width="28" height="54" rx="3" stroke="var(--shine)" />
                  <path d="M13 8h8m-8 46h8" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
                  <Check x="8" y="22" size="18" stroke="white" strokeWidth={2.7} />
                </>
              ) : (
                <>
                  <path d="M0 10h54" stroke="white" strokeOpacity=".45" />
                  <path d="M6 5h.1m5 0h.1m5 0h.1" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
                  {page === 'activity' ? (
                    <path
                      d="M8 19h16m6 0h13M8 26h30M8 33h13m6 0h19"
                      stroke="white"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  ) : (
                    <Code2 x="13" y="14" size="28" stroke="white" strokeWidth="2.3" />
                  )}
                </>
              ))}
          </g>
        ))}
      </g>
    )
}
