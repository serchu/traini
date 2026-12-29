import type { IntervalsKey } from './transport/localIntervals'
import type { finishOptions } from './domain/destinations'
import { ConnectedServices } from './ui/ConnectedServices'
import { UploadQueue, queuesFor } from './uploadQueue'
import { RideScreen } from './transport/screen'
import { checkpoint, forget, recover, unfinished } from './recovery'
import { loadCalendar } from './transport/intervals'
import type { Plan } from './domain/workout'
import { ActivityHistory, Exports } from './ui/ActivityHistory'
import { saveActivity, downloadActivity } from './activities'
import type { Activity } from './session'
import { HeartTrace } from './domain/heartTrace'
import { Workout, library } from './domain/workout'
import { WorkoutPanel, clock } from './ui/WorkoutPanel'
import { Ride, presets } from './domain/ride'
import { FinishDialog } from './ui/FinishDialog'
import { ActivityPanel } from './ui/ActivityPanel'
import { History } from './ui/History'
import { useEffect, useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Session } from './session'
import type { Role } from './devices/devices'
import { browserIssue } from './transport/link'
import './style.css'

const s = new Session()
const uploads = new UploadQueue()
const queues = queuesFor(uploads)
const allQueues = Object.values(queues)
s.simulated = false
const screenLock = new RideScreen(s.log)
let recoveryFailed = false
function backup() {
  if (!s.ride.active) return
  try {
    checkpoint(s)
    recoveryFailed = false
  } catch {
    if (!recoveryFailed) s.log('Recording backup unavailable')
    recoveryFailed = true
  }
}
setInterval(()=>{if (!s.ride.paused) backup()},5000)
setInterval(() => { s.tick(); s.updateWorkout() }, 250)
let audio: AudioContext | undefined
function startWorkout() {
  s.startWorkout()
  try {
    audio ??= new AudioContext()
    void audio.resume().catch(() => s.log('Countdown unavailable'))
  } catch { s.log('Countdown unavailable') }
}
s.cue = () => {
  if (audio?.state !== 'running') return
  const tone = audio.createOscillator(), gain = audio.createGain()
  tone.frequency.value = 880
  gain.gain.value = 0.06
  tone.connect(gain).connect(audio.destination)
  tone.start()
  tone.stop(audio.currentTime+0.12)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { s.halt(); backup() }
})
window.addEventListener('pagehide', () => { s.halt(); backup() })

const devices = [
  ['powermeter','Power source','Choose your external powermeter'],
  ['trainer','Resistance','Choose your smart trainer'],
  ['heart','Heart rate','Optional · Choose a heart rate monitor']
] as const

const icons = {
  powermeter: <path className="text-blue-400" fill="currentColor" d="M14 2 4 14h7l-1 8 10-12h-7z"/>,
  heart: <path className="text-rose-400" fill="currentColor" d="M12 21 3.8 13C-2 6.8 6.4.2 12 6.3 17.6.2 26 6.8 20.2 13Z"/>,
  trainer: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,
  cadence: <><path d="M20 9a8.5 8.5 0 0 0-14-3L3 9m0-5v5h5M4 15a8.5 8.5 0 0 0 14 3l3-3m0 5v-5h-5"/></>
}

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" className="inline-block align-[-0.2em] mr-1.5" width="1.2em" height="1.2em"
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

