export type Crank = { turns: number; ticks: number }
export type Power = { watts: number; crank?: Crank }

export function power(v: DataView): Power {
  const flags = v.getUint16(0, true)
  const watts = v.getInt16(2, true)
  let i = 4
  if (flags & 1) i++
  if (flags & 4) i += 2
  if (flags & 16) i += 6
  let crank
  if (flags & 32) {
    crank = { turns: v.getUint16(i, true), ticks: v.getUint16(i + 2, true) }
    i += 4
  }
  for (const [bit, size] of [[6,4],[7,4],[8,3],[9,2],[10,2],[11,2]]) {
    if (flags & (1 << bit)) i += size
  }
  if (i > v.byteLength) throw Error('Truncated power measurement')
  return { watts, crank }
}

export function cadence(a: Crank, b: Crank) {
  const turns = (b.turns - a.turns) & 65535
  const ticks = (b.ticks - a.ticks) & 65535
  const rpm = 60 * 1024 * turns / ticks
  return rpm > 0 && rpm <= 250 ? rpm : undefined
}

export function heart(v: DataView) {
  const flags = v.getUint8(0)
  const bpm = flags & 1 ? v.getUint16(1, true) : v.getUint8(1)
  const rest = v.byteLength - (flags & 1 ? 3 : 2) - (flags & 8 ? 2 : 0)
  if (flags & 16 ? rest < 2 || rest % 2 : rest !== 0) throw Error('Invalid HR length')
  return (flags & 6) === 4 ? undefined : bpm
}

export type Range = { min: number; max: number; step: number }

export function features(v: DataView) {
  const machine = v.getUint32(0, true)
  const targets = v.getUint32(4, true)
  return { machine, targets, power: !!(targets & 8), resistance: !!(targets & 4) }
}

export const request = () => Uint8Array.of(0)
export const start = () => Uint8Array.of(7)
export const stop = () => Uint8Array.of(8, 1)
export function response(v: DataView, opcode: number) {
  if (v.byteLength < 3 || v.getUint8(0) !== 128 || v.getUint8(1) !== opcode)
    throw Error('Unexpected FTMS indication')
  // ZPro pads the three-byte control result to 16 bytes with zeros.
  for (let i = 3; i < v.byteLength; i++) {
    if (v.getUint8(i) !== 0) throw Error('Unexpected FTMS response data')
  }
  const result = v.getUint8(2)
  if (result !== 1) throw Error(['Reserved','Success','Unsupported opcode',
    'Invalid parameter','Operation failed','Control denied'][result] ?? 'Unknown result')
}
