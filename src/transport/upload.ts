import { encodeFit } from '../domain/fit'
import type { Activity } from '../session'

export class UploadError extends Error {}
export class CredentialError extends UploadError {}

export async function uploadFit(activity:Activity, key:string, signal:AbortSignal) {
  if (activity.simulated !== false || !activity.samples.length || activity.durationMs<=0)
    throw new UploadError('Only completed, real rides can be sent.')
  if (!/^[!-~]+$/.test(key)) throw new CredentialError('Enter your Intervals.icu API key.')
  const body = new FormData()
  body.append('file',new Blob([encodeFit(activity)],{type:'application/octet-stream'}),
    'traini-'+activity.startedAt.replaceAll(':','-')+'.fit')
  const result = await fetch('https://intervals.icu/api/v1/athlete/0/activities',{
    method:'POST', body, signal, credentials:'omit', cache:'no-store', redirect:'error',
    referrerPolicy:'no-referrer',headers:{Authorization:'Basic '+btoa('API_KEY:'+key),Accept:'application/json'}
  })
  if (result.status===401 || result.status===403) throw new CredentialError('Check your API key and activity write access.')
  if (result.status===429) throw new UploadError('Intervals.icu rate limit reached. Retry later.')
  if (result.status!==201 && result.status!==200) throw new UploadError('Upload failed (HTTP '+result.status+').')
  const items = await result.json()
  if (!Array.isArray(items) || (result.status===201 && !items[0]?.id))
    throw new UploadError('Upload unconfirmed. Check Intervals.icu before retrying.')
  return result.status===201 ? 'uploaded' : 'duplicate'
}
