import { CalibrationProfile } from './calibrationProfile'
import { HeartTrace } from './domain/heartTrace'
import { Workout } from './domain/workout'
import { HybridErg, targetPower } from './domain/hybrid'
import { ResistanceLoop, resistance } from './domain/resistance'
import { Ride } from './domain/ride'
import { cadence, request, start, stop, type Power, type Range } from './domain/protocol'
import { Trainer, powermeter, monitor, services, type Role } from './devices/devices'
import { bluetooth, type Connect, type Link } from './transport/link'
import { createMockBike } from './transport/mock'

type Reading = { wallMs: number; elapsedMs: number; watts: number | null; rpm?: number; bpm?: number }
export type Checkpoint = {
  startedAt:string; simulated:boolean; wallMs:number; ftp?:number
  pauses:{start:number;end:number}[]; samples:Reading[]
}
type Slot = { retry?: number; cancel?: ()=>void; link?: Link; ready?: boolean; paused?: boolean }
export class Session {
  ride = new Ride()
  live = new Ride()
  liveHeart = new HeartTrace()

  private clearHeart() {
    this.bpm = undefined
    this.liveHeart.breakLine()
    this.workout?.heart.breakLine()
  }
  private readings: Reading[] = []
  private startedAt = ''

  private origin = 0
  private pauses: {start:number; end:number}[] = []

  checkpoint():Checkpoint | undefined {
    if (!this.ride.active) return
    return {
      startedAt:this.startedAt, simulated:this.simulated, ftp:this.ride.ftp,
      wallMs:Math.round(this.ride.stats(performance.now()).end-this.origin),
      pauses:this.pauses, samples:this.readings
    }
  }

  restore(data:Checkpoint) {
    if (this.ride.active || this.control || this.busy || Object.keys(this.slots).length)
      throw Error('Disconnect devices before recovering')
    const first = data.samples[0]
    if (!first || first.watts === null || first.wallMs !== 0 ||
        !Number.isFinite(Date.parse(data.startedAt)) || typeof data.simulated !== 'boolean' ||
        !Number.isSafeInteger(data.wallMs) || data.wallMs<0) throw Error('Invalid recording')
    // Replay the original timeline into a fresh Ride to rebuild power windows and totals.
    const origin = performance.now()-Math.max(data.wallMs,Date.now()-Date.parse(data.startedAt))
    const ride = new Ride()
    ride.start(origin,first.watts,data.ftp)
    let index = 0, last = 0
    const through = (end:number) => {
      if (!Number.isSafeInteger(end) || end<last || end>data.wallMs) throw Error('Invalid time')
      while (index<data.samples.length && data.samples[index].wallMs<=end) {
        const sample = data.samples[index++]
        if (!Number.isSafeInteger(sample.wallMs) || sample.wallMs<last) throw Error('Invalid sample')
        last = sample.wallMs
        if (sample.watts===null) ride.gap(origin+last)
        else {
          if (!Number.isFinite(sample.watts)) throw Error('Invalid power')
          ride.sample(origin+last,sample.watts)
          if (Number.isFinite(sample.bpm)) ride.recordHeart(sample.bpm!)
        }
      }
      last = end
    }
    for (const pause of data.pauses) {
      through(pause.start)
      if (!Number.isSafeInteger(pause.end) || pause.end<pause.start) throw Error('Invalid pause')
      ride.pause(origin+pause.start)
      ride.resume(origin+pause.end)
      last = pause.end
    }
    through(data.wallMs)
    if (index!==data.samples.length) throw Error('Incomplete recording')
    ride.pause(origin+data.wallMs)
    this.ride = ride
    this.origin = origin
    this.startedAt = data.startedAt
    this.simulated = data.simulated
    this.readings = data.samples
    this.pauses = data.pauses
    this.workout = undefined
    this.liveHeart = new HeartTrace()
    this.log('Recording recovered · paused')
  }

  startRecording = (ftp?: number) => {
    if (this.ride.active || !this.fresh() || this.watts === undefined) return
    const now = performance.now()
    this.startedAt = new Date().toISOString()
    this.origin = now
    this.pauses = []
    this.ride.start(now, this.watts, ftp)
    this.readings = []
    this.record(now, this.watts)
    this.log('Recording started')
  }

