import { useEffect, useRef, useState } from 'react'
import { localDay, type Calendar, type Scheduled } from '../domain/calendar'
import { cacheKey, syncCalendar } from '../transport/intervals'
import { clock } from './WorkoutPanel'

type Props = {
  calendar?: Calendar
  change: (data?:Calendar)=>void
  disabled:boolean
  preview:(plan:Scheduled)=>void
}

export function CalendarPanel({calendar,change,disabled,preview}:Props) {
  const request = useRef<AbortController | null>(null)
  const key = useRef<HTMLInputElement>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{ if (disabled) request.current?.abort() },[disabled])

  async function sync() {
    if (busy || disabled || !key.current) return
    const controller = new AbortController()
    request.current = controller
    const timeout = setTimeout(()=>controller.abort(),20000)
    setBusy(true)
    setMessage('')
    const secret = key.current.value
    key.current.value = ''
    try {
      const result = await syncCalendar(secret,controller.signal)
      if (controller.signal.aborted) return
      change(result)
      try {
        localStorage.setItem(cacheKey,JSON.stringify(result))
        setMessage('Calendar saved for offline use.')
      } catch {
        setMessage('Storage unavailable. Synced workouts are available in this tab only.')
      }
    } catch (error) {
      const reason = error instanceof Error && error.constructor===Error ? error.message : 'Check your connection and try again.'
      setMessage((controller.signal.aborted?'Sync cancelled or timed out.':reason)+' Previous workouts kept.')
    } finally {
      clearTimeout(timeout)
      setBusy(false)
      request.current = null
    }
  }

  return <section className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2">
      <h2>Intervals.icu · Next 14 days</h2>
      {calendar && <p>Last sync {new Date(calendar.syncedAt).toLocaleString()}</p>}
    </div>
    <p>Copy your personal API key from <a className="text-blue-300 underline" href="https://intervals.icu/settings" target="_blank" rel="noreferrer">Intervals.icu Settings</a>.
      {' '}Only planned cycling workouts are saved here. The key is used once per sync.</p>
    <div className="flex flex-wrap gap-2">
      <input ref={key} type="password" autoComplete="off" disabled={busy || disabled}
        aria-label="Intervals.icu API key" placeholder="Personal API key" className="rounded-lg border border-slate-600 min-w-0 flex-1 p-2"/>
      <button className="primary" disabled={busy || disabled} onClick={sync}>{busy?'Syncing…':'Sync calendar'}</button>
      {calendar && <button disabled={busy || disabled} onClick={()=>{
        try { localStorage.removeItem(cacheKey); change(); setMessage('Saved calendar cleared.') }
        catch { setMessage('Unable to clear local storage.') }
      }}>Clear calendar</button>}
    </div>
    {disabled && <p>Sync is available outside recording and ERG. For a paused workout, return to Ride to resume or switch plans.</p>}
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
