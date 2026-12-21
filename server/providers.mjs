const strava = 'https://www.strava.com'
const suunto = 'https://cloudapi-oauth.suunto.com'
const cloud = 'https://cloudapi.suunto.com/v2/upload'

export class ProviderError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export function provider(name, env, origin) {
  const prefix = name.toUpperCase()
  const id = env[prefix+'_CLIENT_ID']
  const secret = env[prefix+'_CLIENT_SECRET']
  const subscription = env.SUUNTO_SUBSCRIPTION_KEY
  const isStrava = name==='strava'
  const redirect = isStrava ? origin+'/api/traini/strava/callback' :
    env.SUUNTO_REDIRECT_URI || origin+'/api/traini/suunto/callback'
  const base = isStrava ? strava : suunto
  const configured = !!(id && secret && (isStrava || subscription))

  function authorize(state) {
    const params = new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:'code',state})
    if (isStrava) params.set('scope','activity:write')
    return base+'/oauth/authorize?'+params
  }

  async function exchange(code,refresh) {
    const body = new URLSearchParams(refresh ?
      {grant_type:'refresh_token',refresh_token:refresh} :
      {grant_type:'authorization_code',code,redirect_uri:redirect})
    const headers = {}
    if (isStrava) {
      body.set('client_id',id)
      body.set('client_secret',secret)
    } else headers.Authorization = 'Basic '+Buffer.from(id+':'+secret).toString('base64')
    const response = await fetch(base+'/oauth/token',{method:'POST',body,headers,
      redirect:'error',signal:AbortSignal.timeout(20000)})
    if (!response.ok) {
      if ([400,401,403].includes(response.status)) throw new ProviderError(401,'Authorization failed. Reconnect in Settings.')
      throw new ProviderError(502,'Provider unavailable. Retry later.')
    }
    const result = await response.json()
    if (!result.access_token) throw new ProviderError(401,'Authorization failed.')
    return {access:result.access_token,refresh:result.refresh_token || refresh,
      expires:result.expires_at ? result.expires_at*1000 : Date.now()+1000*(result.expires_in || 3600)}
  }

  async function upload(token, bytes, signal, wait = delay) {
    const headers = {Authorization:'Bearer '+token}
    if (!isStrava) headers['Ocp-Apim-Subscription-Key'] = subscription
    const endpoint = isStrava ? strava+'/api/v3/uploads' : cloud
    async function api(url, options={}) {
      const result = await fetch(url,{headers,signal,redirect:'error',...options})
      if ([401,403].includes(result.status)) throw new ProviderError(401,'Check upload permission and reconnect.')
      if (!result.ok) throw new ProviderError(502,'Provider did not confirm the upload.')
      return result.json()
    }
    let job
    if (isStrava) {
      const body = new FormData()
      body.append('data_type','fit')
      body.append('trainer','1')
      body.append('file',new Blob([bytes]),'traini.fit')
      job = await api(endpoint,{method:'POST',body})
    } else {
      job = await api(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({notifyUser:false,privacy:'PRIVATE'})})
      if (!job.id || !['PUT','POST'].includes(job.method) || new URL(job.url).protocol!=='https:')
        throw new ProviderError(502,'Invalid Suunto upload instructions.')
      // Only the signed upload headers go to the provider's storage URL.
      const transfer = await fetch(job.url,{method:job.method,headers:job.headers,body:bytes,signal,redirect:'error'})
      if (!transfer.ok) throw new ProviderError(502,'Suunto transfer was not confirmed.')
    }
    const id = job.id_str || job.id
    for (let i=0;i<31;i++) {
      if (isStrava && job.activity_id || !isStrava && job.status==='PROCESSED') return 'uploaded'
      if (isStrava && /duplicate/i.test(job.error || '')) return 'duplicate'
      if (!id || job.error || job.status==='ERROR' || i===30) break
      await wait(isStrava?1500:5000,signal)
      job = await api(endpoint+'/'+encodeURIComponent(id))
    }
    throw new ProviderError(502,'Processing unconfirmed. Check the destination before retrying.')
  }
  return {configured,redirect,authorize,exchange,upload}
}

function delay(ms,signal) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const abort = ()=>{ clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(()=>{signal.removeEventListener('abort',abort); resolve()},ms)
    signal.addEventListener('abort',abort,{once:true})
  })
}