  private record(now: number, watts: number | null) {
    if (!this.ride.active || this.ride.paused) return
    const bpm = now - this.heartAt < 5000 ? this.bpm : undefined
    if (watts !== null && bpm !== undefined) this.ride.recordHeart(bpm)
    this.readings.push({
      wallMs: Math.round(now-this.origin), elapsedMs: Math.round(this.ride.stats(now).elapsed), watts,
      rpm: watts !== null && now - this.crankAt < 4000 ? this.rpm : undefined,
      bpm
    })
  }

  pauseRecording = () => {
    if (!this.ride.active || this.ride.paused) return
    this.ride.pause(performance.now())
    this.log('Recording paused')
  }

  resumeRecording = () => {
    if (!this.ride.paused) return
    const now = performance.now()
    this.pauses.push({start:Math.round(this.ride.stats(now).end-this.origin), end:Math.round(now-this.origin)})
    this.ride.resume(now)
    this.log('Recording resumed')
  }

  recordingSummary() {
    const { elapsed, average, normalized, bpm, intensityFactor, tss, joules } = this.ride.stats(performance.now())
    let peak: number | undefined
    let cadence = 0, cranks = 0
    for (const { watts, rpm } of this.readings) {
      if (watts === null) continue
      peak = Math.max(peak ?? watts, watts)
      if (rpm !== undefined) { cadence += rpm; cranks++ }
    }
    return {
      elapsed, average, peak,
      bpm, normalized, intensityFactor, tss, joules,
      rpm: cranks ? Math.round(cadence / cranks) : undefined
    }
  }

  finishRecording() {
    if (!this.ride.active) return
    const now = performance.now()
    this.ride.stop(now)
    const { elapsed, average, normalized, bpm, intensityFactor, tss, joules } = this.ride.stats(now)
    const activity = {
      ftp:this.ride.ftp, intensityFactor, tss, joules, pauses:this.pauses,
      wallMs:Math.round(this.ride.stats(now).end-this.origin),
      startedAt: this.startedAt, simulated: this.simulated,
      durationMs: Math.round(elapsed), averageWatts: average, averageBpm: bpm, normalizedWatts: normalized, samples: this.readings
    }
    this.readings = []
    this.log('Recording finished')
    return activity
  }

  slots: Partial<Record<Role, Slot>> = {}
  logs: string[] = []
  simulated = true
  private powerRange?: Range
  profile?: CalibrationProfile

  private loadProfile() {
    const trainer = this.slots.trainer
    const meter = this.slots.powermeter
    if (!trainer?.ready || !meter?.ready || !this.powerRange || !trainer.link?.id || !meter.link?.id) return
    this.profile = new CalibrationProfile(this.powerRange,trainer.link.id,meter.link.id,this.simulated)
    this.log('ERG calibration · '+this.profile.model.points.length+' saved points')
  }

  resetProfile = () => {
    if (!this.profile || this.control || this.busy || this.stopping || this.desired!==undefined) return
    this.profile.reset()
    this.log(this.profile.persistent ? 'ERG calibration cleared' : 'Could not clear stored calibration')
  }

  private hybrid?: HybridErg
  private pendingWatts?: number
  appliedWatts?: number
  levels?: Range
  level?: number
  private acknowledgedAt = 0
  private lastTraceAt = 0
  private loop?: ResistanceLoop
  get direct() { return !!this.loop }
  get range() { return this.powerRange ?? (this.direct ? {min:50,max:300,step:5} : undefined) }

  control = false
  private started = false
  trainerError = ''
  desired?: number
  private manualLevel?: number
  get manual() { return this.manualLevel !== undefined }
  get controlling() { return this.manual || this.desired !== undefined }
  get resistanceTarget() { return this.manualLevel }
  constructor(private readonly mock = createMockBike()) {}
  get matchStatus() { return this.hybrid?.status ?? this.loop?.status }
  get held() { return !!this.loop?.held && this.control && !this.busy && !this.stopping }

