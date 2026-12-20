import type { Range } from './protocol'

type Point = { at: number; level: number; watts: number; rpm: number }

// Per-ERG memory. Cadence is a proxy for wheel speed only while gearing is unchanged.
export class BrakeMap {
  private points: Point[] = []
  private samples: Point[] = []
  private plan?: { goal: number; rpm: number; target: number; until: number }

  cancel() { this.plan = undefined }

  resetWindow() { this.samples = [] }

  invalidate() {
    this.points = []
    this.plan = undefined
    this.resetWindow()
  }

  observe(at: number, level: number, watts: number, rpm: number) {
    const sample = { at, level, watts, rpm }
    const first = this.samples[0]
    if (first && (level !== first.level || Math.abs(first.watts - watts) > 5 ||
        Math.abs(first.rpm - rpm) > 3)) this.resetWindow()
    this.samples.push(sample)
    if (this.samples.length < 4 || at - this.samples[0].at < 3000) return

    const mean = (key: 'watts' | 'rpm') =>
      this.samples.reduce((sum, p) => sum + p[key], 0) / this.samples.length
    const point = { at, level, watts: mean('watts'), rpm: mean('rpm') }
    this.resetWindow()
    // A changed gear or roller tension can invalidate the whole curve.
    const similar = this.points.filter(p => Math.abs(p.rpm - point.rpm) <= 4)
    if (similar.some(p => p.level === level && Math.abs(p.watts - point.watts) > 12))
      this.invalidate()
    this.points = this.points.filter(p => p.level !== level || Math.abs(p.rpm - point.rpm) > 4)
    this.points.push(point)
    if (this.points.length > 64) this.points.shift()
  }

  select(now: number, goal: number, level: number, watts: number, rpm: number, range: Range) {
    this.plan = undefined
    const points = this.points.filter(p => now - p.at <= 600000 && Math.abs(p.rpm - rpm) <= 4)
      .sort((a,b) => a.watts - b.watts)
    const anchor = points.find(p => p.level === level && Math.abs(p.watts - watts) <= 8)
    if (!anchor || Math.abs(goal - watts) < 25) return
    const exact = points.find(p => Math.abs(p.watts - goal) <= 5)
    let target = exact?.level
    if (target === undefined) {
      const i = points.findIndex(p => p.watts > goal)
      if (i < 1) return
      const lo = points[i-1], hi = points[i]
      if (hi.level <= lo.level) return
      const fraction = (goal - lo.watts) / (hi.watts - lo.watts)
      target = lo.level + Math.round(fraction * (hi.level - lo.level) / range.step) * range.step
    }
    if ((target - level) * (goal - watts) <= 0) return
    this.plan = { goal, rpm, target, until: now + 8000 }
    return target
  }

  next(now: number, goal: number, level: number, rpm: number | undefined, direction: number, range: Range) {
    const plan = this.plan
    if (!plan) return
    if (now > plan.until || goal !== plan.goal || rpm === undefined ||
        Math.abs(rpm - plan.rpm) > 4 || (plan.target - level) * direction <= 0) {
      this.plan = undefined
      return
    }
    const cap = Math.max(1, Math.floor((range.max - range.min) / (10 * range.step))) * range.step
    return level + direction * Math.min(cap, Math.abs(plan.target - level))
  }
}
