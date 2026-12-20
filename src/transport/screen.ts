// The browser may release a lock when the tab loses visibility or battery is low.
export class RideScreen {
  private lock?: WakeLockSentinel
  private pending = false
  private wanted = false
  constructor(private report:(message:string)=>void) {}

  async update(active:boolean) {
    this.wanted = active && !document.hidden
    if (!this.wanted) {
      const current = this.lock
      this.lock = undefined
      if (current) await current.release().catch(()=>{})
      return
    }
    if (this.lock || this.pending) return
    if (!navigator.wakeLock) { this.report('Screen wake lock unavailable'); return }
    this.pending = true
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (!this.wanted) { await lock.release(); return }
      this.lock = lock
      lock.addEventListener('release',()=>{
        if (this.lock !== lock) return
        this.lock = undefined
        this.report('Screen wake lock released by browser')
      },{once:true})
      this.report('Screen wake lock active')
    } catch { this.report('Could not keep screen awake') }
    finally { this.pending = false }
  }
}
