import type { IntervalsKey } from './localIntervals'
import type { OAuthService } from '../domain/destinations'
import { encodeFit } from '../domain/fit'
import type { Activity } from '../session'
import { CredentialError, UploadError } from './upload'

export type Connection = {rememberedUntil?:number; configured:boolean; connected:boolean; redirect:string}

async function local(service:OAuthService,action:string,body?:Blob,signal?:AbortSignal) {
  const result = await fetch('/api/traini/'+service.toLowerCase()+'/'+action,{
    method:'POST',headers:{'X-Traini':'1'},body,signal:signal??AbortSignal.timeout(10000),
    redirect:'error',cache:'no-store',credentials:'same-origin'
  })
  if (result.status===401) throw new CredentialError('Reconnect '+service+' in Settings.')
  if (!result.ok) throw new UploadError(service+' request unconfirmed. Check the service before retrying.')
  return result.json()
}

export const connection = (service:OAuthService):Promise<Connection> => local(service,'status')
export const disconnect = (service:OAuthService) => local(service,'disconnect')

export async function connect(service:OAuthService,remember=false) {
  const popup = window.open('about:blank','_blank','popup,width=600,height=720')
  if (!popup) throw Error('Allow popups for TrainiApp and try again.')
  popup.opener = null
  try {
    const {url} = await local(service,remember?'connect?remember=1':'connect')
    popup.location.replace(url)
    for (let i=0;i<300;i++) {
      await new Promise(resolve=>setTimeout(resolve,1500))
      const state = await connection(service)
      if (state.connected) return state
      if (popup.closed) break
    }
    throw Error('Authorization cancelled or expired.')
  } finally { popup.close() }
}

export function providerUpload(service:OAuthService) {
  return async (activity:Activity,_key:IntervalsKey,signal:AbortSignal):Promise<'uploaded'|'duplicate'>=>{
    if (activity.simulated!==false || !activity.samples.length || activity.durationMs<=0)
      throw new UploadError('Only real recordings can be uploaded.')
    const result = await local(service,'upload',new Blob([encodeFit(activity)],{type:'application/octet-stream'}),signal)
    if (result.status!=='uploaded' && result.status!=='duplicate') throw new UploadError('Check '+service+' before retrying.')
    return result.status
  }
}
