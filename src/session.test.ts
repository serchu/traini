import { Workout, library } from './domain/workout'
import { createMockBike } from './transport/mock'
import { Trainer } from './devices/devices'
import { afterEach, expect, it, vi } from 'vitest'
import { Session } from './session'

async function setup(support: 'power' | 'both' | 'resistance' = 'resistance') {
  vi.useFakeTimers()
  vi.stubGlobal('document', { hidden: false })
  const s = new Session(createMockBike(support))
  await s.connect('trainer')
  await s.connect('powermeter')
  await vi.advanceTimersByTimeAsync(750)
  return s
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('requests control once and retains the latest rider goal after rapid taps', async () => {
  const s = await setup()
  s.selectTarget(101)
  s.selectTarget(305)
  expect(s.busy).toBe(false)
  s.selectTarget(100)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.desired).toBe(100)
  s.selectTarget(105)
  s.selectTarget(110)
  s.selectTarget(115)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.desired).toBe(115)
  expect(s.logs.filter(x => x.includes('FTMS TX 0'))).toHaveLength(1)
  expect(s.logs.some(x => x.includes('FTMS TX 5 110'))).toBe(false)
})

it.each(['stop','loss','stale'])('clears waiting adjustments on %s', async reason => {
  const s = await setup()
  s.selectTarget(100)
  await vi.advanceTimersByTimeAsync(0)
  s.selectTarget(105)
  s.selectTarget(110)
  if (reason === 'stop') s.halt()
  if (reason === 'loss') s.drop('powermeter', true)
  if (reason === 'stale') {
    s.slots.powermeter!.paused = true
    vi.advanceTimersByTime(4100)
    s.tick()
  }
  s.selectTarget(120)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.control).toBe(false)
  expect(s.ride.active).toBe(false)
  expect(s.desired).toBeUndefined()
  expect(s.logs.some(x => x.includes('FTMS TX 8 1'))).toBe(true)
  expect(s.logs.some(x => /FTMS TX 5 (110|120)/.test(x))).toBe(false)
})

it('records with just a powermeter and freezes the finished activity', async () => {
  const s = await setup()
  s.drop('trainer')
  s.startRecording()
  await vi.advanceTimersByTimeAsync(1500)
  const result = s.finishRecording()!
  expect(result.durationMs).toBe(1500)
  expect(result.samples).toHaveLength(3)
  expect(result.samples[1].rpm).toBe(80)
  expect(result.simulated).toBe(true)
  await vi.advanceTimersByTimeAsync(1500)
  expect(result.samples).toHaveLength(3)
  expect(s.finishRecording()).toBeUndefined()
})

it('keeps ERG and activity lifetimes independent', async () => {
  const s = await setup()
  s.selectTarget(250)
  await vi.advanceTimersByTimeAsync(750)
  expect(s.ride.active).toBe(false)
  expect(s.live.active).toBe(true)
  s.startRecording()
  s.halt()
  await vi.advanceTimersByTimeAsync(750)
  expect(s.ride.active).toBe(true)
  s.selectTarget(250)
  await vi.advanceTimersByTimeAsync(750)
  const result = s.finishRecording()!
  expect(result.durationMs).toBe(1500)
  expect(result.averageWatts).toBe(141)
  expect(s.desired).toBe(250)
  expect(s.control).toBe(true)
})

