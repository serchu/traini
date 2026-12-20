import { Decoder, Stream } from '@garmin/fitsdk'
import { expect, it } from 'vitest'
import type { Activity } from '../session'
import { encodeFit } from './fit'

const activity:Activity = {
  startedAt:'2026-12-19T10:00:00Z',simulated:true,
  durationMs:60000,wallMs:70000,pauses:[{start:30000,end:40000}],
  ftp:250,averageWatts:200,averageBpm:145,normalizedWatts:200,intensityFactor:0.8,tss:1.067,joules:12000,
  samples:Array.from({length:60},(_,i)=>({
    elapsedMs:i*1000,wallMs:i*1000+(i>=30?10000:0),watts:200,bpm:145,rpm:85
  }))
}

function decode(a:Activity) {
  const decoder = new Decoder(Stream.fromByteArray(encodeFit(a)))
  expect(decoder.checkIntegrity()).toBe(true)
  const {messages,errors} = decoder.read()
  expect(errors).toEqual([])
  return messages
}

it('decodes an indoor cycling activity with an independent Garmin FIT reader',()=>{
  const m = decode(activity)
  expect(m.fileIdMesgs?.[0]).toMatchObject({type:'activity',timeCreated:new Date(activity.startedAt)})
  expect(m.recordMesgs).toHaveLength(60)
  expect(m.recordMesgs?.[30]).toMatchObject({timestamp:new Date('2026-12-19T10:00:40Z'),power:200,heartRate:145,cadence:85})
  expect(m.eventMesgs?.map(e=>e.eventType)).toEqual(['start','stopAll','start','stopAll'])
  expect(m.lapMesgs?.[0]).toMatchObject({avgPower:200,avgHeartRate:145,totalTimerTime:60,sport:'cycling'})
  expect(m.sessionMesgs?.[0]).toMatchObject({
    sport:'cycling',subSport:'indoorCycling',totalElapsedTime:70,totalTimerTime:60,
    thresholdPower:250,normalizedPower:200,avgPower:200,avgHeartRate:145,intensityFactor:0.8,trainingStressScore:1.1,totalWork:12000
  })
  expect(m.activityMesgs?.[0]).toMatchObject({numSessions:1,totalTimerTime:60})
})

it('omits missing power and optional metrics',()=>{
  const m = decode({...activity,ftp:undefined,tss:undefined,intensityFactor:undefined,
    normalizedWatts:undefined,averageBpm:undefined,samples:[
      {elapsedMs:0,wallMs:0,watts:123},{elapsedMs:2000,wallMs:2000,watts:null},
      {elapsedMs:5000,wallMs:5000,watts:0}
    ]})
  expect(m.recordMesgs?.map(r=>r.power)).toEqual([123,0])
  expect(m.recordMesgs?.[0].heartRate).toBeUndefined()
  expect(m.sessionMesgs?.[0].intensityFactor).toBeUndefined()
})

it('round trips a paused mock recording through Garmin without trainer power',async()=>{
  const {vi} = await import('vitest')
  const {Session} = await import('../session')
  vi.useFakeTimers()
  try {
    const s = new Session()
    await s.connect('powermeter')
    await vi.advanceTimersByTimeAsync(750)
    s.startRecording(215)
    await vi.advanceTimersByTimeAsync(31500)
    s.pauseRecording()
    await vi.advanceTimersByTimeAsync(10000)
    s.resumeRecording()
    await vi.advanceTimersByTimeAsync(4500)
    s.pauseRecording()
    await vi.advanceTimersByTimeAsync(2000)
    const a = s.finishRecording()!
    const m = decode(a)
    expect(m.sessionMesgs?.[0]).toMatchObject({totalTimerTime:36,totalElapsedTime:46,
      thresholdPower:215,normalizedPower:a.normalizedWatts,avgPower:a.averageWatts})
    expect(m.recordMesgs?.[0].power).toBe(a.samples[0].watts)
    expect(m.eventMesgs?.map(e=>e.eventType)).toEqual(['start','stopAll','start','stopAll'])
  } finally { vi.useRealTimers() }
})
