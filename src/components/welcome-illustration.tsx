// Two views of the same device on an isometric circuit board.
export function WelcomeIllustration({ hosts }: { hosts: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 600 448" fill="none" className="welcome-art">
      <defs>
        <pattern id="sb-grid" width="72" height="36" patternUnits="userSpaceOnUse" y="4">
          <path d="M0 18 36 0l36 18-36 18Z" stroke="#78aeff" strokeOpacity=".17" strokeWidth=".8" />
        </pattern>
        <radialGradient id="sb-fade">
          <stop stopColor="white" /><stop offset=".66" stopColor="white" stopOpacity=".68" /><stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="sb-grid-mask"><ellipse cx="300" cy="258" rx="410" ry="190" fill="url(#sb-fade)" /></mask>
        <linearGradient id="sb-top" x2=".9" y2=".6">
          <stop stopColor="#b5f6ff" /><stop offset=".34" stopColor="#468ffe" /><stop offset=".77" stopColor="#225be7" /><stop offset="1" stopColor="#62caff" />
        </linearGradient>
        <linearGradient id="sb-side" x2="1" y2=".1">
          <stop stopColor="#559cff" /><stop offset=".12" stopColor="#193ea9" /><stop offset=".57" stopColor="#0e307f" /><stop offset="1" stopColor="#205adf" />
        </linearGradient>
        <linearGradient id="sb-face" x2=".72" y2="1">
          <stop stopColor="#76dfff" /><stop offset=".22" stopColor="#367dff" /><stop offset=".57" stopColor="#1741cd" /><stop offset="1" stopColor="#0b237d" />
        </linearGradient>
        <linearGradient id="sb-rim" x2=".32" y2="1">
          <stop stopColor="white" /><stop offset=".35" stopColor="#86eeff" /><stop offset="1" stopColor="#5086ff" />
        </linearGradient>
        <linearGradient id="sb-metal" x2=".35" y2="1">
          <stop stopColor="#eaffff" /><stop offset=".34" stopColor="#9cd9ff" /><stop offset=".65" stopColor="#4574e3" /><stop offset="1" stopColor="#214cc8" />
        </linearGradient>
        <linearGradient id="sb-base">
          <stop stopColor="#12419e" /><stop offset=".45" stopColor="#0f286c" /><stop offset=".5" stopColor="#467dff" /><stop offset=".55" stopColor="#10276c" /><stop offset="1" stopColor="#195bc3" />
        </linearGradient>
        <filter id="sb-bloom" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <path id="sb-platform" d="M116 281q-14 7 0 14l170 85q14 7 28 0l170-85q14-7 0-14l-170-85q-14-7-28 0Z" />
        <g id="sb-traces" stroke="#4e9dff">
          <path d="M-12 149 110 210h54l72 36M-12 293l74-37h78l62 31M47 414l176-88M101 157l44 22h58" strokeOpacity=".65" />
          <path d="m-8 363 109-55h43l75-38M18 186l99 50h75M138 434l72-36v-23l53-27" strokeWidth="1.5" strokeDasharray="3 6" />
          {[[72, 191], [62, 256], [101, 308], [139, 368], [101, 157]].map(([x, y]) => (
            <g key={y} transform={`translate(${x} ${y})`}>
              <ellipse rx="7" ry="4" strokeOpacity=".75" />
              <circle r="5" fill="#29bbff" filter="url(#sb-bloom)" />
              <ellipse rx="3.2" ry="2" fill="#acfdff" stroke="none" />
            </g>
          ))}
        </g>
      </defs>

      <path fill="url(#sb-grid)" mask="url(#sb-grid-mask)" d="M0 0h600v448H0z" />
      <use href="#sb-traces" /><use href="#sb-traces" transform="translate(600 -27) scale(-1 1)" />
      <path d="M126 110h10m-5-5v10m282-57h8m-4-4v8m60 275h12m-6-6v12M204 47h6m-3-3v6" stroke="#7ddfff" strokeOpacity=".8" />
      <use href="#sb-platform" y="25" fill="#1844bd" fillOpacity=".4" stroke="#538aff" strokeOpacity=".65" />
      <use href="#sb-platform" y="14" stroke="#038dff" strokeWidth="10" filter="url(#sb-bloom)" />
      <use href="#sb-platform" y="13" fill="#1676ff" stroke="#56eeff" strokeWidth="2" />
      <path d="M109 288v10q0 4 7 7l170 85q14 7 28 0l170-85q7-3 7-7v-10" fill="url(#sb-base)" />
      <use href="#sb-platform" fill="#102d79" stroke="url(#sb-rim)" strokeWidth="1.5" />
      <use href="#sb-platform" fill="url(#sb-top)" opacity=".35" />
      <use href="#sb-platform" transform="translate(30 29) scale(.9)" stroke="#79caff" />
      <ellipse cx="300" cy="286" rx="126" ry="44" fill="#040e51" opacity=".8" filter="url(#sb-bloom)" />
      {hosts ? <Servers /> : <Safe />}
    </svg>
  )
}