function Device({ role, title, detail }: { role: Role; title: string; detail: string }) {
  const slot = s.slots[role]
  return <section>
    <div className="flex items-center justify-between">
      <h2><Icon name={role}/>{title}</h2><span className={slot?.ready ? 'text-emerald-400' : 'text-slate-400'}>
        {slot?.ready ? '● Online' : slot?.retry ? 'Reconnecting '+slot.retry+'/5' : slot ? 'Pairing…' : 'Offline'}</span>
    </div>
    <p className="truncate">{slot?.link?.name || detail}</p>
    {slot?.ready && <div className="mt-2 text-base font-semibold">
      {role === 'powermeter' ? (s.fresh() ? s.watts + ' W' : 'Pedal to wake the meter') :
       role === 'trainer' ? (s.levels ? 'Manual resistance available' : s.range ? 'ERG only' : 'Resistance unsupported') :
       s.bpm === undefined ? 'Waiting for pulse' : s.bpm + ' bpm'}
    </div>}
    <button aria-label={(slot?.retry ? 'Cancel reconnect ' : slot ? 'Disconnect ' : 'Pair ') + title} className="mt-3 w-full" disabled={!!slot && !slot.retry && (!slot.ready ||
      (role === 'trainer' && (s.control || s.busy)))}
      onClick={() => slot ? s.drop(role) : void s.connect(role)}>
      {slot?.retry ? 'Cancel reconnect' : slot ? 'Disconnect' : 'Pair ' + title.toLowerCase()}</button>
    {s.simulated && slot?.ready && <div className="flex gap-2 mt-2">
      <button onClick={() => s.drop(role,true,true)}>Simulate loss</button>
      {role !== 'trainer' && <button onClick={() => {
        slot.paused = !slot.paused
        s.log(role + (slot.paused ? ' paused' : ' resumed'))
      }}>{slot.paused ? 'Resume' : 'Pause data'}</button>}
    </div>}
  </section>
}

