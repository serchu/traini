import type { Ride } from '../domain/ride'
import { formatTime } from './History'

export function ActivityPanel({ride}: {ride:Ride}) {
  const {elapsed,average,bpm,normalized} = ride.stats(performance.now())
  const state = ride.paused ? 'Paused' : ride.active ? '● Recording' : elapsed ? 'Last activity' : 'Activity time'
  return <section aria-label="Activity totals" className="mt-3">
    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-2">
      {[
        [state,formatTime(elapsed),''],
        ['Mean power',average,'W'],
        ['Mean HR',bpm,'bpm'],
        ['Normalized power',normalized,'W'],
      ].map(([label,value,unit])=><div key={label}>
        <dt className={ride.active && label===state ? 'text-emerald-300' : 'text-slate-400'}>{label}</dt>
        <dd className="text-xl sm:text-2xl font-semibold">{value ?? '—'} <small className="text-sm">{unit}</small></dd>
      </div>)}
    </dl>
  </section>
}
