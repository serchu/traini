import { expect, it } from 'vitest'
import { resistanceRange, resistance, ResistanceLoop } from './resistance'
const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer)

it('keeps signed resistance units, step alignment and little endian bytes', () => {
  const range = resistanceRange(view(246,255,45,1,10,0))
  expect(range).toEqual({min:-10,max:300,step:10})
  expect([...resistance(-10,range)]).toEqual([4,246,255])
  expect([...resistance(300,range)]).toEqual([4,44,1])
  for (const x of [-20,5,310,NaN]) expect(() => resistance(x,range)).toThrow()
  expect(() => resistanceRange(view(0,0,10,0,0,0))).toThrow()
})

it('supports watts without cadence and stops increasing when power does not respond', () => {
  const loop = new ResistanceLoop()
  const range = {min:0,max:100,step:1}
  loop.settle(0)
  let level = 0
  for (let t=1000;t<=15000;t+=1000) {
    const next = loop.update(t,200,100,undefined,level,range)
    if (next !== undefined) {
      level = next
      loop.settle(t)
    }
  }
  expect(level).toBe(15)
  expect(loop.status).toContain('no power increase')
  expect(loop.update(16000,200,0,undefined,level,range)).toBeUndefined()
  expect(loop.update(17000,200,100,30,level,range)).toBeUndefined()
})

it('allows just one fresh step after a flat response and never carries approval through coasting', () => {
  const loop = new ResistanceLoop()
  const range = {min:0,max:200,step:1}
  loop.settle(0)
  let level = 0
  function sample(t:number, watts=140) {
    const next = loop.update(t,290,watts,80,level,range)
    if (next !== undefined) {
      level = next
      loop.settle(t)
    }
  }
  for (let t=1000;t<=12000;t+=1000) sample(t)
  expect(loop.held).toBe(true)
  expect(level).toBe(30)
  loop.allowStep(12000)
  for (let t=13000;t<=18000;t+=1000) sample(t)
  expect(level).toBe(40)
  expect(loop.held).toBe(true)
  loop.allowStep(18000)
  sample(19000,0)
  for (let t=20000;t<=25000;t+=1000) sample(t)
  expect(level).toBe(40)
})

it('allows unloading at low cadence but blocks loading', () => {
  const range = {min:0,max:200,step:1}
  for (const goal of [100,250]) {
    const loop = new ResistanceLoop()
    loop.settle(0)
    for (let t=1000;t<=3000;t+=1000) {
      const next = loop.update(t,goal,200,35,100,range)
      expect(next).toBe(t===3000 && goal===100 ? 90 : undefined)
    }
  }
})

it('requires a fresh response and minimum wait for faster interval steps', () => {
  const loop = new ResistanceLoop()
  const range = {min:0,max:200,step:1}
  loop.settle(0)
  loop.update(1500,125,125,85,40,range)
  expect(loop.update(3000,250,125,85,40,range)).toBe(50)
  loop.settle(3000)
  expect(loop.update(3600,250,140,85,50,range)).toBeUndefined()
  expect(loop.update(3750,250,125,85,50,range)).toBeUndefined()
  expect(loop.update(4000,250,140,85,50,range)).toBe(60)
  loop.settle(4000)
  expect(loop.update(4750,250,155,30,60,range)).toBeUndefined()
  expect(loop.update(5500,250,160,85,60,range)).toBeUndefined()
})

it('allows time for brake lag and retains the hold when an interval gets no response', () => {
  const loop = new ResistanceLoop()
  const range = {min:0,max:200,step:1}
  loop.settle(0)
  let level = 50
  for (let t=750; t<=12000; t+=750) {
    const next = loop.update(t,250,125,85,level,range)
    if (next !== undefined) {
      expect(t % 3000).toBe(0)
      level = next
      loop.settle(t)
    }
  }
  expect(level).toBe(80)
  expect(loop.held).toBe(true)
  expect(loop.update(12750,250,200,85,80,range)).toBeUndefined()
  expect(loop.update(13500,250,200,85,80,range)).toBe(90)
  loop.settle(13500)
  expect(loop.update(14250,250,230,85,90,range)).toBeUndefined()
})

it('tracks live meter changes without a new target and filters single-sample spikes', () => {
  const loop = new ResistanceLoop()
  const range = {min:0,max:200,step:1}
  loop.settle(0)
  const meter = (time:number, watts:number) => loop.update(time,200,watts,85,80,range)
  for (let t=750; t<=3000; t+=750) expect(meter(t,200)).toBeUndefined()
  expect(meter(3750,155)).toBeUndefined()
  expect(meter(4500,200)).toBeUndefined()
  expect(meter(5250,160)).toBeUndefined()
  expect(meter(6000,165)).toBeGreaterThan(80)
  loop.settle(6000)
  expect(meter(6750,175)).toBeGreaterThan(80)
  loop.settle(6750)
  for (let t=7500;t<=9750;t+=750) expect(meter(t,200)).toBeUndefined()
  expect(meter(10500,245)).toBeUndefined()
  expect(meter(11250,240)).toBeLessThan(80)
})