function App() {
  const [, refresh] = useReducer(n => n + 1, 0)
  s.changed = refresh
  const [settings, showSettings] = useState(true)
  const [full, setFull] = useState(!!document.fullscreenElement)
  const [ftpText, setFtp] = useState(() => {
    try { return localStorage.getItem('traini.ftp') ?? '' } catch { return '' }
  })
  const ftp = Number(ftpText)
  const validFtp = Number.isInteger(ftp) && ftp > 0 && ftp <= 2000
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    const timer = setInterval(() => { if (s.ride.active) refresh() }, 500)
    return () => { clearInterval(timer); document.removeEventListener('fullscreenchange', sync) }
  }, [])
  const [intervalsKey,setIntervalsKey] = useState<IntervalsKey>('')
  const [calendar,setCalendar] = useState(loadCalendar)
  const [manual,setManual] = useState(false)
  function preview(plan?:Plan, resistance=false) {
    if (s.controlling || s.stopping) return
    if (s.workout?.state==='paused' && !window.confirm('Replace the paused workout and discard its progress?')) return
    setManual(resistance)
    s.workout = plan ? new Workout(plan, validFtp ? ftp : 200) : undefined
    showSettings(false)
    refresh()
  }
  const [value, setValue] = useState('100')
  const r = s.range
  const riding = s.controlling
  const levels = s.levels
  const brake = s.resistanceTarget ?? levels?.min
  const largeStep = levels ? Math.floor((levels.max-levels.min)/(20*levels.step))*levels.step : 0
  const workout = s.workout
  function choose(x: number) {
    setValue(String(x))
    if (riding) s.selectTarget(x)
  }
  const limits = r ?? { min: 50, max: 300, step: 5 }
  const w = s.desired ?? (workout ? workout.target(limits) ?? NaN : Number(value))
  const { min, max, step } = limits
  const allowed = (x: number) => Number.isInteger(x) && x >= min && x <= max && (x-min)%step === 0
  const jump = Math.ceil(5 / step) * step
  const choices = presets(validFtp ? ftp : 0, limits)
  const confirmed = !s.busy && (s.level !== undefined || s.appliedWatts !== undefined)
  const stats = s.live.stats(performance.now())
  const [lastActivity,setLastActivity] = useState<Activity>()
  const [saveStatus,setSaveStatus] = useState('')
  const [recovering,setRecovering] = useState(false)
  const [drafts,setDrafts] = useState(unfinished)
  const [recoveryError,setRecoveryError] = useState('')
  const uploadsPaused = riding || s.stopping || s.busy || s.ride.active || s.simulated || !!s.warning
  for (const q of allQueues) q.changed = refresh
  useEffect(()=>{
    const update = () => {
      for (const q of allQueues) q.setPaused(uploadsPaused || !navigator.onLine)
      refresh()
    }
    update()
    window.addEventListener('online',update)
    window.addEventListener('offline',update)
    window.addEventListener('storage',refresh)
    return ()=>{
      window.removeEventListener('online',update)
      window.removeEventListener('offline',update)
      window.removeEventListener('storage',refresh)
    }
  },[uploadsPaused])
  const awake = riding || (s.ride.active && !s.ride.paused)
  useEffect(()=>{
    const sync = () => { void screenLock.update(awake) }
    sync()
    document.addEventListener('visibilitychange',sync)
    return ()=>document.removeEventListener('visibilitychange',sync)
  },[awake])
  useEffect(backup,[s.ride.active,s.ride.paused])
  const [historyVersion,setHistoryVersion] = useState(0)
  useEffect(() => {
    if (!s.ride.active) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [s.ride.active])
  function finish(options:ReturnType<typeof finishOptions>) {
    const activity:Activity|undefined = s.finishRecording()
    if (!activity) return
    setLastActivity(activity)
    setSaveStatus('Saving locally…')
    saveActivity(activity).then(()=>{
      for (const name of options.services) queues[name].add(activity)
      setSaveStatus(options.services.some(name=>!queues[name].status(activity.startedAt)) ? 'Saved locally. Could not queue this ride. Check Activity history.' : 'Saved in this browser.')
      try { forget(activity.startedAt) } catch { setRecoveryError('Could not clear recording backup.') }
      setHistoryVersion(n=>n+1)
    }).catch(()=>setSaveStatus('Local save failed. Download a copy before leaving.'))
    if (options.download!=='none') downloadActivity(activity,options.download)
  }
  const recordButton = recovering ?
    <button className="pause" onClick={()=>setRecovering(false)}>Review or finish</button> : s.ride.active ?
    <button className="pause" onClick={s.pauseRecording}>Ⅱ {workout ? 'Pause recording' : 'Pause'}</button> :
    <button className="record" disabled={!s.fresh()} onClick={()=>s.startRecording(validFtp ? ftp : undefined)}>● Start recording</button>
  const stopButton = <button className="erg-stop w-full" disabled={s.stopping} onClick={s.halt}>
    {s.stopping ? 'Stopping…' : manual ? 'Stop resistance' : 'Stop ERG'}
  </button>
  const issue = !s.simulated && browserIssue()
  const enabled = !s.cadenceBlocked && !!r && s.fresh() && !s.busy && !s.stopping && !s.warning
  return <main className="max-w-6xl mx-auto px-4 py-5 space-y-5">
    {s.ride.paused && !recovering && <FinishDialog queue={uploads} session={s} resume={s.resumeRecording} confirm={finish}/>}
    <header className="flex flex-wrap justify-between items-center gap-4">
      <h1 className="text-xl font-semibold tracking-tight">TrainiApp</h1>
      {s.simulated && <span className="text-amber-300">Simulation</span>}
      <nav className="ml-auto flex flex-wrap gap-2">
        <button aria-pressed={!settings} onClick={() => showSettings(false)}>Ride</button>
        <button aria-pressed={settings} onClick={() => showSettings(true)}>
          Devices &amp; Settings
        </button>
        {document.fullscreenEnabled && <button onClick={async () => {
          try {
            if (document.fullscreenElement) await document.exitFullscreen()
            else await document.documentElement.requestFullscreen()
          } catch { s.log('Fullscreen unavailable') }
        }}>{full ? 'Exit fullscreen' : 'Fullscreen'}</button>}
      </nav>
    </header>
    {recovering && <section className="space-y-2">
      <h2>Recovered recording · Paused</h2>
      <p>Pair your powermeter to resume, or choose Review or finish to export the saved ride. Restart trainer control separately.</p>
      <button className="record px-4!" disabled={!s.fresh()} onClick={()=>{
        setRecovering(false)
        s.resumeRecording()
      }}>Resume recording</button>
    </section>}
    {recoveryError && <p role="alert">{recoveryError}</p>}
    {recoveryFailed && s.ride.active && <p role="alert">Backup unavailable. Download before closing this page.</p>}
    {!s.ride.active && drafts.map(id=><section key={id} className="space-y-2">
      <h2>Unfinished recording · {new Date(id).toLocaleString()}</h2>
      <p>Recover paused with ERG off. Disconnect devices first and check trainer resistance.</p>
      <div className="flex gap-2">
        <button className="primary" disabled={!!Object.keys(s.slots).length} onClick={()=>{
          try {
            recover(s,id)
            setRecovering(true)
            setDrafts(list=>list.filter(item=>item!==id))
            setRecoveryError('')
            showSettings(true)
          } catch { setRecoveryError('Unable to recover this recording. Check browser storage.') }
        }}>Recover recording</button>
        <button onClick={()=>{
          if (!window.confirm('Discard this unfinished recording permanently?')) return
          try { forget(id); setDrafts(unfinished()) } catch { setRecoveryError('Unable to discard recording.') }
        }}>Discard</button>
      </div>
    </section>)}
    {lastActivity && !s.ride.active && <aside className="space-y-2">
      <p role="status">Activity finished. {riding && (manual ? 'Resistance is still on. ' : 'ERG is still on. ')}{saveStatus}</p>
      {allQueues.map(q=>q.status(lastActivity.startedAt) && <p key={q.service}>{q.service} · {q.current===lastActivity.startedAt?'Uploading…':q.status(lastActivity.startedAt)==='review'?'Check service before retrying in Activity history':q.status(lastActivity.startedAt)}</p>)}
      <Exports activity={lastActivity}/>
    </aside>}
    {issue && <section role="alert" className="text-amber-200 break-words">{issue}</section>}
    {s.trainerError && <p role="alert" className="text-red-300">{s.trainerError}</p>}
    {s.warning && <section role="alert" className="text-red-300">{s.warning}
      <button className="ml-3" onClick={() => { s.warning = ''; refresh() }}>I checked the trainer</button></section>}
    {!settings ?
      <article className="min-w-0">
        <div className="flex items-center justify-between mb-4">
          <select aria-label="Ride type" style={{maxWidth:'62%'}} disabled={riding || s.stopping}
            value={manual ? "manual" : workout?.plan.id ?? workout?.plan.name ?? ''} onChange={e=>{
              if (e.target.value==="manual") return preview(undefined,true)
              preview(library.find(p=>p.name===e.target.value) ?? calendar?.plans.find(p=>p.id===e.target.value))
            }}>
            <option value="">Free ride · ERG</option>
            <option value="manual">Free ride · Resistance</option>
            {library.map(p=><option key={p.name} value={p.name}>{p.name} · {clock(p.blocks.reduce((sum,b)=>sum+b.seconds,0))}</option>)}
            {calendar && calendar.plans.length>0 && <optgroup label="Intervals.icu">
              {calendar.plans.map(p=><option key={p.id} value={p.id}>{p.date} · {p.name}</option>)}
            </optgroup>}
          </select>
          <span className={s.control ? 'text-emerald-400' : 'text-slate-400'}>
            {s.stopping ? 'Stopping…' : riding ? (confirmed ? 'Control granted' : 'Sending…') : manual ? 'Resistance off' : 'Ready to set watts'}
          </span>
        </div>
        <div className="metrics grid grid-cols-2 md:grid-cols-4 gap-2">
          <section><Icon name="powermeter"/>Power · 3 s<strong className="text-blue-400">{stats.smooth ?? '—'} <small>W</small></strong></section>
          {manual ? <section><Icon name="trainer"/>Resistance<strong>{s.stopping ? '—' : brake ?? '—'} <small>level</small></strong></section> :
          <section><Icon name="trainer"/>Target power<strong>{s.stopping ? '—' : allowed(w) ? w : '—'} <small>W</small></strong></section>}
          <section><Icon name="heart"/>Heart rate<strong className="text-rose-400">{s.bpm ?? '—'} <small>bpm</small></strong></section>
          <section><Icon name="cadence"/>Cadence<strong>{s.rpm === undefined ? '—' : Math.round(s.rpm)} <small>rpm</small></strong></section>
        </div>
        <ActivityPanel ride={s.ride}/>
        {workout && !workout.plan.id && !validFtp && <p className="mt-3 text-amber-200">Using example targets. Review your ride presets in Devices &amp; Settings before riding.</p>}
        {workout ? <WorkoutPanel w={workout} range={limits} update={()=>{s.updateWorkout();refresh()}}/> :
        <div className="mt-3"><History heart={s.liveHeart} live={s.live} target={s.desired}/></div>}
        <p className="text-center my-4" role="status">
          {s.stopping ? 'Waiting for stop confirmation' : riding ?
            (confirmed ? <strong className="text-blue-300">{manual ? 'Fixed resistance · Shift gears to change power' : s.matchStatus}</strong> : 'Waiting for trainer confirmation') :
            s.cadenceStop ? <strong className="text-amber-300">{s.cadenceBlocked ?
              'Pedal at 45 rpm or above to restart' : 'Cadence recovered · Restart trainer control to resume'}</strong> :
            manual ? levels ? 'Levels '+levels.min+'–'+levels.max+' · Starts at minimum resistance' :
              s.slots.trainer?.ready ? 'Trainer does not support manual resistance' : 'Pair a trainer with FTMS resistance control' :
            min + '–' + max + ' W · ' + step + ' W steps' + (!r ? ' · Preview' : '')}
        </p>
        {s.held && <div className="mb-4 text-center">
          <p>Power has not risen. Check the brake and keep a steady cadence before increasing.</p>
          <button className="mt-2 px-5!" onClick={s.allowStep}>Allow one more brake step</button>
        </div>}
        {manual && levels && brake !== undefined && <div className="space-y-3">
          <progress aria-label="Resistance above minimum" className="w-full accent-blue-400" max={levels.max-levels.min} value={brake-levels.min}/>
          <div className={'adjust grid gap-2 '+(largeStep>levels.step ? 'grid-cols-4' : 'grid-cols-2')}>
            {(largeStep>levels.step ? [-largeStep,-levels.step,levels.step,largeStep] : [-levels.step,levels.step]).map(delta=>
              <button key={delta} disabled={!riding || s.stopping || !s.fresh() || brake+delta<levels.min || brake+delta>levels.max}
                onClick={()=>s.adjustResistance(delta)}>{delta>0?'+':'−'}{Math.abs(delta)}</button>)}
          </div>
        </div>}
        {!workout && !manual && <>
        <div className="adjust grid grid-cols-4 gap-2">
          {[-2,-1,1,2].map(n => {
            const delta = n * jump
            return <button key={n} disabled={s.stopping || !allowed(w + delta)}
              onClick={() => choose((s.desired ?? w) + delta)}>{delta > 0 ? '+' : '−'}{Math.abs(delta)} W</button>
          })}
        </div>
        {!riding && !s.stopping && <div className="flex items-center gap-4 my-4">
          <input aria-label="Starting target slider" type="range" className="flex-1 min-w-0" {...limits}
            value={allowed(w) ? w : min} onChange={e => setValue(e.target.value)}/>
          <label><input aria-label="Starting target in watts" type="number" className="border rounded-lg p-2 w-20 text-xl" {...limits}
            value={value} onChange={e => setValue(e.target.value)}/> W</label>
        </div>}
        <div className={validFtp ? "zones grid grid-cols-3 sm:grid-cols-5 gap-2 mt-4" : "grid grid-cols-4 gap-2 mt-4"}>
          {choices.map(({watts,label,available}) =>
            <button key={watts + label} disabled={s.stopping || !available} aria-pressed={watts === w}
              onClick={() => choose(watts)}>{label && <span className="block text-xs">{label}</span>}{watts} W</button>)}
        </div>
        </>}
        <div className="grid grid-cols-2 gap-3 mt-4 sm:text-lg sticky bottom-2 bg-[#101318]">
          {workout ? workout.state === 'complete' ?
            <button disabled={s.stopping} onClick={()=>{s.workout=new Workout(workout.plan,validFtp?ftp:200);refresh()}}>Reset workout</button> :
            riding || s.stopping ? <button className="erg-stop" disabled={s.stopping} onClick={s.halt}>{s.stopping?'Stopping…':'Pause workout · Stop ERG'}</button> :
            <button className="primary" disabled={!enabled || !allowed(w)} onClick={startWorkout}>{workout.state==='paused'?'Resume':'Start'} workout + ERG</button> :
          riding || s.stopping ?
            stopButton :
            manual ? <button className="primary" disabled={!enabled || !levels} onClick={s.startResistance}>Start resistance</button> :
            <button className="primary" disabled={!enabled || !allowed(w)} onClick={() => s.selectTarget(w)}>Start ERG{allowed(w) && ' · ' + w + ' W'}</button>}
          {recordButton}
        </div>
        <p className="text-center mt-3">{manual ?
          !s.fresh() ? 'Pedal with your Powermeter connected to enable resistance.' :
          'Adjust the brake with the buttons, then use your gears to pace the effort. Pausing recording leaves resistance on.' :
          !r ? (s.slots.trainer?.ready ? 'ERG unavailable' : 'Recording needs a powermeter. ERG also needs a trainer.') :
          !s.fresh() ? 'Waiting for fresh powermeter data.' : workout ? 'Recording is independent. Pausing recording leaves the workout running.' : !allowed(w) ? 'Choose a target on the supported grid.' :
          'ERG adjusts resistance using your powermeter. Pausing recording leaves ERG on.'}</p>
      </article>
      :
      <aside className="space-y-4">
        {(riding || s.stopping || s.ride.active) && <div className="grid grid-cols-2 gap-3">
          {(riding || s.stopping) && stopButton}
          {s.ride.active && recordButton}
        </div>}
        <div className="flex items-center justify-between">
          <h2>Pair devices</h2>
      <select aria-label="Device mode" disabled={s.ride.active || !!Object.keys(s.slots).length}
        value={s.simulated ? 'mock' : 'real'} onChange={e => {
          s.simulated = e.target.value === 'mock'
          setLastActivity(undefined)
          s.liveHeart = new HeartTrace()
          s.workout = undefined
          s.ride = new Ride()
          s.logs = []
          s.log(s.simulated ? 'Simulation' : 'Web Bluetooth')
        }}>
        <option value="mock">Mock devices</option><option value="real">Web Bluetooth</option>
      </select>
        </div>
    <p>{s.simulated ? 'Simulation only. Disconnect all devices to switch modes.' :
      'Pair your powermeter for watts and your trainer for resistance. Heart rate is optional.'}</p>
        <div className="grid md:grid-cols-3 gap-3">
        {devices.map(([role,title,detail]) => <Device key={role} {...{role,title,detail}} />)}
        </div>
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <p role="status">{riding ? (manual ? 'Manual resistance is on' : 'ERG is running') : !s.slots.powermeter?.ready ? 'Choose a power source to begin.' :
            !s.slots.trainer?.ready ? 'Pair a trainer for resistance, or ride with power only.' :
            !r ? 'No supported ERG commands found.' :
            !s.fresh() ? 'Pedal to enable trainer control.' : 'Ready to ride'}</p>
          <button className="primary px-8! py-3! text-base!" disabled={!s.slots.powermeter?.ready && !riding}
            onClick={() => showSettings(false)}>{riding ? 'Return to ride' : 'Go to ride'} →</button>
        </div>
        <section>
          <h2>FTP and ride presets</h2>
          <label>FTP <input className="border rounded-lg p-2 w-24 mx-2" type="number" min="1" max="2000"
            placeholder="Optional" value={ftpText} disabled={riding || s.stopping}
            onChange={e => {
              const input = e.currentTarget
              setFtp(input.value)
              if (workout) workout.ftp = input.validity.valid && input.value ? input.valueAsNumber : 200
              try { localStorage.setItem('traini.ftp', input.validity.valid ? input.value : '') }
              catch { s.log('FTP available for this session only') }
            }}/> W</label>
          <p className="mt-2">{validFtp ? 'Z1 50% · Z2 70% · Tempo 85% · Threshold 100% · VO₂max 115%. Targets outside trainer limits are disabled.' :
            ftpText ? 'Enter a whole number from 1 to 2000 W.' : 'Enter your FTP to replace fixed watt presets with power zones.'}</p>
        </section>
        {s.profile && <section className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2>ERG calibration{s.simulated ? ' · Simulation' : ''}</h2>
            <button disabled={riding || s.stopping || s.busy || (!s.profile.model.points.length && s.profile.persistent)}
              onClick={()=>{if (window.confirm('Clear calibration for this trainer and Powermeter?')) s.resetProfile()}}>
              Reset calibration
            </button>
          </div>
          <p>Hold steady cadence on target for at least 6 seconds to learn a starting command for this pair.
            Reset after changing gear, tire pressure or roller tension.</p>
          {s.profile.shifted && <p role="status" className="text-amber-200">The learned command changed significantly.
            Older points were cleared. Check gear and roller tension.</p>}
          {!s.profile.persistent && <p role="alert">Local storage unavailable. Changes may be lost on disconnect.</p>}
          {s.profile.model.points.length > 0 && <details>
            <summary className="cursor-pointer">Learned commands · {s.profile.model.points.length}</summary>
            <div className="max-h-48 overflow-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead><tr><th>Goal</th><th>Cadence</th><th>Command</th><th>Learned</th></tr></thead>
                <tbody>{s.profile.model.points.map(p=><tr key={p.goal+'-'+p.rpm}>
                  <td>{p.goal} W</td><td>{p.rpm} rpm</td><td>{p.command} W</td><td>{new Date(p.at).toLocaleDateString()}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </details>}
        </section>}
    <ConnectedServices queue={uploads} paused={uploadsPaused}
      apiKey={intervalsKey} setApiKey={setIntervalsKey} calendar={calendar} disabled={riding || s.stopping || s.ride.active || workout?.state==='paused'}
      preview={preview} change={data=>{
        if (s.workout?.plan.id && !s.workout.active) s.workout = undefined
        setCalendar(data)
      }}/>
    <ActivityHistory queue={uploads} key={historyVersion} onDelete={id=>{allQueues.forEach(q=>q.remove(id)); if(lastActivity?.startedAt===id)setLastActivity(undefined)}}/>
    <section>
      <div className="flex items-center justify-between">
        <h2>Diagnostic log</h2>
        {s.appliedWatts !== undefined && <span>Trainer command {s.appliedWatts} W</span>}
        {s.level !== undefined && <span>Brake {s.level} / {s.levels?.max}</span>}
      </div>
      <div role="log" className="mt-3 h-28 break-words overflow-auto font-mono text-xs leading-6 text-teal-200">
        {s.logs.length ? s.logs.map((line,i) => <div key={i}>{line}</div>) : 'Ready to connect.'}
      </div>
    </section>
      </aside>
    }
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
