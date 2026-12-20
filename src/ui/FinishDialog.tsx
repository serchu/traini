import { useLayoutEffect, useRef } from 'react'
import type { Session } from '../session'
import { formatTime } from './History'

type Props = { session: Session; resume: () => void; confirm: (format:'fit'|'json') => void }

export function FinishDialog({ session, resume, confirm }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const { elapsed, average, peak, bpm, rpm, normalized, intensityFactor, tss, joules } = session.recordingSummary()
  return <dialog ref={ref} onCancel={resume} aria-labelledby="finish-title"
    className="max-h-[92vh] overflow-y-auto m-auto w-[min(94vw,30rem)] rounded-2xl bg-[#141920] text-white p-5 space-y-4 backdrop:bg-black/75">
    <div>
      <p className="text-amber-300">Ⅱ Paused · {formatTime(elapsed)}</p>
      <h2 id="finish-title" className="text-2xl! mt-1">Activity summary</h2>
    </div>
    <dl className="grid grid-cols-2 gap-2">
      {[
        ['Average power', average, 'W'], ['Normalized power', normalized, 'W'], ['Peak power', peak, 'W'],
        ['Average heart rate', bpm, 'bpm'], ['Average cadence', rpm, 'rpm'],
        ['Intensity factor (IF)', intensityFactor?.toFixed(2), ''], ['Training stress',tss?.toFixed(1),'TSS'],
        ['Work', Math.round(joules/1000), 'kJ'], ['Recording FTP', session.ride.ftp, 'W']
      ].map(([label, value, unit]) => <div key={label} className="rounded-xl bg-[#222a36] p-3">
        <dt className="text-slate-300">{label}</dt>
        <dd className="text-2xl font-semibold">{value ?? '—'} <small className="text-sm">{unit}</small></dd>
      </div>)}
    </dl>
    <p>The recording timer is paused. Finish to save locally and download.</p>
    <div className="grid gap-3">
      <button className="record" onClick={resume}>Resume recording</button>
      <button className="stop" onClick={()=>confirm('fit')}>Finish &amp; download FIT</button>
      <button onClick={()=>confirm('json')}>Finish &amp; download JSON</button>
    </div>
    {session.warning && <p role="alert" className="text-red-300">{session.warning}</p>}
    {(session.desired !== undefined || session.stopping) && <div className="border-t border-slate-600 pt-3">
      <p className="mb-2">{session.stopping ? 'Waiting for trainer confirmation' : session.workout?.active ? 'Workout and ERG are still running. Finishing only ends recording.' : 'ERG is still on. Finishing will leave it on.'}</p>
      <button className="erg-stop w-full" disabled={session.stopping} onClick={session.halt}>
        {session.stopping ? 'Stopping…' : 'Stop ERG'}
      </button>
    </div>}
  </dialog>
}
