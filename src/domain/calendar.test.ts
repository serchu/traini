import { afterEach, expect, it, vi } from 'vitest'
import { parseCalendar } from './calendar'
import { Workout } from './workout'
import { loadCalendar, syncCalendar } from '../transport/intervals'
import { Session } from '../session'

const today = new Date(2026,11,19,23,45)
const ramp = {warmup:true,ramp:true,duration:20,power:{units:'%ftp',start:40,end:60},_power:{start:100,end:150,value:125}}
const effort = {text:'Tempo',duration:30,_power:{value:200}}
const rest = {duration:10,power:{units:'watts',start:80,end:100}}
const ride = {id:12,start_date_local:'2026-12-19T23:59:00',category:'WORKOUT',type:'Ride',name:'Session',
  workout_doc:{steps:[ramp,{reps:2,steps:[effort,rest]}]}}
const grid = {min:50,max:300,step:5}
afterEach(()=>{ vi.unstubAllGlobals(); vi.useRealTimers() })

it('selects local cycling dates, sorts, deduplicates and expands intervals in watts',()=>{
  const result = parseCalendar([{...ride,id:13,type:'VirtualRide',start_date_local:'2027-01-01'},
    {...ride,id:14,type:'Run'},{...ride,id:15,start_date_local:'2027-01-02'},ride,ride],today)
  expect(result.plans.map(p=>p.id)).toEqual(['12','13'])
  const w = new Workout(result.plans[0],320)
  expect(w.steps.map(b=>b.from)).toEqual([100,200,90,200,90])
  expect(w.duration).toBe(100)
  w.advance(0)
  w.advance(10000)
  expect(w.target(grid)).toBe(125)
  w.offsetWatts = 5
  w.advance(20000)
  expect(w.target(grid)).toBe(205)
})

it('uses the calendar FTP when only percentages are present',()=>{
  const {plans} = parseCalendar([{...ride,workout_doc:{ftp:250,steps:[{...ramp,_power:undefined}]}}],today)
  expect(plans[0].blocks[0]).toMatchObject({from:100,to:150})
})

it.each([{duration:60,hr:{value:150}},{...rest,until_lap_press:true},{...rest,freeride:true},
  {...rest,duration:-1},{reps:5000,steps:[rest]},{...ramp,_power:{start:100}}])(
  'rejects the entire workout on unsupported steps',step=>{
    expect(parseCalendar([{...ride,workout_doc:{steps:[ramp,step]}}],today)).toMatchObject({plans:[],skipped:1})
  })

it('authenticates a read-only request and runs the cached result with no network',async()=>{
  const get = vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>[ride]})
  vi.stubGlobal('fetch',get)
  const data = await syncCalendar('test-token',new AbortController().signal,today)
  const [url,options] = get.mock.calls[0]
  expect(url).toBe('https://intervals.icu/api/v1/athlete/0/events?category=WORKOUT&resolve=true&oldest=2026-12-19&newest=2027-01-01')
  expect(options.headers.Authorization).toBe('Basic '+btoa('API_KEY:test-token'))
  expect(options).toMatchObject({cache:'no-store',redirect:'error',credentials:'omit'})
  expect(JSON.stringify(data)).not.toContain('test-token')
  vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify(data)})
  vi.stubGlobal('document',{hidden:false})
  vi.useFakeTimers()
  const s = new Session()
  await s.connect('powermeter')
  await s.connect('trainer')
  await vi.advanceTimersByTimeAsync(750)
  s.workout = new Workout(loadCalendar()!.plans[0],180)
  expect(s.control).toBe(false)
  s.startWorkout()
  setInterval(()=>{s.tick();s.updateWorkout()},250)
  await vi.advanceTimersByTimeAsync(20250)
  expect(s.desired).toBe(200)
  await vi.advanceTimersByTimeAsync(80000)
  expect(s.workout.state).toBe('complete')
  expect(s.control).toBe(false)
  expect(get).toHaveBeenCalledTimes(1)
})

it('rejects denied requests and ignores corrupted browser cache',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:401}))
  await expect(syncCalendar('example',new AbortController().signal)).rejects.toThrow('calendar access')
  vi.stubGlobal('localStorage',{getItem:()=>'{invalid'})
  expect(loadCalendar()).toBeUndefined()
})
