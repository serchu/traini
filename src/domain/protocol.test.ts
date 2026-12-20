import { it, expect } from 'vitest'
import { power, heart, cadence, features, request, start, stop, response } from './protocol'

const v = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer)

it('decodes signed instantaneous watts without crank data', () => {
  expect(power(v(0,0,254,255)).watts).toBe(-2)
  expect(power(v(0,0,0,0)).crank).toBe(undefined)
})
it('skips balance, torque and wheel fields before crank data', () => {
  expect(power(v(53,0,44,1,50,1,2,1,2,3,4,5,6,2,1,0,4)))
    .toEqual({ watts: 300, crank: { turns: 258, ticks: 1024 } })
})
it('rejects truncated mandatory and optional fields', () => {
  expect(() => power(v(0,0,1))).toThrow()
  expect(() => power(v(32,0,1,0,0))).toThrow()
  expect(() => power(v(0,8,1,0))).toThrow()
  expect(() => heart(v(1,1))).toThrow()
  expect(() => heart(v(16,90,1))).toThrow()
})
it('handles both 16-bit rollovers and duplicate events', () => {
  const a = { turns: 65535, ticks: 65000 }
  expect(cadence(a,{ turns: 0, ticks: 488 })).toBe(60)
  expect(cadence(a,a)).toBe(undefined)
})
it('reads HR width, optional energy and RR, and contact status', () => {
  expect(heart(v(0,123))).toBe(123)
  expect(heart(v(25,1,1,0,0,1,2))).toBe(257)
  expect(heart(v(4,123))).toBe(undefined)
})
it('distinguishes target power and resistance support', () => {
  expect(features(v(4,0,0,0,8,0,0,0))).toMatchObject({power:true,resistance:false})
  expect(features(v(0,0,0,0,12,224,0,0))).toMatchObject({power:true,resistance:true})
})
it('encodes FTMS control, start and stop', () => {
  expect([...request()]).toEqual([0])
  expect([...start()]).toEqual([7])
  response(v(128,7,1),7)
  expect([...stop()]).toEqual([8,1])
})
it('requires a matching positive indication', () => {
  response(v(128,5,1),5)
  for (const packet of [v(128,0,1),v(128,5,5),v(0,5,1),v(128,5)])
    expect(() => response(packet,5)).toThrow()
})
it('matches SIG CPP.TS.p13 crank rollover rows 2–3', () => {
  expect(Math.round(cadence({ turns:65535, ticks:9982 }, { turns:1, ticks:11348 })!)).toBe(90)
})

it('accepts the ZPro control reply and requires valid padding, echo and result', () => {
  response(v(128,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0), 0)
  const padding = Array(13).fill(0)
  for (const op of [0,4,5,7,8]) {
    response(v(128,op,1,...padding),op)
    expect(() => response(v(128,op,5,...padding),op)).toThrow('Control denied')
    expect(() => response(v(128,op,1,...padding),op+1)).toThrow()
    expect(() => response(v(128,op,1,0,0,2),op)).toThrow()
  }
})
