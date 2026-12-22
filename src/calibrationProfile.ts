import { Calibration } from './domain/calibration'
import type { Range } from './domain/protocol'

export class CalibrationProfile {
  readonly model:Calibration
  persistent = true
  shifted = false
  private key:string

  constructor(range:Range, trainer:string, meter:string, simulated:boolean) {
    this.key = 'traini.calibration.v1.'+JSON.stringify([
      simulated?'mock':'bluetooth',trainer,meter,range.min,range.max,range.step
    ])
    let data:unknown
    try { data = JSON.parse(localStorage.getItem(this.key) ?? '[]') }
    catch { this.persistent = false }
    this.model = new Calibration(range,data,Date.now())
  }

  save() {
    try {
      if (this.model.points.length) localStorage.setItem(this.key,JSON.stringify(this.model.points))
      else localStorage.removeItem(this.key)
      this.persistent = true
    } catch { this.persistent = false }
  }

  reset() {
    this.shifted = false
    this.model.interrupt()
    this.model.points = []
    this.save()
  }
}
