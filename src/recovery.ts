import type { Checkpoint, Session } from './session'

const prefix = 'traini.recovery.v1.'
export function unfinished():string[] {
  try {
    return Object.keys(localStorage).filter(k=>k.startsWith(prefix))
      .map(k=>k.slice(prefix.length)).sort().reverse()
  } catch { return [] }
}

export function forget(id:string) {
  localStorage.removeItem(prefix+id)
}

export function recover(session:Session,id:string) {
  const data:Checkpoint = JSON.parse(localStorage.getItem(prefix+id) ?? 'null')
  if (data?.startedAt!==id) throw Error('Missing checkpoint')
  session.restore(data)
}

export function checkpoint(session:Session) {
  const data = session.checkpoint()
  if (!data) return
  localStorage.setItem(prefix+data.startedAt,JSON.stringify(data))
}