  allowStep = () => {
    if (!this.held || !this.fresh() || document.hidden || this.warning) return
    this.loop?.allowStep(performance.now())
    this.log('Single resistance step authorized')
  }

  private correct(now: number, raw: number) {
    if (this.busy || this.stopping || !this.control || !this.range ||
        this.desired === undefined || this.warning) return
    if (document.hidden) { this.halt(); return }
    if (this.hybrid && this.appliedWatts !== undefined) {
      const prior = this.hybrid.status
      const rpm = this.crank && now-this.crankAt >= 2000 ? 0 : this.rpm
      const next = this.hybrid.update(now,this.desired,raw,rpm,this.appliedWatts)
      if (this.profile && this.hybrid.onTarget) {
        const learned = this.profile.model.observe(now,Date.now(),this.desired,this.appliedWatts,rpm)
        if (learned) {
          this.profile.save()
          if (learned==='changed') {
            this.profile.shifted = true
            this.log('Calibration shifted · old points discarded. Check gear and roller tension.')
          }
          this.log('ERG calibration · '+this.desired+' W at '+this.profile.model.points[0].rpm+' rpm → '+this.appliedWatts+' W command')
        }
      } else this.profile?.model.interrupt()
      if (next !== undefined || prior !== this.hybrid.status || now-this.lastTraceAt >= 3000) {
        this.log('Goal ' + this.desired + ' W · meter ' + raw + ' W · command ' +
          this.appliedWatts + ' W · ' + this.hybrid.status)
        this.lastTraceAt = now
      }
      if (next !== undefined) {
        this.pendingWatts = next
        this.flushTarget()
      }
      return
    }
    if (this.loop && this.levels && this.level !== undefined) {
      const prior = this.loop.status
      const next = this.loop.update(now,this.desired,raw,
        this.crank && now-this.crankAt >= 2000 ? 0 : this.rpm, this.level,this.levels)
      // Capture the meter response before issuing the next brake command.
      if (next !== undefined || prior !== this.loop.status || now - this.lastTraceAt >= 3000) {
        const elapsed = Math.round(now - this.acknowledgedAt)
        const rpm = this.rpm === undefined || now - this.crankAt >= 2000 ? '—' : Math.round(this.rpm)
        this.log('Brake ' + this.level + ' +' + elapsed + ' ms · meter ' + raw +
          ' W · ' + rpm + ' rpm · goal ' + this.desired + ' W · ' + this.loop.status)
        this.lastTraceAt = now
      }
      if (next !== undefined) {
        if (this.loop.usingPrediction && this.rpm !== undefined)
          this.log('Learned brake step ' + this.level + ' → ' + next + ' · ' + raw + ' W · ' + Math.round(this.rpm) + ' rpm')
        void this.command('level',next)
      }
      return
    }
  }

  busy = false
  stopping = false
  warning = ''
  watts?: number
  rpm?: number
  bpm?: number
  private trainer?: Trainer
  private powerAt = -Infinity
  private heartAt = -Infinity
  private lowSince?: number
  cadenceStop = false
  get cadenceBlocked() {
    return this.cadenceStop && (this.rpm === undefined || this.rpm < 45 ||
      performance.now() - this.crankAt >= 3000)
  }

  private checkCadence(now: number) {
    if (!this.controlling || this.stopping) return
    const stalled = Number.isFinite(this.crankAt) && now - this.crankAt >= 3000
    const low = this.lowSince !== undefined && now - this.lowSince >= 2000
    if (!stalled && !low) return
    this.cadenceStop = true
    this.log((this.manual ? 'Resistance' : 'ERG') + ' safety stop · ' + (stalled ? 'no crank movement' : 'below 45 rpm'))
    this.halt()
  }

  private crankAt = -Infinity
  private crank?: Power['crank']
  changed = () => {}

  log = (msg: string) => {
    this.logs = [new Date().toLocaleTimeString() + '  ' + msg, ...this.logs.slice(0,149)]
    this.changed()
  }

  workout?: Workout
  cue = () => {}

  startWorkout = () => {
    const w = this.workout
    if (!w || w.active || !this.range || this.busy || this.control) return
    const goal = w.target(this.range)
    if (goal === undefined) return
    this.selectTarget(goal)
    if (this.desired === goal) {
      w.state = 'starting'
      this.log('Workout · ' + w.plan.name)
    }
  }