it('records gaps on power loss and never fills them with target watts', async () => {
  const s = await setup()
  s.startRecording()
  s.selectTarget(250)
  await vi.advanceTimersByTimeAsync(1000)
  s.drop('powermeter', true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(s.control).toBe(false)
  expect(s.ride.active).toBe(true)
  await s.connect('powermeter')
  await vi.advanceTimersByTimeAsync(750)
  const result = s.finishRecording()!
  expect(result.samples.map(p=>p.watts)).toEqual([166,113,null,166])
  expect(result.averageWatts).toBe(153)
})

it('previews the activity without stopping recording or ERG', async () => {
  const s = await setup()
  s.selectTarget(200)
  s.startRecording()
  expect(s.recordingSummary()).toMatchObject({ bpm: undefined, rpm: undefined, peak: 166 })
  await s.connect('heart')
  await vi.advanceTimersByTimeAsync(1500)
  expect(s.recordingSummary()).toMatchObject({ elapsed: 1500, average: 140, peak: 166, rpm: 80, bpm: 131 })
  expect(s.ride.active).toBe(true)
  await vi.advanceTimersByTimeAsync(750)
  expect(s.recordingSummary().bpm).toBe(132)
  const activity = s.finishRecording()!
  expect(activity.samples.map(p => p.bpm)).toEqual([undefined, undefined, 131, 133])
  expect(activity.durationMs).toBe(2250)
  expect(s.desired).toBe(200)
})

it('freezes the summary through samples and power loss and finishes at the pause instant', async () => {
  const s = await setup()
  s.startRecording()
  await vi.advanceTimersByTimeAsync(1500)
  s.pauseRecording()
  const frozen = s.recordingSummary()
  await vi.advanceTimersByTimeAsync(3000)
  s.drop('powermeter', true)
  expect(s.recordingSummary()).toEqual(frozen)
  const result = s.finishRecording()!
  expect(result.durationMs).toBe(1500)
  expect(result.samples).toHaveLength(3)
  expect(s.ride.paused).toBe(false)
})

it('excludes repeated pauses from time and samples while ERG stays independent', async () => {
  const s = await setup()
  s.selectTarget(200)
  s.startRecording()
  for (let i=0; i<2; i++) {
    await vi.advanceTimersByTimeAsync(750)
    s.pauseRecording()
    await vi.advanceTimersByTimeAsync(3000)
    expect(s.desired).toBe(200)
    expect(s.level).toBeGreaterThan(0)
    s.resumeRecording()
  }
  await vi.advanceTimersByTimeAsync(750)
  const result = s.finishRecording()!
  expect(result.durationMs).toBe(2250)
  expect(result.samples.map(p=>p.elapsedMs)).toEqual([0,750,1500,2250])
})

it('prioritizes Stop over a pending rider change while a correction is in flight', async () => {
  const s = await setup()
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(0)
  let release!: () => void
  const spy = vi.spyOn(Trainer.prototype,'send').mockImplementationOnce(() =>
    new Promise<void>(resolve => { release = resolve }))
  try {
    await vi.advanceTimersByTimeAsync(6000)
    expect(s.busy).toBe(true)
    s.selectTarget(210)
    s.halt()
    release()
    await vi.advanceTimersByTimeAsync(8000)
    expect(spy.mock.calls.map(([packet]) => [...packet])).toEqual([[4,expect.any(Number),0],[4,0,0],[8,1]])
    expect(s.control).toBe(false)
    expect(s.desired).toBeUndefined()
  } finally { spy.mockRestore() }
})

it('stops after missing meter data and never restarts from resumed samples', async () => {
  const s = await setup()
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(6000)
  s.slots.powermeter!.paused = true
  await vi.advanceTimersByTimeAsync(4100)
  s.tick()
  s.slots.powermeter!.paused = false
  await vi.advanceTimersByTimeAsync(8000)
  expect(s.control).toBe(false)
  expect(s.desired).toBeUndefined()
  expect(s.level).toBeUndefined()
})

it('runs hybrid ERG on a watt-only trainer while recording external readings', async () => {
  const s = await setup('power')
  s.selectTarget(150)
  s.startRecording()
  await vi.advanceTimersByTimeAsync(15000)
  expect(s.control).toBe(true)
  expect(s.appliedWatts).toBe(100)
  expect(s.watts).toBeGreaterThan(145)
  expect(s.finishRecording()!.samples.length).toBeGreaterThan(1)
})

it('starts once before target writes and starts again after Stop', async () => {
  const s = await setup()
  const send = vi.spyOn(Trainer.prototype, 'send')
  try {
    s.selectTarget(100)
    await vi.advanceTimersByTimeAsync(0)
    s.selectTarget(150)
    await vi.advanceTimersByTimeAsync(0)
    s.halt()
    await vi.advanceTimersByTimeAsync(0)
    s.selectTarget(120)
    await vi.advanceTimersByTimeAsync(0)
    expect(send.mock.calls.map(([packet]) => [...packet])).toEqual([
      [0],[7],[4,0,0],[8,1],[0],[7],[4,0,0]
    ])
  } finally { send.mockRestore() }
})

it.each(['reject','stop','loss'])('blocks targets during interrupted Start/Resume (%s)', async reason => {
  const s = await setup()
  const original = Trainer.prototype.send
  let release!: () => void
  const send = vi.spyOn(Trainer.prototype,'send').mockImplementation(async function(this: Trainer, packet) {
    if (packet[0] === 7) {
      await new Promise<void>(resolve => { release = resolve })
      if (reason === 'reject') throw Error('Operation failed')
    }
    return original.call(this, packet)
  })
  try {
    s.selectTarget(100)
    await vi.advanceTimersByTimeAsync(0)
    s.selectTarget(150)
    if (reason === 'stop') s.halt()
    if (reason === 'loss') s.drop('powermeter',true)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(send.mock.calls.map(([packet]) => packet[0])).toEqual([0,7,8])
    expect(s.control).toBe(false)
    expect(s.level).toBeUndefined()
    if (reason === 'reject') expect(s.trainerError).toContain('start failed')
  } finally { send.mockRestore() }
})

it('regulates watts through resistance commands in both directions without target-power writes', async () => {
  const s = await setup('resistance')
  expect(s.direct).toBe(true)
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.level).toBe(0)
  expect(s.direct).toBe(true)
  await vi.advanceTimersByTimeAsync(65000)
  expect(s.level).toBeGreaterThan(0)
  expect(Math.abs(s.watts! - 200)).toBeLessThanOrEqual(7)
  const high = s.level!
  s.selectTarget(100)
  await vi.advanceTimersByTimeAsync(60000)
  expect(s.level).toBeLessThan(high)
  expect(Math.abs(s.watts! - 100)).toBeLessThanOrEqual(7)
  expect(s.logs.some(x => x.includes('FTMS TX 5 '))).toBe(false)
  s.drop('powermeter',true)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.level).toBeUndefined()
  expect(s.control).toBe(false)
  expect(s.watts).toBeUndefined()
})

