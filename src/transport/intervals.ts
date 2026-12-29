import type { IntervalsKey } from './localIntervals'
import { intervalsRequest, localIntervals } from './localIntervals'
import { localDay, parseCalendar, type Calendar } from '../domain/calendar'

export class CalendarAccessError extends Error {}

export async function syncCalendar(key:IntervalsKey, signal:AbortSignal, now=new Date()) {
  const secret = typeof key==='string' ? key.trim() : key
  if (secret!==localIntervals && !/^[!-~]+$/.test(secret)) throw Error('Enter your Intervals.icu API key.')
  const query = new URLSearchParams({
    category:'WORKOUT',resolve:'true',oldest:localDay(now),newest:localDay(now,13)
  })
  const response = secret===localIntervals ? await intervalsRequest('calendar?'+query,signal) : await fetch('https://intervals.icu/api/v1/athlete/0/events?'+query,{
    headers:{Authorization:'Basic '+btoa('API_KEY:'+secret),Accept:'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal
  })
  if ([401,403].includes(response.status)) throw new CalendarAccessError('Check the API key and calendar access.')
  if (!response.ok) throw Error('Calendar request failed ('+response.status+').')
  return parseCalendar(await response.json(),now)
}

export const cacheKey = 'traini.calendar.v1'
export function loadCalendar():Calendar | undefined {
  try {
    const data:Calendar = JSON.parse(localStorage.getItem(cacheKey) ?? 'null')
    if (!data || !Number.isFinite(Date.parse(data.syncedAt)) || !Array.isArray(data.plans)) return
    for (const p of data.plans) {
      if (p.unit!=='watts' || typeof p.name!=='string' || typeof p.id!=='string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !Array.isArray(p.blocks) || !p.blocks.length ||
          p.blocks.length>1000 || p.blocks.some(b=>typeof b.name!=='string' ||
          !Number.isSafeInteger(b.seconds) || b.seconds<=0 || !Number.isFinite(b.from) ||
          !Number.isFinite(b.to) || b.from<=0 || b.to<=0)) return
    }
    return data
  } catch { return }
}