  updateWorkout = () => {
    const w = this.workout
    if (!w?.active) return
    if (!this.range || !this.fresh() || document.hidden || this.desired === undefined) {
      this.halt()
      return
    }
    if (w.state === 'starting') {
      if (this.busy || !this.started) return
      w.state = 'running'
    }
    if (w.advance(performance.now())) this.cue()
    const goal = w.target(this.range)
    if (goal === undefined) {
      this.halt()
      this.log('Workout complete')
    } else if (goal !== this.desired) this.selectTarget(goal)
    this.changed()
  }

  tick = () => {
    const now = performance.now()
    if (this.fresh()) this.checkCadence(now)
    if (now - this.crankAt >= 4000) {
      this.crank = undefined
      if (this.rpm !== undefined) { this.rpm = undefined; this.changed() }
    }
    if (this.bpm !== undefined && now - this.heartAt >= 5000) {
      this.clearHeart()
      this.log('Heart rate stale')
    }
    if (this.watts !== undefined && !this.fresh()) {
      this.clearPower()
      this.log('Powermeter data stale')
      this.halt()
    }
  }

  fresh() { return this.watts !== undefined && performance.now() - this.powerAt < 4000 }

  private clearPower() {
    const now = performance.now()
    if (this.watts !== undefined) this.record(now, null)
    this.ride.gap(now)
    this.live = new Ride()
    this.watts = this.rpm = this.crank = undefined
    this.crankAt = -Infinity
    this.lowSince = undefined
    this.cadenceStop = false
  }

  private sample(p: Power) {
    this.tick()
    const now = performance.now()
    this.powerAt = now
    if (this.live.active) this.live.sample(now, p.watts)
    else this.live.start(now, p.watts)
    this.ride.sample(now, p.watts)
    this.watts = p.watts
    if (!p.crank) { this.crank = this.rpm = undefined }
    else if (!this.crank || this.crank.turns !== p.crank.turns) {
      this.rpm = this.crank && cadence(this.crank, p.crank)
      this.crank = p.crank
      this.crankAt = now
    }
    if (this.rpm !== undefined && this.rpm < 45) this.lowSince ??= now
    else this.lowSince = undefined
    this.workout?.sample(p.watts)
    this.record(now, p.watts)
    this.correct(now, p.watts)
    this.changed()
  }

  private retry(role:Role, open:Connect, attempt:number) {
    if (this.slots[role]) return
    if (attempt > 5) { this.log(role+' reconnect failed · pair manually'); return }
    const waiting: Slot = {retry:attempt}
    this.slots[role] = waiting
    const delay = 2 ** (attempt-1)
    this.log(role+' retry '+attempt+'/5 in '+delay+' s')
    const timer = setTimeout(()=>{
      if (this.slots[role] !== waiting) return
      delete this.slots[role]
      void this.connect(role,open,attempt)
    },delay*1000)
    waiting.cancel = () => clearTimeout(timer)
  }

