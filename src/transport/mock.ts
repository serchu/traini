import type { Connect } from './link'
const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer)

// One simulated bike per session. Only the mock pedal service emits watts.
export function createMockBike(support: 'both' | 'power' | 'resistance' = 'both', meterRatio = 1.5): Connect {
  let load: number | undefined
  let native = false
  return async service => {
    let timer: ReturnType<typeof setInterval> | undefined
    let reply: ((v: DataView) => void) | undefined
    let status: ((v: DataView) => void) | undefined
    let controlled = false, started = false
    let count = 0
    let effort = 165
    return {
      id: "mock-"+service,
      name: service === 0x1826 ? 'Mock ZPro' : service === 0x1818 ? 'Mock Powermeter' : 'Mock HR',
      async read(id) { return id === 0x2acc ? view(0,0,0,0,support === 'both' ? 12 : support === 'power' ? 8 : 4,0,0,0) : id === 0x2ad6 ? view(0,0,200,0,1,0) : view(0,0,232,3,5,0) },
      async subscribe(id, receive) {
        if (id === 0x2ada) { status = receive; return }
        if (id === 0x2ad9) { reply = receive; return }
        timer = setInterval(() => {
          count++
          const wave = Math.sin(count / 4)
          if (id === 0x2a37) { receive(view(0, 130 + Math.round(6 * wave))); return }
          // Simulate an under-reading trainer with an independent CPS stream.
          if (load === undefined) effort = 165 + Math.round(6 * wave)
          else if (native) effort += (load * meterRatio - effort) * 0.8
          else effort += (load - Math.min(10, load * 0.1) - effort) / 2
          const watts = Math.round(effort + (load === undefined ? 0 : wave))
          receive(view(32,0,watts,watts >> 8,count,count >> 8,0,count * 3))
        }, 750)
      },
      async write(id, bytes) {
        if (id !== 0x2ad9 || !reply) throw Error('Mock control point unavailable')
        const op = bytes[0]
        if (op === 0) controlled = true
        else if (!controlled) return reply(view(128,op,5))
        else if (op === 7 && !started) started = true
        else if (op === 5 && started && support !== 'resistance') {
          native = true
          load = bytes[1] | (bytes[2] << 8)
        }
        else if (op === 4 && started && support !== 'power') {
          native = false
          load = 65 + (bytes[1] | (bytes[2] << 8)) * 2
        }
        else if (op === 8) {
          started = controlled = false
          load = undefined
        } else return reply(view(128,op,4))
        if (op === 4 || op === 5) status?.(view(op + 3, bytes[1], bytes[2]))
        reply(view(128,op,1))
      },
      close() {
        clearInterval(timer)
        if (service === 0x1826) load = undefined
        reply = undefined
      }
    }
  }
}
