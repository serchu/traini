import { HeartTrace } from './heartTrace'
import type { Range } from './protocol'

export type Block = { name: string; seconds: number; from: number; to: number }
const block = (name: string, seconds: number, from: number, to = from): Block =>
  ({name,seconds,from,to})
const repeats = (count: number, ...blocks: Block[]) => Array(count).fill(blocks).flat() as Block[]
const warm = block('Warm-up',300,50,75)
const cool = block('Cool-down',300,70,50)
export type Plan = {name:string; blocks:Block[]; unit?: 'watts'; id?:string; date?:string}
export const library:Plan[] = [
  {name:'Quick check', blocks:[block('Warm-up',30,50,65),
    ...repeats(2,block('Tempo',20,80),block('Recovery',20,55)),block('Cool-down',10,55,50)]},
  {name:'Endurance', blocks:[warm,block('Endurance',1200,70),cool]},
  {name:'Threshold · 2 × 20', blocks:[warm,block('Threshold',1200,100),
    block('Recovery',300,55),block('Threshold',1200,100),cool]},
  {name:'VO₂max · 5 × 3', blocks:[warm,...repeats(5,block('VO₂max',180,115),block('Recovery',180,55)),cool]}
]

export class Workout {
  elapsed = 0
  offsetWatts = 0
  state: 'ready'|'starting'|'running'|'paused'|'complete' = 'ready'
  private last?: number
  private cueAt = -1
  heart = new HeartTrace()
  trace: {second:number; watts:number; gap:boolean}[] = []
  private gap = true
  readonly steps
  readonly duration

  constructor(readonly plan: Plan, public ftp: number) {
    let end = 0
    this.steps = plan.blocks.map(b => {
      const start = end
      end += b.seconds
      return {...b,start,end}
    })
    this.duration = end
  }

  get active() { return this.state === 'running' || this.state === 'starting' }
  get index() { return this.steps.findIndex(b => this.elapsed < b.end) }
  get current() { return this.steps[this.index] }
  get remaining() { return this.current ? Math.ceil(this.current.end-this.elapsed) : 0 }
  watts(value: number, offset = this.offsetWatts) {
    return (this.plan.unit==='watts' ? value : this.ftp*value/100) + offset
  }

  fits(range: Range, offset = this.offsetWatts) {
    return this.steps.every(b => [b.from,b.to].every(p =>
      this.watts(p,offset) >= range.min && this.watts(p,offset) <= range.max))
  }

  canAdjust(range: Range, delta: number) {
    const next = this.offsetWatts + delta
    // Allow several taps to bring an out-of-range preview into bounds.
    return this.steps.every(b => [b.from,b.to].every(p =>
      delta > 0 ? this.watts(p,next) <= range.max : this.watts(p,next) >= range.min))
  }

  target(range: Range) {
    const b = this.current
    if (!b || !this.fits(range)) return undefined
    const pct = b.from + (b.to-b.from)*(Math.floor(this.elapsed)-b.start)/b.seconds
    return range.min + Math.round((this.watts(pct)-range.min)/range.step)*range.step
  }
  pause() {
    if (this.active) this.state = 'paused'
    this.last = undefined
    this.heart.breakLine()
    this.gap = true
  }
  skip() {
    if (this.index < 0 || this.index === this.steps.length-1) return
    this.last = undefined
    this.elapsed = this.current.end
    this.heart.breakLine()
    this.gap = true
  }
  sample(watts: number) {
    if (this.state !== 'running') return
    const second = Math.floor(this.elapsed)
    if (this.trace.at(-1)?.second === second) return
    this.trace.push({second,watts,gap:this.gap})
    this.gap = false
  }
  advance(now: number) {
    this.elapsed = Math.min(this.duration,this.elapsed+(now-(this.last ?? now))/1000)
    this.last = now
    if (this.elapsed >= this.duration) this.state = 'complete'
    const second = Math.floor(this.elapsed)
    if (this.remaining && this.remaining <= 3 && second !== this.cueAt) {
      this.cueAt = second
      return true
    }
    return false
  }
}