  async connect(role: Role, reconnect?: Connect, attempt=0) {
    if (this.slots[role]) return
    const slot: Slot = {retry:attempt}
    this.slots[role] = slot
    this.log(role + ' connecting')
    const current = () => this.slots[role] === slot
    const receive = (fn: (v: DataView) => void) => (v: DataView) => {
      if (!current() || slot.paused) return
      try { fn(v) } catch (e) { this.log(role + ' malformed packet ' + e) }
    }
    try {
      const open = reconnect ?? (this.simulated ? this.mock : bluetooth)
      const link = await open(services[role], () => {
        if (!current()) return
        const ready = slot.ready
        this.drop(role, true)
        if (!ready && reconnect) this.retry(role,reconnect,attempt+1)
      })
      if (!current()) { link.close(); return }
      slot.link = link
      const guarded = { ...link, subscribe: (id: number, fn: (v: DataView) => void) =>
        link.subscribe(id, receive(fn)) }
      if (role === 'trainer') {
        this.trainer = new Trainer(link, this.log)
        const {levels,power} = await this.trainer.discover()
        if (current()) {
          this.powerRange = power
          this.hybrid = power ? new HybridErg(power) : undefined
          if (power) this.log('Hybrid ERG · external meter and FTMS watt commands')
          this.levels = levels
          this.loop = !power && levels ? new ResistanceLoop() : undefined
          if (this.loop) this.log('ERG · external meter and FTMS resistance')
        }
      } else if (role === 'powermeter') await powermeter(guarded, p => this.sample(p))
      else await monitor(guarded, bpm => {
        const now = performance.now()
        if (bpm === undefined || now-this.heartAt >= 5000) this.clearHeart()
        if (bpm !== undefined) {
          this.bpm = bpm
          this.heartAt = now
          this.liveHeart.sample(now,bpm,60000)
          if (this.workout?.state === 'running')
            this.workout.heart.sample(this.workout.elapsed*1000,bpm)
        }
        this.changed()
      })
      if (current()) {
        slot.retry = undefined
        slot.ready = true
        if (role !== 'heart') this.loadProfile()
        this.log(role + ' connected · ' + link.name)
      }
    } catch (e) {
      if (current()) {
        this.log(role + ' error ' + e)
        this.drop(role)
        if (reconnect) this.retry(role,reconnect,attempt+1)
      }
    }
  }

  drop(role: Role, unexpected = false, simulateRetry = false) {
    const slot = this.slots[role]
    if (!slot) return
    delete this.slots[role]
    if (role !== 'heart') this.profile = undefined
    if (role === 'trainer') {
      this.workout?.pause()
      if (this.control || this.busy) this.warn()
      this.trainer?.cancel()
      this.trainer = this.manualLevel = this.desired = undefined
      this.levels = this.loop = this.level = undefined
      this.hybrid = this.powerRange = this.appliedWatts = this.pendingWatts = undefined
      this.started = this.control = this.busy = this.stopping = false
    } else if (role === 'powermeter') { this.clearPower(); this.halt() }
    else this.clearHeart()
    slot.cancel?.()
    slot.link?.close()
    this.log(role + (unexpected ? ' connection lost' : ' disconnected'))
    const open = slot.link?.reconnect ?? (simulateRetry && this.simulated ? this.mock : undefined)
    if (unexpected && slot.ready && open) this.retry(role,open,1)
  }

  private warn() {
    this.warning = 'Stop unconfirmed. Stop pedaling and check trainer resistance manually.'
    this.log(this.warning)
  }

  halt = () => {
    this.workout?.pause()
    if (this.stopping || !(this.control || this.busy)) return
    this.manualLevel = this.pendingWatts = this.desired = undefined
    this.stopping = true
    this.log('Stop requested · verify resistance')
    if (!this.busy) void this.command('stop')
  }

  private canSetLoad() {
    if (!this.range || this.warning || this.stopping || !this.fresh() || document.hidden || this.cadenceBlocked) return false
    if (!this.controlling) {
      this.cadenceStop = false
      if (Number.isFinite(this.crankAt) && performance.now() - this.crankAt >= 3000 ||
          this.rpm !== undefined && this.rpm < 45) {
        this.cadenceStop = true
        this.changed()
        return false
      }
    }
    return true
  }

  startResistance = () => {
    if (!this.levels || this.workout || this.controlling || this.busy || !this.canSetLoad()) return
    this.manualLevel = this.levels.min
    this.log('Manual resistance · starting at minimum ' + this.manualLevel)
    this.flushTarget()
    this.changed()
  }

  adjustResistance(delta:number) {
    const range = this.levels
    if (!range || this.manualLevel === undefined || !this.canSetLoad() || !Number.isInteger(delta) ||
        delta % range.step || Math.abs(delta)>Math.max(range.step,(range.max-range.min)/20)) return
    const next = this.manualLevel + delta
    if (next < range.min || next > range.max) return
    this.manualLevel = next
    this.flushTarget()
    this.changed()
  }

