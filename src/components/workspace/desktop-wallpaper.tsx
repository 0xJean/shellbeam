import { DesktopAurora } from './desktop-aurora'
import { memo, useId } from 'react'
export const DesktopWallpaper = memo(function DesktopWallpaper({ wall }: { wall: number }) {
  const id = useId(),
    paint = (k: string) => 'url(#' + id + k + ')'
  if (wall === 0) return <DesktopAurora />
  return (
    <div className="ds-wall" data-wall={wall} aria-hidden="true">
      <svg viewBox="0 0 1600 920" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" fill="none">
        <defs>
          {(
            [
              ['sky', '0 0 1 1', ['#06142c', 'var(--w2)', 'var(--w1)', '#292387']],
              ['mist', '0 0 1 .35', ['#160d5f', 'var(--w2)', 'var(--w3)', '#201951']],
              ['fold', '.1 0 .48 1', ['#122d78', 'var(--w1)', 'var(--w2)', 'var(--w3)', 'var(--w1)', '#211256']],
              ['under', '.5 0 .66 .9', ['#0c113b', '#151559', 'var(--w2)', 'var(--w1)']],
              ['roll', '.38 .22 .68 .94', ['#292091', 'var(--w1)', 'var(--w3)', 'var(--w2)', '#121550']],
              ['edge', '0 0 1 .15', ['#191656', 'var(--w2)', 'var(--w3)', '#c3eefc', 'var(--w1)']],
              ['base', '0 0 .6 1', ['var(--w2)', 'var(--w1)', '#1a1464', '#061433']],
            ] as const
          ).map(([key, xy, colors]) => {
            const [x1, y1, x2, y2] = xy.split(' ')
            return (
              <linearGradient key={key} id={id + key} x1={x1} y1={y1} x2={x2} y2={y2}>
                {colors.map((c, i) => (
                  <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />
                ))}
              </linearGradient>
            )
          })}
          <filter id={id + 'glow'} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="65" />
          </filter>
        </defs>
        <rect width="1600" height="920" fill={paint('sky')} />
        <path d="M-20 495C230 320 760 415 910 -30H1650V970H-20Z" fill={paint('mist')} />
        <path d="M-20 -10H806C566 40 371 131 309 289S104 521 -20 522Z" fill={paint('under')} />
        <ellipse cx="223" cy="196" rx="345" ry="192" opacity=".55" fill="#7b4de1" filter={paint('glow')} />
        <path
          d="M-30 657C181 592 314 364 430 246S773 7 1027 -18H1385C1028 89 1065 249 661 469S144 713 -30 692Z"
          fill={paint('fold')}
        />
        <path d="M-30 696C100 541 429 632 763 269S1260 -10 1672 -80V956H-30Z" fill={paint('under')} />
        <path d="M-20 749C224 607 519 727 933 299C1182 42 1420 235 1630 -68V1000H-25Z" fill={paint('roll')} />
        <ellipse
          cx="1145"
          cy="472"
          rx="492"
          ry="98"
          opacity=".82"
          transform="rotate(-28 1145 472)"
          fill="var(--w1)"
          filter={paint('glow')}
        />
        <path d="M0 806C304 636 553 892 1016 426C1337 103 1503 474 1650 40V980H0Z" fill={paint('base')} />
        <ellipse
          cx="930"
          cy="810"
          rx="430"
          ry="80"
          fill="var(--w2)"
          opacity=".8"
          filter={paint('glow')}
          transform="rotate(-23 930 810)"
        />
        <path d="M252 963C680 863 579 880 951 658C1352 418 1501 785 1636 132V992Z" fill={paint('edge')} />
        <path d="M314 964C700 868 753 729 1072 647S1505 876 1643 255V990Z" fill={paint('base')} />
        <ellipse cx="1121" cy="796" rx="225" ry="72" opacity=".6" fill="var(--w2)" filter={paint('glow')} />
        <path d="M697 927C1260 518 1198 1076 1619 480V962Z" fill={paint('fold')} />
      </svg>
    </div>
  )
})
