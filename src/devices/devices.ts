import { powerRange } from '../domain/hybrid'
import { resistanceRange } from '../domain/resistance'
import type { Link } from '../transport/link'
import { features, response, power, heart } from '../domain/protocol'

export const services = { trainer: 0x1826, powermeter: 0x1818, heart: 0x180d }
export type Role = keyof typeof services
export const powermeter = (link: Link, sample: (p: ReturnType<typeof power>) => void) =>
  link.subscribe(0x2a63, v => sample(power(v)))
export const monitor = (link: Link, sample: (bpm?: number) => void) =>
  link.subscribe(0x2a37, v => sample(heart(v)))

const point = 0x2ad9
export class Trainer {
  private pending?: (v?: DataView) => void
  constructor(private link: Link, private log: (msg: string) => void) {}

  async discover() {
    const f = features(await this.link.read(0x2acc))
    this.log('FTMS machine 0x' + f.machine.toString(16) + ', targets 0x' + f.targets.toString(16))
    let power, levels
    if (f.power) {
      try {
        power = powerRange(await this.link.read(0x2ad8))
        this.log('FTMS command range ' + JSON.stringify(power))
      } catch (e) { this.log('Watt commands unavailable · ' + e) }
    }
    if (f.resistance) {
      try {
        levels = resistanceRange(await this.link.read(0x2ad6))
        this.log('FTMS resistance range ' + JSON.stringify(levels))
      } catch (e) { this.log('Resistance unavailable · ' + e) }
    }
    if (!levels && !power) {
      this.log('ERG unavailable · no usable control range')
      return {}
    }
    await this.link.subscribe(point, v => {
      if (this.pending) this.pending(v)
      else this.log('Unsolicited FTMS indication')
    })
    // Machine Status is optional diagnostic evidence, never measured power.
    try {
      await this.link.subscribe(0x2ada, v => {
        if (!v.byteLength) return
        const event = v.getUint8(0)
        if (event === 8 && v.byteLength >= 3)
          this.log('FTMS status · target ' + v.getInt16(1,true) + ' W')
        if (event === 7 && v.byteLength >= 2)
          this.log('FTMS status · resistance raw ' + (v.byteLength === 2 ? v.getUint8(1) : v.getInt16(1,true)))
      })
    } catch (e) { this.log('FTMS status unavailable · ' + e) }
    return { levels, power }
  }

  cancel() { this.pending?.() }

  async send(bytes: Uint8Array, timeoutMs = 3500) {
    if (this.pending) throw Error('Procedure in progress')
    this.log('FTMS TX ' + [...bytes].join(' '))
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('FTMS timeout')), timeoutMs)
        let written = false, indicated = false
        const finish = () => {
          if (written && indicated) { clearTimeout(timer); resolve() }
        }
        const fail = (error: unknown) => { clearTimeout(timer); reject(error) }
        this.pending = v => {
          try {
            if (!v) throw Error('Disconnected')
            this.log('FTMS RX ' + [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)].join(' '))
            // A delayed minimum-resistance reply cannot confirm or reject Stop.
            if (bytes[0] === 8 && v.byteLength >= 2 && v.getUint8(0) === 128 && v.getUint8(1) === 4) return
            response(v, bytes[0])
            indicated = true
            finish()
          } catch (e) { fail(e) }
        }
        this.link.write(point, bytes).then(() => { written = true; finish() }, fail)
      })
    } finally { this.pending = undefined }
  }
}