it('stops on rejected resistance writes without switching protocols', async () => {
  const s = await setup('resistance')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  const spy = vi.spyOn(Trainer.prototype,'send').mockRejectedValueOnce(Error('Operation failed'))
  try {
    await vi.advanceTimersByTimeAsync(9000)
    expect(s.control).toBe(false)
    expect(s.trainerError).toContain('level failed')
    expect(spy.mock.calls.map(([packet]) => packet[0])).toEqual([4,8])
  } finally { spy.mockRestore() }
})

it('halts direct ERG on stale external power and resets to minimum on explicit restart', async () => {
  const s = await setup('resistance')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(9000)
  expect(s.level).toBeGreaterThan(0)
  s.slots.powermeter!.paused = true
  await vi.advanceTimersByTimeAsync(4100)
  s.tick()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.control).toBe(false)
  expect(s.watts).toBeUndefined()
  s.slots.powermeter!.paused = false
  await vi.advanceTimersByTimeAsync(1500)
  expect(s.level).toBeUndefined()
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.level).toBe(0)
})

it('uses hybrid watt commands for ZPro 0xe00c with padded replies and keeps measuring from the meter', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('document', {hidden:false})
  const bike = createMockBike()
  const writes: number[][] = []
  const s = new Session(async (service, lost) => {
    const link = await bike(service,lost)
    if (service !== 0x1826) return link
    return {
      ...link,
      async read(id) {
        if (id === 0x2acc) return new DataView(Uint8Array.of(0x86,0x50,0,0,12,224,0,0).buffer)
        if (id === 0x2ad6) return new DataView(Uint8Array.of(0,0,200,0,1,0).buffer)
        return link.read(id)
      },
      async subscribe(id, receive) {
        return link.subscribe(id, v => {
          if (id !== 0x2ad9) return receive(v)
          const packet = new Uint8Array(16)
          packet.set(new Uint8Array(v.buffer,v.byteOffset,v.byteLength))
          receive(new DataView(packet.buffer))
        })
      },
      async write(id, bytes) {
        writes.push([...bytes])
        return link.write(id,bytes)
      }
    }
  })
  await s.connect('trainer')
  await s.connect('powermeter')
  await vi.advanceTimersByTimeAsync(750)
  for (const goal of [100, 290, 125, 290]) {
    s.selectTarget(goal)
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(writes).toEqual([[0],[7],[5,100,0],[5,34,1],[5,125,0],[5,34,1]])
  expect(s.watts).toBe(166)
  s.startRecording()
  await vi.advanceTimersByTimeAsync(30000)
  expect(s.desired).toBe(290)
  expect(s.appliedWatts).toBeLessThan(210)
  expect(Math.abs(s.watts! - 290)).toBeLessThanOrEqual(7)
  expect(writes.slice(2).every(([op]) => op === 5)).toBe(true)
  expect(s.finishRecording()!.samples.at(-1)?.watts).toBe(s.watts)
  s.halt()
  await vi.advanceTimersByTimeAsync(0)
  expect(writes.slice(-2)).toEqual([[4,0,0],[8,1]])
  expect(s.control).toBe(false)
  expect(s.trainerError).toBe('')
})

