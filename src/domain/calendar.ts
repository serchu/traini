import type { Block, Plan } from './workout'

export type Scheduled = Plan & {id:string; date:string; unit:'watts'}
export type Calendar = {syncedAt:string; plans:Scheduled[]; skipped:number}

export function localDay(date = new Date(), days = 0) {
  const d = new Date(date)
  d.setDate(d.getDate()+days)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}

type Row = Record<string,unknown>
function row(value:unknown):Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected object')
  return value as Row
}
function number(value:unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw Error('Invalid value')
  return value
}
function label(value:unknown, fallback:string) {
  return typeof value==='string' && value.trim() ? value.trim().slice(0,80) : fallback
}

// Only convert complete timed power workouts. A missing recovery changes the entire ride.
function convert(doc:Row) {
  const blocks:Block[] = []
  let secondsTotal = 0
  let budget = 2000
  function visit(steps:unknown, depth:number) {
    if (!Array.isArray(steps) || !steps.length || depth>5) throw Error('Invalid structure')
    for (const raw of steps) {
      const s = row(raw)
      if (--budget<0 || s.freeride || s.maxeffort || s.until_lap_press || s.distance)
        throw Error('Unsupported step')
      if (s.steps != null) {
        const reps = number(s.reps ?? 1)
        if (!Number.isInteger(reps) || reps>200) throw Error('Invalid repeats')
        for (let i=0;i<reps;i++) visit(s.steps,depth+1)
        continue
      }
      const seconds = number(s.duration)
      secondsTotal += seconds
      if (!Number.isInteger(seconds) || secondsTotal>86400 || blocks.length>=1000)
        throw Error('Invalid duration')
      const power = row(s._power ?? s.power)
      let scale = 1
      if (!s._power) {
        if (power.units==='%ftp') scale = number(doc.ftp)/100
        else if (power.units!=='w' && power.units!=='watts') throw Error('Unresolved power')
      }
      const range = power.start != null || power.end != null || s.ramp
      const start = number(range ? power.start : power.value)*scale
      const end = number(range ? power.end : power.value)*scale
      const steady = power.value != null ? number(power.value)*scale : (start+end)/2
      const name = label(s.text,s.warmup?'Warm-up':s.cooldown?'Cool-down':s.ramp?'Ramp':label(s.intensity,'Interval'))
      blocks.push({name,seconds,from:s.ramp?start:steady,to:s.ramp?end:steady})
    }
  }
  visit(doc.steps,0)
  return blocks
}

export function parseCalendar(data:unknown, now = new Date()):Calendar {
  if (!Array.isArray(data)) throw Error('Unexpected calendar response')
  const plans:Scheduled[] = []
  let skipped = 0
  const days = new Set(Array.from({length:14},(_,i)=>localDay(now,i)))
  for (const raw of data) {
    const event = row(raw)
    if (event.category!=='WORKOUT' || !['Ride','VirtualRide','GravelRide','MountainBikeRide','EBikeRide'].includes(String(event.type))) continue
    const date = String(event.start_date_local).slice(0,10)
    if (!days.has(date)) continue
    try {
      const id = String(event.id)
      if (!/^\d+$/.test(id)) throw Error('Missing event ID')
      if (plans.some(p=>p.id===id)) continue
      const doc = row(event.workout_doc)
      if (doc.target && doc.target!=='POWER') throw Error('Expected power workout')
      const blocks = convert(doc)
      plans.push({id,date,name:label(event.name,'Cycling workout'),blocks,unit:'watts'})
    } catch { skipped++ }
  }
  plans.sort((a,b)=>a.date.localeCompare(b.date))
  return {plans,skipped,syncedAt:now.toISOString()}
}
