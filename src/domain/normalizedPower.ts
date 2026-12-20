// Integrate irregular meter notifications into one-second mean power samples.
export class NormalizedPower {
  private window: number[] = []
  private partialMs = 0
  private energy = 0
  private fourthSum = 0
  private count = 0

  gap() {
    this.window = []
    this.partialMs = this.energy = 0
  }

  add(ms: number, watts: number) {
    while (ms > 0) {
      const dt = Math.min(ms, 1000-this.partialMs)
      this.energy += dt * Math.max(0, watts)
      this.partialMs += dt
      ms -= dt
      if (this.partialMs < 1000) break
      this.window.push(this.energy/1000)
      this.partialMs = this.energy = 0
      if (this.window.length === 30) {
        this.fourthSum += (this.window.reduce((a,b)=>a+b,0)/30) ** 4
        this.count++
        this.window.shift()
      }
    }
  }

  // Include the current held sample without counting it again on the next render.
  preview(ms: number, watts: number) {
    const copy = Object.assign(new NormalizedPower(),this)
    copy.window = this.window.slice()
    copy.add(ms,watts)
    return copy.count ? Math.round((copy.fourthSum/copy.count) ** 0.25) : undefined
  }
}