it('responds quickly to Threshold and recovery without overshooting in simulation', async () => {
  const s = await setup()
  s.selectTarget(125)
  await vi.advanceTimersByTimeAsync(90000)
  for (const goal of [250,125]) {
    const initial = s.level
    s.selectTarget(goal)
    let first = Infinity, reached = Infinity, overshoot = 0
    for (let ms=750; ms<=60000; ms+=750) {
      await vi.advanceTimersByTimeAsync(750)
      if (s.level !== initial) first = Math.min(first, ms)
      const watts = s.live.stats(performance.now()).smooth!
      if (Math.abs(goal-watts) <= 5) reached = Math.min(reached, ms)
      overshoot = Math.max(overshoot, goal === 250 ? s.watts!-goal : goal-s.watts!)
    }
    expect(first).toBeLessThanOrEqual(1500)
    expect(reached).toBeLessThanOrEqual(12000)
    expect(overshoot).toBeLessThanOrEqual(5)
    expect(Math.abs(s.watts! - goal)).toBeLessThanOrEqual(6)
  }
})

it('learns faster repeated intervals from the external meter', async () => {
  const s = await setup()
  s.selectTarget(125)
  await vi.advanceTimersByTimeAsync(60000)
  const times: number[] = []
  for (const goal of [250,125,250,125]) {
    const initial = s.level!
    s.selectTarget(goal)
    let reached = Infinity, raw = Infinity, overshoot = 0, level = initial
    for (let ms=750; ms<=30000; ms+=750) {
      await vi.advanceTimersByTimeAsync(750)
      if (ms === 750 && times.length > 0) expect(Math.abs(initial-s.level!)).toBeGreaterThan(10)
      expect(Math.abs(level-s.level!)).toBeLessThanOrEqual(20)
      level = s.level!
      const watts = s.live.stats(performance.now()).smooth!
      if (Math.abs(goal-watts) <= 5) reached = Math.min(reached, ms)
      if (Math.abs(goal-s.watts!) <= 5) raw = Math.min(raw, ms)
      overshoot = Math.max(overshoot, goal === 250 ? s.watts!-goal : goal-s.watts!)
    }
    times.push(raw)
    expect(reached).toBeLessThanOrEqual(times.length === 1 ? 12000 : 8500)
    expect(overshoot).toBeLessThanOrEqual(5)
  }
  expect(times[2]).toBeLessThan(times[0])
  expect(s.logs.some(line => line.includes('Learned brake step'))).toBe(true)
  s.halt()
  await vi.advanceTimersByTimeAsync(0)
  s.selectTarget(125)
  await vi.advanceTimersByTimeAsync(60000)
  const reset = s.level!
  s.selectTarget(250)
  await vi.advanceTimersByTimeAsync(750)
  expect(s.level! - reset).toBeLessThanOrEqual(10)
})