  selectTarget(watts: number) {
    if (this.manual || !this.range || this.desired === watts || !this.canSetLoad()) return
    const { min, max, step } = this.range
    if (!Number.isInteger(watts) || watts < min || watts > max || (watts-min)%step) return
    this.profile?.model.interrupt()
    const now = performance.now()
    const saved = now-this.crankAt<2000 ? this.profile?.model.estimate(watts,this.rpm,Date.now()) : undefined
    this.pendingWatts = this.hybrid?.select(now, watts, saved)
    if (this.desired===undefined && saved!==undefined && this.pendingWatts!==watts)
      this.log('Saved calibration · starting command '+this.pendingWatts+' W for '+watts+' W goal')
    this.loop?.cancelStep()
    this.desired = watts
    this.log('ERG goal ' + watts + ' W')
    this.flushTarget()
    this.changed()
  }

  // While a procedure is pending, keep only the latest rider selection.
  private flushTarget() {
    if (this.busy || !this.controlling) return
    if (!this.control) {
      this.trainerError = ''
      void this.command('request')
    } else if (!this.started) void this.command('start')
    else if (this.manualLevel !== undefined && this.levels) {
      const next = this.level === undefined ? this.levels.min : this.manualLevel
      if (next !== this.level) void this.command('level',next)
    } else if (this.hybrid && this.pendingWatts !== undefined) {
      if (this.pendingWatts !== this.appliedWatts) void this.command('watts',this.pendingWatts)
    } else if (this.levels && this.loop) {
      if (this.level === undefined) void this.command('level',this.levels.min)
    }
  }

  private async command(action: 'request' | 'start' | 'level' | 'watts' | 'stop', value = 0) {
    const trainer = this.trainer
    if (!trainer || !this.range || this.busy) return
    if (action !== 'stop' && (this.stopping || !this.fresh() || document.hidden)) return
    if (action === 'request' ? this.control : !this.control) return
    this.busy = true
    try {
      const packet = action === 'request' ? request() :
        action === 'start' ? start() :
        action === 'stop' ? stop() :
        action === 'watts' ? targetPower(value,this.powerRange!) :
        resistance(value, this.levels!)
      // Unload only after an active setpoint. Skip extra writes on command failure.
      if (action === 'stop' && this.levels && !this.trainerError &&
          (this.appliedWatts !== undefined || (this.level !== undefined && this.level > this.levels.min))) {
        try {
          await trainer.send(resistance(this.levels.min, this.levels), 750)
          if (trainer !== this.trainer) return
          this.log('Minimum brake acknowledged · ' + this.levels.min)
        } catch (e) {
          if (trainer !== this.trainer) return
          this.log('Minimum brake unconfirmed · sending Stop · ' + e)
        }
      }
      await trainer.send(packet)
      if (trainer !== this.trainer) return
      if (action === 'stop') {
        this.started = this.control = false
        this.level = this.appliedWatts = undefined
        if (this.powerRange) this.hybrid = new HybridErg(this.powerRange)
        if (this.loop) this.loop = new ResistanceLoop()
        this.log('Stop acknowledged · verify resistance')
      } else {
        this.control = true
        if (action === 'start') this.started = true
        if (action === 'watts') {
          this.appliedWatts = value
          this.hybrid?.settle(performance.now())
          this.log('Trainer command acknowledged · ' + value + ' W')
        }
        if (action === 'level') {
          this.level = value
          this.lastTraceAt = this.acknowledgedAt = performance.now()
          this.loop?.settle(this.acknowledgedAt)
          this.log('Brake ' + value + ' acknowledged')
        }
        if (action === 'start' || action === 'request') this.log(action + ' acknowledged')
        if (!this.fresh() || document.hidden) this.halt()
      }
    } catch (e) {
      if (trainer !== this.trainer) return
      this.trainerError = 'FTMS ' + action + ' failed · ' + e
      this.log(this.trainerError)
      if (action === 'start' || action === 'level' || action === 'watts') this.halt()
      else { this.drop('trainer'); return }
    } finally {
      if (trainer === this.trainer) {
        this.busy = false
        if (action === 'stop') this.stopping = false
        else if (this.stopping) void this.command('stop')
        else this.flushTarget()
        this.changed()
      }
    }
  }
}

export type Activity = NonNullable<ReturnType<Session['finishRecording']>>
