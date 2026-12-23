import { useId } from 'react'

// Fixed silhouettes: the landscape never moves as new monitoring samples arrive.
function ridge(heights: number[], spacing: number, treeHeight: number) {
  let path = 'M0 920'
  for (let x = 0; x <= 1600; x += spacing) {
    const u = x / 1600 * (heights.length - 1)
    const i = Math.min(Math.floor(u), heights.length - 2)
    const y = heights[i] + (heights[i + 1] - heights[i]) * (u - i)
      + 12 * Math.sin(x * .056) + 6 * Math.sin(x * .143) + 3 * Math.sin(x * .46)
    const peak = treeHeight * (.56 + .24 * Math.sin(x * 38) + .2 * Math.cos(x * 17))
    const top = Math.round(y - peak)
    if (treeHeight > 40) {
      // A few irregular tiers give the closest trees distinct silhouettes.
      const w = Math.round(peak * .14)
      const mid = x + spacing / 2
      path += ` L${x} ${Math.round(y)}`
      for (const [level, span] of [[.66, .84], [.36, .55]]) {
        const branch = Math.round(top + peak * level)
        path += ` L${mid - Math.round(w * span)} ${branch} l2 -1`
      }
      path += ` L${mid} ${top}`
      for (const [level, span] of [[.42, .5], [.72, .86]]) {
        const branch = Math.round(top + peak * level)
        path += ` L${mid + Math.round(w * span)} ${branch} l-2 -1`
      }
    } else {
      path += ` L${x} ${Math.round(y)} L${x + spacing / 2} ${top}`
    }
  }
  return path + ' L1600 920 Z'
}
const ridges = [
  ridge([560, 394, 520, 481, 622, 540, 644, 470, 516, 400, 562, 542, 363], 4, 11),
  ridge([602, 513, 600, 531, 650, 593, 668, 617, 525, 604, 502, 570, 434], 4, 19),
  ridge([639, 531, 626, 584, 683, 704, 667, 718, 636, 610, 680, 562, 471], 8, 37),
  ridge([642, 676, 628, 705, 767, 829, 788, 846, 744, 776, 670, 696, 546], 12, 76),
]

export function DesktopAurora() {
  const id = useId()
  return (
    <div className="ds-wall os-aurora" data-wall={0} aria-hidden="true">
      <svg viewBox="0 0 1600 920" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id={id + 'glow'} x1="0" x2="1" y1=".55" y2=".3">
            <stop stopColor="#b5fffc" stopOpacity=".32" />
            <stop offset=".46" stopColor="#c0b6ff" stopOpacity="0" />
            <stop offset=".92" stopColor="#b5fdff" stopOpacity=".85" />
            <stop offset="1" stopColor="#91a4ff" stopOpacity=".5" />
          </linearGradient>
          <linearGradient id={id + 'ridge'}>
            <stop stopColor="#896dd0"/><stop offset=".48" stopColor="#4e61bb"/><stop offset="1" stopColor="#383b96"/>
          </linearGradient>
        </defs>
        {Array.from({ length: 139 }, (_, i) => (
          <circle key={i} cx={(i * 541 + i * i * 89) % 1600} cy={(i * 31 + i * i * 13) % 509}
            r={.35 + i % 7 * .2} fill="white" opacity={.14 + i % 9 * .065} />
        ))}
        <g stroke={'url(#' + id + 'glow)'}>
          {Array.from({ length: 55 }, (_, i) => (
            <path key={i} d={`M-10 ${310 + i * 2} C475 ${580 - i} 1120 ${510 + i} 1660 ${-160 + i * 4}`}
              strokeWidth="2.8" opacity={.025 + .24 * Math.sin(Math.PI * i / 55)} />
          ))}
        </g>
        <path d={ridges[0]} fill={'url(#' + id + 'ridge)'} />
        <path d={ridges[1]} fill="#323c96" />
        <path d={ridges[2]} fill="#19286b" />
        <path d={ridges[3]} fill="#0e153f" />
      </svg>
    </div>
  )
}
