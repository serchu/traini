export const localIntervals = Symbol('server-managed Intervals.icu key')
export type IntervalsKey = string | typeof localIntervals

export function intervalsRequest(action:string,signal:AbortSignal,body?:Blob) {
  return fetch('/api/traini/intervals/'+action,{
    method:'POST',headers:{'X-Traini':'1'},body,signal,
    credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'
  })
}