it('logs subsequent external readings against the acknowledged level before the next write', async () => {
  const s = await setup()
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.logs.some(line => line.includes('Brake 0 acknowledged'))).toBe(true)
  expect(s.logs.some(line => line.includes('Brake 0 +'))).toBe(false)
  await vi.advanceTimersByTimeAsync(3000)
  const trace = s.logs.findIndex(line => line.includes('Brake 0 +3000 ms'))
  expect(s.logs[trace]).toContain('meter ' + s.watts + ' W · 80 rpm · goal 200 W')
  expect(s.logs.findIndex(line => line.includes('Brake 10 acknowledged'))).toBeLessThan(trace)
  s.halt()
  await vi.advanceTimersByTimeAsync(6000)
  expect(s.logs.some(line => line.includes('Brake 10 +'))).toBe(false)
})

it('preserves external watts and clears live learning on Stop while retaining matching profile points', async () => {
  const s = await setup('both')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(20000)
  expect(s.appliedWatts).toBe(100)
  s.startRecording()
  for (const goal of [250,150,250]) {
    s.selectTarget(goal)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.appliedWatts).toBe(goal === 250 ? 165 : 100)
    await vi.advanceTimersByTimeAsync(3000)
    expect(Math.abs(s.watts!-goal)).toBeLessThanOrEqual(5)
    await vi.advanceTimersByTimeAsync(9000)
  }
  expect(s.finishRecording()!.samples.at(-1)?.watts).toBe(s.watts)
  s.halt()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.control).toBe(false)
  expect(s.appliedWatts).toBeUndefined()
  expect(s.desired).toBeUndefined()
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.appliedWatts).toBe(100)
  expect(s.logs.some(line=>line.includes('Saved calibration'))).toBe(true)
  s.halt()
  await vi.advanceTimersByTimeAsync(0)
  // Neither saved goal is within 20% and the old live ratio was discarded.
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.appliedWatts).toBe(200)
})

it.each(['stop','stale','disconnect','rejection'])('interrupts hybrid control on %s and clears pending targets', async reason => {
  const s = await setup('both')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  const spy = vi.spyOn(Trainer.prototype,'send')
  try {
    if (reason === 'rejection') spy.mockRejectedValueOnce(Error('Control denied'))
    if (reason === 'stale') s.slots.powermeter!.paused = true
    if (reason === 'disconnect') s.drop('powermeter',true)
    if (reason === 'stop') {
      s.selectTarget(155)
      s.selectTarget(250)
      s.halt()
    }
    await vi.advanceTimersByTimeAsync(5000)
    s.tick()
    await vi.advanceTimersByTimeAsync(0)
    const packets = spy.mock.calls.map(([packet]) => [...packet])
    expect(packets.at(-1)).toEqual([8,1])
    expect(packets.filter(packet => packet[0] === 4)).toEqual(reason === 'rejection' ? [] : [[4,0,0]])
    expect(packets.some(packet => packet[1] === 250)).toBe(false)
    expect(s.appliedWatts).toBeUndefined()
    expect(s.desired).toBeUndefined()
  } finally { spy.mockRestore() }
})

