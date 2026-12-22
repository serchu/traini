import type { Range } from './protocol'

type Point = { goal:number; command:number; rpm:number; at:number }
const lifetime = 30 * 86400000
const limit = 64
const usable = (rpm?:number): rpm is number => rpm !== undefined && rpm >= 50 && rpm <= 150

export class Calibration {
  points:Point[] = []
  private window?: Point & {last:number; saved:boolean}

  constructor(range:Range, data:unknown, now:number) {
    const {min,max,step} = range
    const valid = (w:number) => Number.isInteger(w) && w>=min && w<=max && (w-min)%step===0
    if (Array.isArray(data)) this.points = data.filter(p=>p && valid(p.goal) && valid(p.command)
      && p.command>=p.goal/2 && p.command<=p.goal+Math.min(20,p.goal/10)
      && Number.isFinite(p.rpm) && usable(p.rpm) && Number.isSafeInteger(p.at)
      && p.at<=now && now-p.at<=lifetime).slice(0,limit)
  }

  private match(goal:number, rpm:number, now:number) {
    const score = (p:Point)=>Math.abs(p.goal-goal)/goal + Math.abs(p.rpm-rpm)/50
    return this.points.filter(p=>now>=p.at && now-p.at<=lifetime &&
      Math.abs(p.rpm-rpm)<=5 && Math.abs(p.goal-goal)<=goal*0.2)
      .sort((a,b)=>score(a)-score(b))[0]
  }

  estimate(goal:number, rpm:number|undefined, now:number) {
    if (!usable(rpm)) return
    const p = this.match(goal,rpm,now)
    if (p) return Math.min(goal, goal*p.command/p.goal)
  }

  interrupt() { this.window = undefined }

  // Persist one observation per uninterrupted steady effort. Avoid writing on every packet.
  observe(time:number, now:number, goal:number, command:number, rpm:number|undefined) {
    if (!usable(rpm)) { this.interrupt(); return }
    const w = this.window
    if (!w || time-w.last>2000 || w.goal!==goal || w.command!==command || Math.abs(w.rpm-rpm)>3) {
      this.window = {goal,command,rpm,at:time,last:time,saved:false}
      return
    }
    w.last = time
    if (w.saved || time-w.at<6000) return
    w.saved = true
    const prior = this.match(goal,rpm,now)
    const changed = prior && Math.abs(command-prior.command*goal/prior.goal)>goal*0.15
    this.points = changed ? [] : this.points.filter(p=>p.goal!==goal || Math.abs(p.rpm-rpm)>5)
    this.points.unshift({goal,command,rpm:Math.round(rpm),at:now})
    this.points.length = Math.min(this.points.length,limit)
    return changed ? 'changed' : 'learned'
  }
}
