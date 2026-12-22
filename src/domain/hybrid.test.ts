import { expect, it } from 'vitest'
import { HybridErg, powerRange, targetPower } from './hybrid'

const range = {min:50,max:300,step:5}
const view = (...bytes:number[]) => new DataView(Uint8Array.from(bytes).buffer)

it('aligns the advertised range and encodes signed little endian FTMS target watts', () => {
  const limits = powerRange(view(2,0,0,2,5,0))
  expect(limits).toEqual({min:52,max:297,step:5})
  expect([...targetPower(292,limits)]).toEqual([5,36,1])
  for (const w of [50,61,300,NaN]) expect(() => targetPower(w,limits)).toThrow()
  expect(() => powerRange(view(0,0,44,1,0,0))).toThrow()
  expect(() => powerRange(view(0,0,40,0,1,0))).toThrow()
})

it('allows large downward corrections and learns a stable meter-to-command ratio', () => {
  const loop = new HybridErg(range)
  let cmd = loop.select(0,150)
  for (let now=500;now<=15000;now+=500) {
    const next = loop.update(now,150,cmd*1.5,85,cmd)
    if (next === undefined) continue
    expect(cmd-next).toBeLessThanOrEqual(25)
    cmd = next
    loop.settle(now)
  }
  expect(cmd).toBe(100)
  expect(loop.select(16000,250)).toBe(165)
  expect(loop.select(17000,150)).toBe(100)
  expect(loop.select(700000,250)).toBe(250)
})

it('inhibits increases with coasting, low cadence, gaps and large shortfalls', () => {
  for (const [watts,rpm] of [[0,80],[150,40],[90,80]]) {
    const loop = new HybridErg(range)
    loop.select(0,200)
    for (let n=1;n<10;n++) expect(loop.update(n*1000,200,watts,rpm,200)).toBeUndefined()
  }
  const loop = new HybridErg(range)
  loop.select(0,200)
  loop.update(500,200,180,80,200)
  expect(loop.update(3000,200,180,80,200)).toBeUndefined()
})

it('holds after three unanswered increases and never winds up', () => {
  const loop = new HybridErg(range)
  let command = loop.select(0,200)
  for (let t=500;t<20000;t+=500) {
    const next = loop.update(t,200,160,80,command)
    if (next !== undefined) {
      expect(next-command).toBe(5)
      command = next
      loop.settle(t)
    }
  }
  expect(command).toBe(215)
  expect(loop.status).toContain('no power increase')
})

it('bounds profile estimates, aligns them to the grid and prefers recent live learning',()=>{
  const loop = new HybridErg(range)
  expect(loop.select(0,150,240)).toBe(150)
  expect(loop.select(0,150,10)).toBe(75)
  expect(loop.select(0,150,102)).toBe(100)
  for(let t=0;t<=5000;t+=500) loop.update(t,150,150,85,110)
  expect(loop.select(6000,150,100)).toBe(110)
})