function Safe() {
  return (
    <g strokeLinejoin="round">
      <path d="M169 127q0-10 10-15l87-44q9-4 19 0l139 48q12 4 12 17v137q0 11-10 17l-90 45-22-128Z" fill="url(#sb-side)" stroke="#639fff" strokeWidth="1.5" />
      <path d="m179 112 87-44q9-4 19 0l139 48q10 4 1 9l-83 42q-10 5-20 1l-143-49q-7-3 0-7Z" fill="url(#sb-top)" stroke="url(#sb-rim)" strokeWidth="1.5" />
      <path d="m343 185 79-40v123q0 6-5 9l-74 37Z" fill="#071f77" opacity=".32" stroke="#497cff" />
      <path d="m410 132q11-3 11 10v126q0 7-6 10l-79 40" stroke="#548aff" />
      <path d="m365 275 34-17m-34 8 34-17m-34 8 34-17" stroke="#091955" strokeWidth="4" strokeLinecap="round" />
      <path d="m355 198 18-9" stroke="#38eeff" strokeWidth="6" filter="url(#sb-bloom)" />
      <path d="m355 198 18-9" stroke="#8fffff" strokeWidth="3" strokeLinecap="round" />
      <g transform="matrix(1 .345 0 1 166 111)">
        <rect width="174" height="168" rx="16" fill="url(#sb-face)" stroke="url(#sb-rim)" strokeWidth="2" />
        <rect x="10" y="10" width="154" height="148" rx="11" fill="#0a287e" stroke="#76bbff" strokeWidth="1.5" />
        <rect x="13" y="14" width="146" height="141" rx="9" fill="url(#sb-face)" stroke="url(#sb-rim)" />
        {[31, 110].map(y => <rect key={y} x="155" y={y} width="12" height="27" rx="4" fill="url(#sb-metal)" stroke="#8ce5ff" />)}
        <g transform="translate(84 84)">
          <circle r="55" fill="#0d2985" stroke="#448fff" strokeWidth="2" />
          <circle cx="-3" r="52" fill="url(#sb-metal)" />
          <circle cx="-5" r="50" fill="#102968" stroke="url(#sb-rim)" strokeWidth="2" />
          <circle cx="-5" r="44" stroke="#97dfff" strokeWidth="5" strokeDasharray="1.5 4.26" />
          <circle cx="-5" r="37" fill="url(#sb-face)" stroke="#7ddfff" />
          <circle cx="-7" r="31" fill="#102e8b" stroke="#08246a" strokeWidth="4" />
          <g transform="translate(-10 0)">
            {[0, 60, 120, 180, 240, 300].map(angle => (
              <rect key={angle} transform={`rotate(${angle})`} x="-4" y="-36" width="8" height="32" rx="3.5" fill="url(#sb-metal)" stroke="#b9faff" />
            ))}
            <circle r="17" fill="url(#sb-metal)" stroke="#b9faff" />
            <circle r="11" fill="url(#sb-face)" stroke="#203b96" />
            <path d="M-3-4 2 0l-5 4m6 0h3" stroke="white" strokeWidth="2" strokeLinecap="round" />
          </g>
        </g>
        <path d="M26 28h1m0 113h1m115-113h1m0 113h1" stroke="#aedaff" strokeLinecap="round" strokeWidth="4" />
      </g>
    </g>
  )
}

function Servers() {
  return (
    <g strokeLinejoin="round">
      {[0, 1, 2].map(index => (
        <g key={index} transform={`translate(0 ${-55 * index})`}>
          <path d="M156 231v42q0 6 8 10l124 62q12 6 24 0l124-62q8-4 8-10v-42" fill="url(#sb-side)" stroke="#589aff" />
          <path d="M156 231v42q0 6 8 10l124 62q6 3 12 3v-53Z" fill="url(#sb-face)" />
          <path d="M164 222q-16 8 0 16l124 62q12 6 24 0l124-62q16-8 0-16l-124-62q-12-6-24 0Z" fill="url(#sb-top)" stroke="url(#sb-rim)" strokeWidth="2" />
          <path d="m322 316 96-48" stroke="#071f6d" strokeWidth="11" strokeLinecap="round" />
          <path d="m322 316 37-18" stroke="#4efffe" strokeWidth="4" strokeLinecap="round" />
          <g transform="matrix(1 .5 0 1 173 266)" strokeLinecap="round">
            <path d="M0 0h14" stroke="#43ffd7" strokeWidth="8" filter="url(#sb-bloom)" />
            <path d="M0 0h14" stroke="#abffef" strokeWidth="5" />
            <path d="M44 0h59" stroke="#102778" strokeDasharray="1 6" strokeWidth="3" />
            <path d="M44-6h59m-59 12h59" stroke="#102778" strokeDasharray="1 6" strokeWidth="3" />
          </g>
        </g>
      ))}
      <path d="m264 114 37 1-2 18m14 4 23-11" stroke="#ecffff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
}
