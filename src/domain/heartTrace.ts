export class HeartTrace {
  points: {at:number; bpm:number; gap:boolean}[] = []
  private interrupted = true

  breakLine() { this.interrupted = true }

  sample(at: number, bpm: number, windowMs = Infinity) {
    const previous = this.points.at(-1)
    if (!this.interrupted && previous && Math.floor(at/1000) === Math.floor(previous.at/1000)) return
    this.points.push({at,bpm,gap:this.interrupted || !previous || at-previous.at >= 5000})
    this.interrupted = false
    while (this.points.length > 1 && this.points[1].at < at-windowMs) this.points.shift()
  }
}
