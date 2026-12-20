import { NormalizedPower } from './normalizedPower'
import type { Range } from './protocol'

type Point = { at: number; watts: number }

// Monotonic milliseconds. Hold each reading only until another arrives or it expires.
export class Ride {
  history: Point[] = []
  private started?: number
  private ended?: number
  private pausedAt?: number
  get paused() { return this.pausedAt !== undefined }
  private last?: Point
  private energy = 0
  private coverage = 0
  private np = new NormalizedPower()
  private heartSum = 0
  private heartCount = 0

  recordHeart(bpm: number) {
    if (!this.active || this.paused) return
    this.heartSum += bpm
    this.heartCount++
  }

  get active() { return this.started !== undefined && this.ended === undefined }

  ftp?: number
  start(now: number, watts: number, ftp?: number) {
    this.ftp = ftp && ftp > 0 && ftp <= 2000 && Number.isInteger(ftp) ? ftp : undefined
    this.started = now
    this.ended = this.pausedAt = undefined
    this.energy = this.coverage = 0
    this.np = new NormalizedPower()
    this.heartSum = this.heartCount = 0
    this.history = []
    this.last = undefined
    this.sample(now, watts)
  }

  gap(now: number) {
    if (!this.active || this.paused || !this.last) return
    this.accumulate(now)
    this.np.gap()
    this.last = undefined
    this.history = []
  }

  private accumulate(at: number) {
    if (!this.active) return
    if (this.last) {
      const dt = Math.min(4000, at - this.last.at)
      this.energy += dt * this.last.watts
      this.coverage += dt
      this.np.add(dt,this.last.watts)
      if (at-this.last.at > 4000) this.np.gap()
    }
  }

  sample(at: number, watts: number) {
    if (!this.active || this.paused) return
    this.accumulate(at)
    this.last = { at, watts }
    this.history.push(this.last)
    while (this.history.length > 1 && this.history[1].at < at - 60000) this.history.shift()
  }

  pause(now: number) {
    if (this.active && !this.paused) this.pausedAt = now
  }

  resume(now: number) {
    if (this.pausedAt === undefined || this.started === undefined) return
    this.accumulate(this.pausedAt)
    this.np.gap()
    this.started += now - this.pausedAt
    this.pausedAt = this.last = undefined
    this.history = []
  }

  stop(now: number) {
    if (this.active) this.ended = this.pausedAt ?? now
    this.pausedAt = undefined
  }

  stats(now: number) {
    const end = this.ended ?? this.pausedAt ?? now
    const elapsed = end - (this.started ?? end)
    const tail = this.last ? Math.min(4000, end - this.last.at) : 0
    const duration = this.coverage + tail
    const joules = (this.energy + tail * (this.last?.watts ?? 0))/1000
    const average = duration ? Math.round(joules*1000 / duration) : this.last?.watts
    let sum = 0, span = 0
    for (let i = this.history.length - 1; i >= 0; i--) {
      const { at, watts } = this.history[i]
      const dt = (this.history[i+1]?.at ?? end) - Math.max(at, end - 3000)
      sum += watts * dt
      span += dt
      if (at <= end - 3000) break
    }
    const normalized = this.np.preview(tail,this.last?.watts ?? 0)
    const bpm = this.heartCount ? Math.round(this.heartSum/this.heartCount) : undefined
    const intensityFactor = this.ftp && normalized !== undefined ? normalized / this.ftp : undefined
    const tss = intensityFactor === undefined ? undefined : intensityFactor ** 2 * elapsed / 36000
    return { end, elapsed, average, normalized, bpm, intensityFactor, tss, joules, smooth: span ? Math.round(sum / span) : this.last?.watts }
  }
}

export function presets(ftp: number, {min,max,step}: Range) {
  const zones = [['Z1',50],['Z2',70],['Tempo',85],['Threshold',100],['VO₂max',115]] as const
  return zones.slice(0, ftp ? zones.length : 4).map(([label, percent], i) => {
    const raw = ftp ? ftp * percent / 100 : 100 + 50 * i
    const watts = min + Math.round((raw - min) / step) * step
    return { label: ftp ? label : '', watts, available: watts >= min && watts <= max }
  })
}
