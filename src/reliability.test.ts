import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Session } from './session'
import { createMockBike } from './transport/mock'
import { RideScreen } from './transport/screen'
import { checkpoint, forget, recover, unfinished } from './recovery'

beforeEach(()=>{
  vi.useFakeTimers()
  vi.stubGlobal('document',{hidden:false})
})
afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals() })

it('recovers a paused recording including previous pauses and power gaps without counting downtime',async()=>{
  const storage:Record<string,string> = {}
  vi.stubGlobal('localStorage',Object.assign(storage,{
    setItem:(key:string,value:string)=>storage[key]=value,
    getItem:(key:string)=>storage[key],
    removeItem:(key:string)=>delete storage[key]
  }))
  const original = new Session()
  await original.connect('powermeter')
  await original.connect('heart')
  await vi.advanceTimersByTimeAsync(750)
  original.startRecording(230)
  await vi.advanceTimersByTimeAsync(31500)
  original.pauseRecording()
  await vi.advanceTimersByTimeAsync(4000)
  original.resumeRecording()
  await vi.advanceTimersByTimeAsync(3500)
  original.drop('powermeter')
  await vi.advanceTimersByTimeAsync(2000)
  checkpoint(original)
  const id = original.checkpoint()!.startedAt
  expect(unfinished()).toContain(id)
  const previous = original.recordingSummary()
  await vi.advanceTimersByTimeAsync(60000)
  const s = new Session()
  s.simulated = false
  recover(s,id)
  expect(s.recordingSummary()).toEqual(previous)
  expect(s.ride.ftp).toBe(230)
  expect(s.simulated).toBe(true)
  expect(s.ride.paused).toBe(true)
  expect(s.control).toBe(false)
  expect(s.slots).toEqual({})
  await vi.advanceTimersByTimeAsync(5000)
  s.resumeRecording()
  await s.connect('powermeter')
  await vi.advanceTimersByTimeAsync(1500)
  const activity = s.finishRecording()!
  expect(activity.durationMs).toBe(38500)
  expect(activity.wallMs).toBe(107500)
  expect(activity.pauses).toEqual([{start:31500,end:35500},{start:41000,end:106000}])
  expect(activity.samples.some(p=>p.watts===null)).toBe(true)
  forget(id)
  expect(unfinished()).toEqual([])
})

it.each(['powermeter','trainer','heart'] as const)('reconnects %s without restarting stopped ERG',async role=>{
  const s = new Session()
  for (const device of ['powermeter','trainer','heart'] as const) await s.connect(device)
  await vi.advanceTimersByTimeAsync(1500)
  s.startRecording()
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  s.drop(role,true,true)
  expect(s.slots[role]?.retry).toBe(1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(s.slots[role]?.ready).toBe(true)
  expect(s.ride.active).toBe(true)
  expect(s.control).toBe(role==='heart')
  expect(s.fresh()).toBe(true)
  expect(s.bpm).toBeDefined()
  expect(s.logs.filter(l=>l.includes('FTMS TX 0'))).toHaveLength(1)
  s.drop(role)
  await vi.advanceTimersByTimeAsync(35000)
  expect(s.slots[role]).toBeUndefined()
})

it('bounds retries and cancels scheduled reconnects',async()=>{
  const bike = createMockBike()
  const retry = vi.fn(async()=>{throw Error('offline')})
  const s = new Session(async(service,lost)=>({...await bike(service,lost),reconnect:retry}))
  await s.connect('heart')
  s.drop('heart',true)
  await vi.advanceTimersByTimeAsync(32000)
  expect(retry).toHaveBeenCalledTimes(5)
  expect(s.slots.heart).toBeUndefined()
  await s.connect('heart')
  s.drop('heart',true)
  s.drop('heart')
  await vi.advanceTimersByTimeAsync(32000)
  expect(retry).toHaveBeenCalledTimes(5)
})

it('releases the wake lock on hide and reacquires on return',async()=>{
  const release = vi.fn(async()=>{})
  const request = vi.fn(async()=>({release,addEventListener:vi.fn()}))
  vi.stubGlobal('navigator',{wakeLock:{request}})
  const screen = new RideScreen(vi.fn())
  await screen.update(true)
  await screen.update(true)
  vi.stubGlobal('document',{hidden:true})
  await screen.update(true)
  expect(release).toHaveBeenCalledTimes(1)
  vi.stubGlobal('document',{hidden:false})
  await screen.update(true)
  await screen.update(false)
  expect(request).toHaveBeenCalledTimes(2)
  expect(release).toHaveBeenCalledTimes(2)
})

it('releases a pending lock if the ride ends before it resolves',async()=>{
  const release = vi.fn(async()=>{})
  vi.stubGlobal('navigator',{wakeLock:{request:async()=>({release})}})
  const screen = new RideScreen(vi.fn())
  const pending = screen.update(true)
  await screen.update(false)
  await pending
  expect(release).toHaveBeenCalledOnce()
})
