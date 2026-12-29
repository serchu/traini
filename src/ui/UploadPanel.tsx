import type { IntervalsKey } from '../transport/localIntervals'
import type { UploadQueue } from '../uploadQueue'

export function UploadPanel({queue,paused,apiKey}:{apiKey:IntervalsKey; queue:UploadQueue; paused:boolean}) {
  const pending = queue.pending
  return <section className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2">
      <h2>Activity uploads</h2>
      <span>{pending.length} queued · {paused?'Paused':!navigator.onLine?'Offline':queue.current?'Uploading…':
        queue.connected?'Enabled for this tab':'Disabled'}</span>
    </div>
    <p>Enabling uploads sends all queued FIT files, including power and heart rate, to the account for this key. Uploads wait until the ride ends. Upload permission lasts for this tab until reload or disconnect.</p>
    <p>When enabled, Intervals.icu is checked by default in the paused activity summary. Uncheck it to skip a ride.</p>
    {queue.connected ? <button onClick={()=>queue.disconnect()}>Disable uploads</button> :
      <button className="primary" disabled={paused || !apiKey} onClick={()=>queue.authorize(apiKey)}>Enable uploads</button>}
    {!apiKey && <p>Connect Intervals.icu above to enable uploads.</p>}
    {paused && <p>Switch to Web Bluetooth and finish recording and trainer control to upload.</p>}
    {queue.message && <p role="status">{queue.message}</p>}
    {queue.failed && queue.connected && <button disabled={paused || !!queue.current} onClick={()=>queue.retry()}>Retry uploads</button>}
    {pending.map(id=><div key={id} className="flex items-center justify-between gap-2">
      <span>{new Date(id).toLocaleString()} · {queue.current===id?'Sending…':'Queued'}</span>
      <button disabled={queue.current===id} onClick={()=>queue.remove(id)}>Remove from queue</button>
    </div>)}
    {!pending.length && <p>Queue individual rides from Activity history below.</p>}
  </section>
}
