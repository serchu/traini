import { afterEach, expect, it, vi } from 'vitest'
import { CalibrationProfile } from './calibrationProfile'
import { Calibration } from './domain/calibration'
import { Session } from './session'

const range = {min:50,max:300,step:5}
const point = {goal:150,command:100,rpm:80,at:100}
function storage() {
  const values = new Map<string,string>()
  vi.stubGlobal('localStorage',{
    getItem:(key:string)=>values.get(key) ?? null,
    setItem:(key:string,value:string)=>values.set(key,value),
    removeItem:(key:string)=>values.delete(key)
  })
  return values
}
afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals() })

it('ignores malformed, off-grid, out-of-bounds, future and expired observations',()=>{
  const data = [null,{},...[105.5,101,70,200].map(command=>({...point,command})),
    {...point,at:101},{...point,rpm:'80'},point]
  const c = new Calibration(range,data,100)
  expect(c.points).toEqual([point])
  expect(c.estimate(165,84,100)).toBeCloseTo(110)
  expect(c.estimate(150,undefined,100)).toBeUndefined()
  expect(c.estimate(150,86,100)).toBeUndefined()
  expect(c.estimate(250,80,100)).toBeUndefined()
  expect(c.estimate(150,80,31*86400000)).toBeUndefined()
  expect(new Calibration(range,[{...point,command:160}],100).estimate(150,80,100)).toBe(150)
})

it('requires continuous steady cadence and replaces conflicting calibration',()=>{
  const c = new Calibration(range,[point],100)
  for(let i=0;i<6;i++) c.observe(i*1000,100,150,140,80)
  c.observe(6000,100,150,140,90)
  c.observe(7000,100,150,140,undefined)
  c.observe(8000,100,150,140,80)
  for(let i=11;i<17;i++) expect(c.observe(i*1000,100,150,140,80)).toBeUndefined()
  expect(c.points).toEqual([point])
  expect(c.observe(17000,100,150,140,80)).toBe('changed')
  expect(c.points[0].command).toBe(140)
})

it('isolates trainer, meter, command grid and simulation',()=>{
  storage()
  const profile = new CalibrationProfile(range,'bike','meter',false)
  profile.model.points.push({...point,at:Date.now()})
  profile.save()
  expect(new CalibrationProfile(range,'bike','meter',false).model.points).toHaveLength(1)
  for (const other of [new CalibrationProfile(range,'bike','meter',true),
    new CalibrationProfile(range,'other','meter',false),
    new CalibrationProfile(range,'bike','other',false),
    new CalibrationProfile({...range,step:1},'bike','meter',false)])
    expect(other.model.points).toHaveLength(0)
})

it('learns from the mock meter, reuses after reload and resets only while stopped',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('document',{hidden:false})
  const values = storage()
  async function pair(){
    const s = new Session()
    await s.connect('powermeter')
    await s.connect('trainer')
    await vi.advanceTimersByTimeAsync(1500)
    return s
  }
  const first = await pair()
  first.selectTarget(150)
  await vi.advanceTimersByTimeAsync(30000)
  const learned = first.appliedWatts
  expect(learned).toBe(100)
  expect(values.size).toBe(1)
  first.resetProfile()
  expect(values.size).toBe(1)
  first.halt()
  await vi.advanceTimersByTimeAsync(0)
  first.drop('trainer')
  first.drop('powermeter')
  const second = await pair()
  expect(second.desired).toBeUndefined()
  second.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  expect(second.appliedWatts).toBe(learned)
  expect(second.watts).not.toBe(learned)
  second.halt()
  await vi.advanceTimersByTimeAsync(0)
  second.resetProfile()
  expect(values.size).toBe(0)
  second.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  expect(second.appliedWatts).toBe(150)
})

it('keeps learning in memory when the browser blocks storage',()=>{
  vi.stubGlobal('localStorage',undefined)
  const profile = new CalibrationProfile(range,'bike','meter',false)
  expect(profile.persistent).toBe(false)
  profile.model.points.push(point)
  profile.save()
  expect(profile.model.estimate(150,80,100)).toBe(100)
  profile.reset()
  expect(profile.model.points).toHaveLength(0)
})
