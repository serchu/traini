import { finishOptions, destinations, type Destination, type Download } from '../domain/destinations'
import { queuesFor, type UploadQueue } from '../uploadQueue'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Session } from '../session'
import { formatTime } from './History'

type Props = { session: Session; resume: () => void; queue: UploadQueue; confirm: (options:ReturnType<typeof finishOptions>) => void }

export function FinishDialog({ session, resume, confirm, queue }: Props) {
  const queues = queuesFor(queue)
  const [selected,setSelected] = useState<Destination[]>(()=>session.simulated ? [] : destinations.filter(name=>queues[name].connected))
  const [download,setDownload] = useState<Download>('none')
  const options = finishOptions(selected,download,session.simulated)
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
    {session.warning && <p role="alert" className="text-red-300">{session.warning}</p>}
    {(session.controlling || session.stopping) && <div className="border-t border-slate-600 pt-3">
      <p className="mb-2">{session.stopping ? 'Waiting for trainer confirmation' : session.workout?.active ? 'Workout and ERG are still running. Finishing only ends recording.' : session.manual ? 'Manual resistance stays on when you finish recording.' : 'ERG is still on. Finishing will leave it on.'}</p>
      <button className="erg-stop w-full" disabled={session.stopping} onClick={session.halt}>
        {session.stopping ? 'Stopping…' : session.manual ? 'Stop resistance' : 'Stop ERG'}
      </button>
    </div>}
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
    <fieldset className="space-y-2">
      <legend className="font-semibold">Upload this ride to</legend>
      {session.simulated ? <p>Simulation · Local save only</p> : <>
        <p>Connected upload services are preselected. Uncheck all to save locally only.</p>
        <div className="grid grid-cols-2 gap-2">
          {destinations.map(name=>{
            const checked = selected.includes(name)
            return <label key={name} className={'flex items-center gap-2 p-3 cursor-pointer rounded-xl border '+(checked?'bg-blue-950 border-blue-400':'border-slate-600')}>
              <input type="checkbox" className="size-4 accent-blue-400" checked={checked}
                onChange={()=>setSelected(list=>checked?list.filter(item=>item!==name):[...list,name])}/>
              <span>{name}<small className="block text-slate-300">{queues[name].connected?'Connected · Direct upload':'Queue for later'}</small></span>
            </label>
          })}
        </div>
        {options.services.length>0 && <p>Uploads wait until online with trainer control off. Connect any offline services in Settings to send their queued rides.</p>}
      </>}
        <label className="flex items-center justify-between">Download a copy
          <select value={download} onChange={e=>setDownload(e.target.value as Download)}>
            <option value="fit">FIT</option><option value="json">JSON</option><option value="none">None</option>
          </select>
        </label>
    </fieldset>
    <div className="grid gap-3">
      <button className="record" onClick={resume}>Resume recording</button>
      <button className="stop" onClick={()=>confirm(options)}>Finish &amp; save{options.services.length ? ' · Queue '+options.services.length : ''}</button>
    </div>
  </dialog>
}
