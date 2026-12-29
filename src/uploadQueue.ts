import type { IntervalsKey } from './transport/localIntervals'
import { providerUpload } from './transport/oauth'
import type { Destination } from './domain/destinations'
import { readActivity } from './activities'
import type { Activity } from './session'
import { uploadFit, UploadError, CredentialError } from './transport/upload'

type Status = 'queued'|'uploaded'|'duplicate'|'review'

// Storage contains only activity IDs and delivery states. FIT is regenerated from IndexedDB.
export class UploadQueue {
  private key:IntervalsKey = ''
  private request?: AbortController
  private held = false
  private paused = true
  current?: string
  message = ''
  changed = ()=>{}
  constructor(private read = readActivity,private send = uploadFit,readonly service:Destination='Intervals.icu') {}
  private get prefix() {
    return 'traini.upload.'+(this.service==='Intervals.icu'?'intervals':this.service.toLowerCase())+'.v1.'
  }
  get connected() { return !!this.key }
  get failed() { return this.held }
  status(id:string):Status|undefined {
    try {
      const value = localStorage.getItem(this.prefix+id)
      if (value==='queued'||value==='uploaded'||value==='duplicate'||value==='review') return value
    } catch { /* Storage may be disabled. */ }
  }
  get pending() {
    try {
      return Object.keys(localStorage).filter(k=>k.startsWith(this.prefix) && localStorage.getItem(k)==='queued')
        .map(k=>k.slice(this.prefix.length)).sort()
    } catch { return [] }
  }
  private store(id:string,value?:Status) {
    try {
      if (value) localStorage.setItem(this.prefix+id,value)
      else localStorage.removeItem(this.prefix+id)
      this.changed()
      return true
    } catch {
      this.message = 'Cannot save upload status. Check browser storage and '+this.service+'.'
      this.held = true
      this.changed()
      return false
    }
  }
  add(a:Activity) {
    if (a.simulated!==false || !a.samples.length || a.durationMs<=0 || this.status(a.startedAt)) return
    if (this.store(a.startedAt,'queued')) void this.run()
  }
  remove(id:string) {
    if (this.current!==id && ['queued','review'].includes(this.status(id)??'')) this.store(id)
  }
  authorize(key:IntervalsKey) {
    this.key = typeof key==='string' ? key.trim() : key
    this.retry()
  }
  disconnect() {
    this.key = ''
    this.request?.abort()
    this.held = false
    this.message = ''
    this.changed()
  }
  retry() {
    this.held = false
    this.message = ''
    this.changed()
    void this.run()
  }
  setPaused(value:boolean) {
    this.paused = value
    if (value) this.request?.abort()
    else void this.run()
  }
  async run() {
    if (!this.key || this.held || this.request || this.paused || !navigator.onLine || !this.pending.length) return
    const controller = new AbortController()
    this.request = controller
    const drain = async()=>{
      for (const id of this.pending) {
        if (controller.signal.aborted || this.held || !this.key || this.paused || !navigator.onLine) break
        if (this.status(id)!=='queued') continue
        this.current = id
        this.changed()
        const activity = await this.read(id)
        if (!activity) { this.removeMissing(id); continue }
        if (controller.signal.aborted || this.status(id)!=='queued') break
        const oauth = this.service!=='Intervals.icu'
        // A crash or interrupted response may follow a successful remote write.
        if (oauth && !this.store(id,'review')) break
        const timeout = setTimeout(()=>controller.abort('timeout'),oauth?240000:45000)
        try {
          const status = await this.send(activity,this.key,controller.signal)
          if (!this.store(id,status)) break
          this.message = status==='uploaded'?'Ride uploaded.':'Ride already on '+this.service+'.'
        } finally { clearTimeout(timeout) }
      }
    }
    try {
      if (navigator.locks) await navigator.locks.request('traini-upload-'+this.service,drain)
      else await drain()
    } catch (error) {
      if (!controller.signal.aborted || controller.signal.reason==='timeout') {
        this.held = navigator.onLine
        this.message = error instanceof UploadError ? error.message : 'Upload unconfirmed. Check your connection and retry.'
        if (error instanceof CredentialError) this.key = ''
      }
    } finally {
      this.current = undefined
      this.request = undefined
      this.changed()
      if (!this.held && !this.paused && this.key && navigator.onLine && this.pending.length) void this.run()
    }
  }
  private removeMissing(id:string) {
    this.store(id)
    this.message = 'Removed a missing local ride from the queue.'
  }
}

export const providerQueues = {
  Strava:new UploadQueue(readActivity,providerUpload('Strava'),'Strava'),
  Suunto:new UploadQueue(readActivity,providerUpload('Suunto'),'Suunto')
}

export function queuesFor(intervals:UploadQueue) {
  return {'Intervals.icu':intervals,...providerQueues}
}
