import type { HeartTrace } from '../domain/heartTrace'

export function heartLine(trace: HeartTrace, x: (at:number)=>number, height:number) {
  const max = trace.points.reduce((peak,p)=>Math.max(peak,Math.ceil(p.bpm/20)*20),200)
  const d = trace.points.map(p=>(p.gap?'M':'L')+x(p.at)+' '+(height-2-(height-4)*p.bpm/max)).join(' ')
  return {
    line: d && <g fill="none" strokeLinejoin="round">
      <path d={d} stroke="#101318" strokeOpacity=".65" strokeWidth="4" vectorEffect="non-scaling-stroke"/>
      <path d={d} stroke="#fb7185" strokeWidth="2.25" vectorEffect="non-scaling-stroke"/>
    </g>,
    label: d && <span className="text-rose-400">♥ HR · 0–{max} bpm</span>
  }
}