it.each(['power','resistance'] as const)('stops %s ERG on sustained low cadence and keeps recording', async support => {
  const s = await setup(support)
  s.startRecording()
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  s.slots.powermeter!.paused = true
  const turn = (turns: number, ticks: number) => s['sample']({watts:130,crank:{turns,ticks}})
  turn(2,2304) // 40 rpm
  await vi.advanceTimersByTimeAsync(1500)
  turn(3,3840)
  expect(s.control).toBe(true)
  await vi.advanceTimersByTimeAsync(500)
  s.tick()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.logs.some(line => line.includes('FTMS TX 8 1'))).toBe(true)
  expect(s.desired).toBeUndefined()
  expect(s.ride.active).toBe(true)
  s.selectTarget(150)
  expect(s.desired).toBeUndefined()
  turn(4,4608)
  expect(s.cadenceBlocked).toBe(false)
  expect(s.control).toBe(false)
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.control).toBe(true)
})

it('allows a brief cadence dip but stops for a frozen crank count with fresh watts', async () => {
  const s = await setup('both')
  s.slots.powermeter!.paused = true
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  s['sample']({watts:140,crank:{turns:2,ticks:2304}})
  await vi.advanceTimersByTimeAsync(750)
  const reading = {watts:145,crank:{turns:3,ticks:3072}}
  s['sample'](reading)
  await vi.advanceTimersByTimeAsync(2250)
  s['sample'](reading)
  expect(s.control).toBe(true)
  await vi.advanceTimersByTimeAsync(750)
  s.tick()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.control).toBe(false)
  expect(s.cadenceBlocked).toBe(true)
  expect(s.fresh()).toBe(true)
})

it('allows a meter that never reports crank data', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('document', {hidden:false})
  const s = new Session(createMockBike())
  await s.connect('trainer')
  await s.connect('powermeter')
  s.slots.powermeter!.paused = true
  s['sample']({watts:150})
  s.selectTarget(150)
  for (let i=0; i<6; i++) {
    await vi.advanceTimersByTimeAsync(1000)
    s['sample']({watts:150})
  }
  expect(s.control).toBe(true)
  expect(s.cadenceStop).toBe(false)
})

it('unloads on a cadence stop and resumes at the newly selected goal', async () => {
  const s = await setup('both')
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(0)
  s.slots.powermeter!.paused = true
  const spy = vi.spyOn(Trainer.prototype,'send')
  try {
    await vi.advanceTimersByTimeAsync(3000)
    s.tick()
    await vi.advanceTimersByTimeAsync(0)
    expect(s.control).toBe(false)
    s['sample']({watts:110,crank:{turns:5,ticks:3840}})
    s.selectTarget(125)
    await vi.advanceTimersByTimeAsync(0)
    expect(spy.mock.calls.map(([packet]) => [...packet])).toEqual([[4,0,0],[8,1],[0],[7],[5,125,0]])
  } finally { spy.mockRestore() }
})

it('still sends Stop when the minimum brake command fails', async () => {
  const s = await setup('both')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  const spy = vi.spyOn(Trainer.prototype,'send').mockRejectedValueOnce(Error('Rejected'))
  try {
    s.halt()
    await vi.advanceTimersByTimeAsync(0)
    expect(spy.mock.calls.map(([packet]) => [...packet])).toEqual([[4,0,0],[8,1]])
    expect(s.control).toBe(false)
  } finally { spy.mockRestore() }
})

async function scheduledRide() {
  const s = await setup('both')
  const w = s.workout = new Workout(library[0],200)
  setInterval(()=>{s.tick();s.updateWorkout()},250)
  s.startRecording()
  s.startWorkout()
  expect(w.state).toBe('starting')
  await vi.advanceTimersByTimeAsync(250)
  expect(w.state).toBe('running')
  return {s,w}
}

