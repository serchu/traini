import type { HeartTrace } from '../domain/heartTrace'
import { heartLine } from './HeartLine'
import type { Ride } from '../domain/ride'

export function formatTime(elapsed: number) {
  const seconds = Math.floor(elapsed / 1000)
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
    .map(x => String(x).padStart(2,'0')).join(':')
}

export function History({ live, target, heart }: {heart: HeartTrace; live: Ride; target?: number}) {
  const end = performance.now()
  const hr = heartLine(heart,at=>600-(end-at)/100,100)
  const ceiling = Math.ceil(live.history.reduce((max,p) => Math.max(max,p.watts), Math.max(200,target ?? 0)) / 50) * 50
  const y = (w: number) => 100 - 98 * Math.max(0,w)/ceiling
  const points = live.history.map(p => [600 - (end-p.at)/100, y(p.watts)].join(',')).join(' ')
  return <section>
    <svg className="w-full my-3 h-28" viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Measured power and heart rate over the last minute">
      {[1,25,50,75,99].map(h => <path key={h} d={'M0 '+h+'h600'} stroke="#394350" strokeDasharray="4 5"/>)}
      {target !== undefined && <path d={'M0 '+y(target)+'h600'} stroke="#fbbf24" strokeDasharray="7 4"/>}
      <polyline points={points} fill="none" stroke="#60a5fa" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
      {hr.line}
    </svg>
    <p className="flex flex-wrap gap-2 justify-between text-xs"><span>Last 60 s · 0–{ceiling} W</span>
      {hr.label}
      <span className="text-blue-300">Power {target !== undefined && <span className="text-amber-300"> · Current target</span>}</span>
    </p>
  </section>
}
