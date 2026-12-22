import type { Range } from './protocol'

// FTMS Supported Power Range and Set Target Power use signed watts.
export function powerRange(v: DataView): Range {
  const base = v.getInt16(0,true)
  const limit = v.getInt16(2,true)
  const step = v.getUint16(4,true)
  if (!step || base > limit) throw Error('Invalid power range')
  const min = base + Math.max(0, Math.ceil((50 - base) / step)) * step
  const max = base + Math.floor((Math.min(300, limit) - base) / step) * step
  if (max < min) throw Error('No supported commands in 50–300 W')
  return { min,max,step }
}

export function targetPower(watts: number, {min,max,step}: Range) {
  if (!Number.isInteger(watts) || watts < min || watts > max || (watts-min)%step)
    throw Error('Invalid FTMS watt command')
  return Uint8Array.of(5, watts & 255, watts >> 8)
}

type Calibration = { goal: number; command: number; at: number }

// One instance per ERG session. The trainer's actual power is never read.
export class HybridErg {
  status = 'Settling'
  private points: Calibration[] = []
  private last?: { at: number; watts: number }
  private since = Infinity
  private stableSince?: number
  get onTarget() { return this.stableSince !== undefined }
  private baseline?: number
  private increases = 0

  constructor(private range: Range) {}

  private align(value: number, goal: number) {
    const {min,max,step} = this.range
    const floor = Math.max(min, goal - Math.floor(goal * 0.5 / step) * step)
    const ceiling = Math.min(max, goal + Math.floor(Math.min(20,goal * 0.1) / step) * step)
    return Math.max(floor, Math.min(ceiling, min + Math.round((value-min)/step)*step))
  }

  select(now: number, goal: number, saved?: number) {
    this.settle(now)
    this.points = this.points.filter(p => now - p.at <= 600000)
    const nearest = this.points.slice().sort((a,b) => Math.abs(a.goal-goal)-Math.abs(b.goal-goal))[0]
    if (!nearest) return saved === undefined ? goal : this.align(Math.min(goal,saved),goal)
    // Scale a known conversion for unseen intervals. Never predict an extra
    // increase above the rider's request from a different goal.
    const estimate = nearest.goal === goal ? nearest.command :
      Math.min(goal, goal * nearest.command / nearest.goal)
    return this.align(estimate,goal)
  }

  settle(now: number) {
    this.since = now
    this.stableSince = undefined
    this.last = undefined
    this.status = 'Settling'
  }

  update(now: number, goal: number, watts: number, rpm: number | undefined, command: number) {
    const last = this.last
    this.last = {at:now,watts}
    const error = goal - watts
    if (watts < 25 || (last && now-last.at > 2000) || (rpm !== undefined && rpm < 45 && error > 0)) {
      this.settle(now)
      this.status = 'Held · waiting for steady power'
      return
    }
    if (!last || now-this.since < 1000) return
    const tolerance = Math.max(4,this.range.step/2)
    if (Math.abs(error) <= tolerance && Math.abs(goal-last.watts) <= tolerance) {
      this.status = 'On target'
      this.increases = 0
      this.baseline = undefined
      this.stableSince ??= now
      if (now-this.stableSince >= 3000 && (rpm === undefined || rpm >= 50)) {
        this.points = this.points.filter(p => p.goal !== goal)
        this.points.push({ goal,command,at:now })
      }
      return
    }
    this.stableSince = undefined
    const direction = Math.sign(error)
    const remaining = Math.min(Math.abs(error),Math.abs(goal-last.watts))
    if (remaining <= tolerance || error * (goal-last.watts) <= 0) {
      this.status = 'Waiting for consistent power'
      return
    }
    // Avoid chasing the trainer during a transient. Allow unloading even
    // at low cadence or when the meter reads far above the requested power.
    const trend = (watts-last.watts)*direction
    if (trend > Math.max(3,remaining*0.25)) {
      this.status = 'Settling'
      return
    }
    if (direction > 0) {
      if (Math.min(watts,last.watts) < goal*0.6 || (rpm !== undefined && rpm < 50)) {
        this.status = 'Held · waiting for steady power'
        return
      }
      const measured = Math.min(watts,last.watts)
      if (this.baseline === undefined || measured >= this.baseline+4) {
        this.baseline = measured
        this.increases = 0
      }
      if (this.increases >= 3) {
        this.status = 'Held · no power increase detected'
        return
      }
    }
    const step = this.range.step
    const limit = direction > 0 ? 5 : 25
    if (step > limit) {
      this.status = 'Held · trainer step too large'
      return
    }
    const amount = Math.min(Math.floor(limit/step),Math.max(1,Math.round(remaining*0.45/step))) * step
    const next = this.align(command + direction*amount,goal)
    if (next === command) {
      this.status = 'Correction limit'
      return
    }
    if (direction > 0) this.increases++
    this.status = 'Adjusting'
    return next
  }
}
