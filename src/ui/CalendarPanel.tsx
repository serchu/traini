import { useEffect, useRef, useState } from 'react'
import { localDay, type Calendar, type Scheduled } from '../domain/calendar'
import { cacheKey, CalendarAccessError, syncCalendar } from '../transport/intervals'
import { clock } from './WorkoutPanel'

export type CalendarProps = {
  apiKey:string
  setApiKey:(value:string)=>void
  calendar?: Calendar
  change: (data?:Calendar)=>void
  disabled:boolean
  preview:(plan:Scheduled)=>void
}

export function CalendarPanel({calendar,change,disabled,preview,apiKey,setApiKey}:CalendarProps) {
  const request = useRef<AbortController | null>(null)
  const key = useRef<HTMLInputElement>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{ if (disabled) request.current?.abort() },[disabled])

  async function sync() {
    if (busy || disabled) return
    const controller = new AbortController()
    request.current = controller
    const timeout = setTimeout(()=>controller.abort(),20000)
    setBusy(true)
    setMessage('')
    const secret = apiKey || key.current?.value.trim() || ''
    if (key.current) key.current.value = ''
    try {
      const result = await syncCalendar(secret,controller.signal)
      if (controller.signal.aborted) return
      setApiKey(secret)
      change(result)
      try {
        localStorage.setItem(cacheKey,JSON.stringify(result))
        setMessage('Calendar saved for offline use.')
      } catch {
        setMessage('Storage unavailable. Synced workouts are available in this tab only.')
      }
    } catch (error) {
      if (error instanceof CalendarAccessError) setApiKey('')
      const reason = error instanceof Error && (error.constructor===Error || error instanceof CalendarAccessError) ? error.message : 'Check your connection and try again.'
      setMessage((controller.signal.aborted?'Sync cancelled or timed out.':reason)+' Previous workouts kept.')
    } finally {
      clearTimeout(timeout)
      setBusy(false)
      request.current = null
    }
  }

  return <section className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2">
      <h2>Intervals.icu</h2>
      <span className={apiKey?'text-emerald-300':'text-slate-400'}>{apiKey?'● Calendar connected':'Disconnected'}</span>
    </div>
    {!apiKey && <p>Use your personal API key from <a className="text-blue-300 underline" href="https://intervals.icu/settings" target="_blank" rel="noreferrer">Intervals.icu Settings</a>.
      {' '}Connecting syncs the next 14 days. Uploads require separate approval. The key stays in this tab until you disconnect or reload.</p>}
    <div className="flex flex-wrap gap-2">
      {!apiKey && <input ref={key} type="password" autoComplete="off" disabled={busy || disabled}
        aria-label="Intervals.icu API key" placeholder="Personal API key" className="rounded-lg border border-slate-600 min-w-0 flex-1 p-2"/>}
      <button className="primary" disabled={busy || disabled} onClick={sync}>{busy?'Syncing…':apiKey?'Sync calendar':'Connect & sync'}</button>
      {apiKey && <button onClick={()=>{
        request.current?.abort()
        setApiKey('')
        setMessage('Disconnected. Saved workouts remain available offline.')
      }}>Disconnect</button>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p>Planned rides · 14 days {calendar && ' · Last sync '+new Date(calendar.syncedAt).toLocaleString()}</p>
      {calendar && <button disabled={busy || disabled} onClick={()=>{
        try { localStorage.removeItem(cacheKey); change(); setMessage('Saved calendar cleared.') }
        catch { setMessage('Unable to clear local storage.') }
      }}>Clear calendar</button>}
    </div>
    {disabled && <p>Sync is available outside recording and trainer control. For a paused workout, return to Ride to resume or switch plans.</p>}
    {message && <p role="status">{message}</p>}
    {calendar && calendar.skipped>0 && <p className="text-amber-300">{calendar.skipped} omitted · Unsupported or incomplete power workouts.</p>}
    {calendar?.plans.length===0 && <p>No supported cycling workouts in this date range.</p>}
    {calendar?.plans.map(plan=>{
      const today = plan.date===localDay()
      const watts = plan.blocks.flatMap(b=>[b.from,b.to])
      return <div key={plan.id} className="flex gap-3 items-center border-t border-slate-600 pt-3">
        <div className="flex-1 min-w-0">
          <div className={today?'text-emerald-300':'text-slate-400'}>{today?'Today · Suggested':plan.date}</div>
          <strong className="block truncate">{plan.name}</strong>
          <p>{clock(plan.blocks.reduce((sum,b)=>sum+b.seconds,0))} · {Math.round(Math.min(...watts))}–{Math.round(Math.max(...watts))} W</p>
        </div>
        <button disabled={disabled || busy} onClick={()=>preview(plan)}>Preview ride</button>
      </div>
    })}
  </section>
}