it('executes a full workout, overlays external samples and releases ERG independently', async () => {
  const {s,w} = await scheduledRide()
  const cue = s.cue = vi.fn()
  expect(s.desired).toBe(100)
  await vi.advanceTimersByTimeAsync(30000)
  expect(s.desired).toBe(160)
  expect(w.trace.at(-1)?.watts).toBe(s.watts)
  await vi.advanceTimersByTimeAsync(90000)
  expect(w.state).toBe('complete')
  expect(cue).toHaveBeenCalledTimes(18)
  expect(s.desired).toBeUndefined()
  expect(s.control).toBe(false)
  expect(s.ride.active).toBe(true)
})

it('skips and adjusts intensity, then resumes at the paused position', async () => {
  const {s,w} = await scheduledRide()
  w.skip()
  w.offsetWatts = 5
  s.updateWorkout()
  expect(s.desired).toBe(165)
  await vi.advanceTimersByTimeAsync(2500)
  s.halt()
  const paused = w.elapsed
  await vi.advanceTimersByTimeAsync(30000)
  expect(w.elapsed).toBe(paused)
  expect(s.control).toBe(false)
  s.startWorkout()
  await vi.advanceTimersByTimeAsync(250)
  expect(w.elapsed).toBe(paused)
  expect(s.desired).toBe(165)
})

it.each(['trainer','powermeter','stale','hidden'] as const)('freezes the workout after %s interruption', async reason => {
  const {s,w} = await scheduledRide()
  if (reason === 'stale') s.slots.powermeter!.paused = true
  else if (reason === 'hidden') vi.stubGlobal('document',{hidden:true})
  else s.drop(reason,true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(w.state).toBe('paused')
  const paused = w.elapsed
  if (reason==='stale') s.slots.powermeter!.paused = false
  await vi.advanceTimersByTimeAsync(30000)
  expect(w.elapsed).toBe(paused)
  expect(s.desired).toBeUndefined()
})

it('graphs HR independently of power and recording, with a gap on reconnect', async () => {
  vi.useFakeTimers()
  const s = new Session(createMockBike())
  await s.connect('heart')
  await vi.advanceTimersByTimeAsync(72000)
  expect(s.liveHeart.points.length).toBeLessThanOrEqual(62)
  expect(s.liveHeart.points.at(-1)?.gap).toBe(false)
  expect(s.live.history).toHaveLength(0)
  s.drop('heart')
  await s.connect('heart')
  await vi.advanceTimersByTimeAsync(750)
  expect(s.liveHeart.points.at(-1)).toMatchObject({gap:true,bpm:s.bpm})
})

it('breaks the workout HR trace on stale data, skips and workout pauses', async () => {
  const {s,w} = await scheduledRide()
  await s.connect('heart')
  await vi.advanceTimersByTimeAsync(3000)
  expect(w.heart.points.at(-1)?.gap).toBe(false)
  s.slots.heart!.paused = true
  await vi.advanceTimersByTimeAsync(6000)
  expect(s.bpm).toBeUndefined()
  expect(w.state).toBe('running')
  s.slots.heart!.paused = false
  await vi.advanceTimersByTimeAsync(750)
  expect(w.heart.points.at(-1)).toMatchObject({gap:true,bpm:s.bpm})
  w.skip()
  await vi.advanceTimersByTimeAsync(750)
  expect(w.heart.points.at(-1)?.gap).toBe(true)
  s.halt()
  const count = w.heart.points.length
  await vi.advanceTimersByTimeAsync(3000)
  expect(w.heart.points).toHaveLength(count)
  s.startWorkout()
  await vi.advanceTimersByTimeAsync(750)
  expect(w.heart.points).toHaveLength(count+1)
  expect(w.heart.points.at(-1)?.gap).toBe(true)
})

it('keeps recording totals after finish and resets them for the next recording', async () => {
  const s = await setup()
  await s.connect('heart')
  s.startRecording()
  await vi.advanceTimersByTimeAsync(31000)
  s.pauseRecording()
  const totals = s.ride.stats(performance.now())
  expect(totals.normalized).toBeGreaterThan(0)
  expect(totals.bpm).toBeGreaterThan(0)
  await vi.advanceTimersByTimeAsync(9000)
  expect(s.finishRecording()).toMatchObject({durationMs:31000,normalizedWatts:totals.normalized,
    averageBpm:totals.bpm,averageWatts:totals.average})
  expect(s.ride.stats(performance.now())).toEqual(totals)
  s.drop('heart')
  s.startRecording()
  expect(s.ride.stats(performance.now())).toMatchObject({elapsed:0,bpm:undefined,normalized:undefined})
})

it.each(['both','resistance'] as const)('holds a rider-selected brake independently of watts on %s trainers',async support=>{
  const s = await setup(support)
  s.startResistance()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.level).toBe(0)
  s.startRecording()
  s.adjustResistance(-1)
  s.adjustResistance(11)
  s.adjustResistance(0.5)
  expect(s.resistanceTarget).toBe(0)
  s.adjustResistance(10)
  s.adjustResistance(1)
  s.selectTarget(200)
  await vi.advanceTimersByTimeAsync(15000)
  expect(s.level).toBe(11)
  expect(s.desired).toBeUndefined()
  expect(s.appliedWatts).toBeUndefined()
  expect(s.logs.some(line=>line.includes('FTMS TX 5 '))).toBe(false)
  expect(s.profile?.model.points ?? []).toHaveLength(0)
  s.pauseRecording()
  expect(s.manual).toBe(true)
  expect(s.finishRecording()!.samples.at(-1)?.watts).toBe(s.watts)
  s.halt()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.controlling).toBe(false)
  expect(s.control).toBe(false)
  expect(s.logs.filter(line=>line.includes('FTMS TX ')).slice(0,2).map(line=>line.split('TX ')[1])).toEqual(['8 1','4 0 0'])
  s.startResistance()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.level).toBe(0)
})

