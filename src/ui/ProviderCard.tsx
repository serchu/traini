import { useEffect, useState } from 'react'
import type { OAuthService } from '../domain/destinations'
import { connect, connection, disconnect, type Connection } from '../transport/oauth'
import { providerQueues } from '../uploadQueue'

export function ProviderCard({name,paused}:{name:OAuthService;paused:boolean}) {
  const queue = providerQueues[name]
  const [info,setInfo] = useState<Connection>()
  const [error,setError] = useState('')
  const [remember,setRemember] = useState(false)
  const [retryDisconnect,setRetryDisconnect] = useState(false)
  const [busy,setBusy] = useState(false)
  const pending = queue.pending
  const callbackOrigin = info?.redirect ? new URL(info.redirect).origin : undefined
  const wrongOrigin = callbackOrigin && callbackOrigin !== window.location.origin
  useEffect(()=>{
    let current = true
    connection(name).then(state=>{
      if (!current) return
      setInfo(state)
      if (state.connected && !queue.connected) queue.authorize('session')
      if (!state.connected && queue.connected) queue.disconnect()
    }).catch(()=>{if (current) setError('Use the TrainiApp local Vite server on localhost.')})
    return ()=>{current=false}
  },[name,queue])

  async function toggle() {
    setError('')
    setBusy(true)
    const disconnecting = queue.connected || retryDisconnect
    try {
      if (disconnecting) {
        queue.disconnect()
        await disconnect(name)
        setRetryDisconnect(false)
        setInfo(value=>value && {...value,connected:false,rememberedUntil:undefined})
        setRemember(false)
      } else {
        const state = await connect(name,remember)
        setInfo(state)
        queue.authorize('session')
      }
    } catch {
      setRetryDisconnect(disconnecting)
      setError(disconnecting ? 'Disconnect unconfirmed. Retry before leaving this device.' : 'Could not complete authorization. Check popup permissions, the callback URL and provider settings.')
    } finally { setBusy(false) }
  }
  return <section className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">{name}</h3>
      <span className={queue.connected?'text-emerald-300':'text-slate-400'}>
        {retryDisconnect?'Disconnect unconfirmed':queue.connected?'● Connected':busy?'Authorizing…':info?.configured===false?'Setup required':'Disconnected'}
      </span>
    </div>
    <p>{name==='Suunto'?'Private activities, notifications off.':'Uses your Strava activity privacy settings.'} Connecting enables uploads for queued rides and preselects this service at finish.</p>
    {!queue.connected && info && <details open={!info.configured}>
      <summary className="cursor-pointer">OAuth setup</summary>
      {!info.configured && <p>Configure {name} credentials on the local server and restart it. See README.</p>}
      <p className="break-all">Callback URL · {info.redirect}</p>
    </details>}
    {queue.connected ? <p>{info?.rememberedUntil ?
      'Remembered until '+new Date(info.rememberedUntil).toLocaleDateString() : 'Temporary session'}</p> :
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={remember} disabled={busy || paused || !info?.configured}
          onChange={event=>setRemember(event.target.checked)}/>
        Remember on this device for 30 days
      </label>}
    {wrongOrigin && <p role="alert">Open TrainiApp at {callbackOrigin} to connect {name}.</p>}
    <button className={queue.connected?'':'primary'} disabled={busy || (!queue.connected && !retryDisconnect && (paused || wrongOrigin || !info?.configured))}
      onClick={toggle}>{retryDisconnect?'Retry disconnect':queue.connected?'Disconnect':'Connect '+name}</button>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    <p role="status">{queue.current?'Uploading…':queue.message || (paused?'Uploads paused':pending.length+' queued')}</p>
    {queue.failed && queue.connected && <button disabled={paused} onClick={()=>queue.retry()}>Continue queue</button>}
    {pending.map(id=><div key={id} className="flex justify-between gap-2">
      <span>{new Date(id).toLocaleString()}</span>
      <button disabled={queue.current===id} onClick={()=>queue.remove(id)}>Remove from queue</button>
    </div>)}
  </section>
}
