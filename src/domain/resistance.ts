import { BrakeMap } from './brakeMap'
import type { Range } from './protocol'

// Preserve the characteristic's raw units through to the control point.
export function resistanceRange(v: DataView): Range {
  const min = v.getInt16(0,true)
  const max = v.getInt16(2,true)
  const step = v.getUint16(4,true)
  if (max <= min || !step || step > max-min) throw Error('Invalid resistance range')
  return { min, max: min + Math.floor((max-min)/step)*step, step }
}

export function resistance(level: number, {min,max,step}: Range) {
  if (!Number.isInteger(level) || level < min || level > max || (level-min)%step)
    throw Error('Invalid resistance level')
  return Uint8Array.of(4,level & 255,level >> 8)
}

export class ResistanceLoop {
  private map = new BrakeMap()
  private goal?: number
  private predicted = false
  get usingPrediction() { return this.predicted }
  status = 'Settling'
  private ready = Infinity
  private fastReady = Infinity
  private lastWatts?: number
  private previous?: { watts: number; direction: number }
  private last = -Infinity
  private baseline?: number
  private increases = 0
  private authorizedUntil = -Infinity
  held = false

  allowStep(now: number) {
    if (!this.held) return
    this.authorizedUntil = now + 2000
    this.held = false
    this.status = 'Waiting for fresh power'
  }

  cancelStep() {
    this.authorizedUntil = -Infinity
    this.held = false
  }

  settle(now: number) {
    this.map.resetWindow()
    this.fastReady = now + 750
    this.ready = now + 3000
    this.last = now
    this.status = this.predicted ? 'Using learned resistance' : 'Settling'
  }

  update(now: number, goal: number, raw: number, rpm: number | undefined,
         level: number, range: Range) {
    const wasHeld = this.held
    const authorized = now <= this.authorizedUntil
    this.cancelStep()
    const gap = now - this.last
    this.last = now
    // React to two consecutive meter readings on the same side of the goal.
    // The display average is intentionally outside the control loop.
    const changed = this.goal !== goal
    this.goal = goal
    if (changed) {
      this.map.cancel()
      this.predicted = false
    }
    const previousWatts = this.lastWatts
    this.lastWatts = raw
    const error = goal - raw
    const {min,max,step} = range
    if (gap > 2000 || raw < 25 || (error > 0 && rpm !== undefined && rpm < 45)) {
      this.predicted = false
      this.map.invalidate()
      this.lastWatts = undefined
      this.previous = undefined
      this.settle(now)
      this.status = 'Held · waiting for steady power'
      return
    }
    if (rpm === undefined || rpm < 50) this.map.invalidate()
    else if (now >= this.ready) {
      if (changed && previousWatts !== undefined && Math.abs(raw - previousWatts) <= 8 && !wasHeld && !authorized)
        this.map.select(now,goal,level,raw,rpm,range)
      if (Math.abs(error) <= 5) this.map.observe(now,level,raw,rpm)
      else this.map.resetWindow()
    }
    // A faster follow-up needs a fresh meter response in the commanded direction.
    if (previousWatts === undefined) return
    const direction = Math.sign(error)
    const remaining = Math.min(Math.abs(goal - previousWatts), Math.abs(error))
    const responding = this.previous && this.previous.direction === direction &&
      (raw - this.previous.watts) * direction >= 4
    const fast = remaining >= 8 && !authorized
    if (now < this.ready && !(fast && responding && now >= this.fastReady)) return
    if (Math.abs(error) <= 5) {
      this.map.cancel()
      this.predicted = false
      this.status = 'On target'
      if (Math.abs(goal - previousWatts) <= 5) this.baseline = undefined
      return
    }
    if ((goal-previousWatts)*error <= 0 || remaining <= 5) {
      this.status = 'Waiting for consistent power'
      return
    }
    // Stop increasing if multiple acknowledged changes produce no measurable gain.
    if (error < 0 || this.baseline === undefined || Math.min(raw, previousWatts) >= this.baseline + 4) {
      this.baseline = error > 0 ? Math.max(this.baseline ?? 0, Math.min(raw, previousWatts)) : undefined
      this.increases = 0
    }
    if (error > 0 && level === max) {
      this.status = 'Resistance limit'
      return
    }
    if (error > 0 && this.increases >= 3 && !authorized) {
      this.held = true
      this.status = 'Held · no power increase detected'
      return
    }
    // Leave room for the previous command to finish taking effect.
    const trend = responding && this.previous && now < this.ready
      ? Math.abs(raw - this.previous.watts) : 0
    if (this.predicted && !responding) {
      this.map.invalidate()
      this.predicted = false
    }
    const learned = fast ? this.map.next(now,goal,level,rpm,direction,range) : undefined
    if (learned === undefined && now < this.ready && (this.predicted || remaining <= trend + 5)) return
    const fraction = Math.min(0.05, fast ? (remaining - trend) / 600 : remaining / 2000)
    const delta = Math.max(1, Math.floor((max-min)*fraction/step))*step
    const next = learned ?? Math.min(max,Math.max(min,level + direction*delta))
    this.predicted = learned !== undefined
    if (next === level) {
      this.status = 'Resistance limit'
      return
    }
    if (error > 0) this.increases++
    this.previous = { watts: raw, direction }
    this.status = this.predicted ? 'Using learned resistance' : direction > 0 ? 'Increasing resistance' : 'Reducing resistance'
    return next
  }
}