it('rejects manual resistance on power-only trainers and during ERG',async()=>{
  const unsupported = await setup('power')
  unsupported.startResistance()
  expect(unsupported.busy).toBe(false)
  expect(unsupported.controlling).toBe(false)
  const s = await setup('both')
  s.selectTarget(150)
  await vi.advanceTimersByTimeAsync(0)
  s.startResistance()
  expect(s.manual).toBe(false)
  expect(s.desired).toBe(150)
})

it.each(['stale','disconnect','hidden','stop'] as const)('clears manual load on %s without automatic restart',async reason=>{
  const s = await setup('both')
  s.startResistance()
  await vi.advanceTimersByTimeAsync(0)
  s.adjustResistance(10)
  if (reason==='stop') s.halt()
  if (reason==='disconnect') s.drop('powermeter',true)
  if (reason==='hidden') vi.stubGlobal('document',{hidden:true})
  if (reason==='stale') s.slots.powermeter!.paused = true
  await vi.advanceTimersByTimeAsync(4500)
  s.tick()
  if (reason==='stale') s.slots.powermeter!.paused = false
  await vi.advanceTimersByTimeAsync(1500)
  expect(s.controlling).toBe(false)
  expect(s.control).toBe(false)
  expect(s.level).toBeUndefined()
})

it('unloads manual resistance on sustained low cadence without stopping the recording',async()=>{
  const s = await setup('both')
  s.startResistance()
  s.startRecording()
  await vi.advanceTimersByTimeAsync(0)
  s.adjustResistance(10)
  await vi.advanceTimersByTimeAsync(0)
  s.slots.powermeter!.paused = true
  s['sample']({watts:130,crank:{turns:2,ticks:2304}})
  await vi.advanceTimersByTimeAsync(2000)
  s.tick()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.cadenceBlocked).toBe(true)
  expect(s.control).toBe(false)
  expect(s.manual).toBe(false)
  expect(s.ride.active).toBe(true)
  s.startResistance()
  expect(s.controlling).toBe(false)
})
