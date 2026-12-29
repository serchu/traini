import type { IntervalsKey } from '../transport/localIntervals'
import { CalendarPanel, type CalendarProps } from './CalendarPanel'
import { UploadPanel } from './UploadPanel'
import type { UploadQueue } from '../uploadQueue'
import { ProviderCard } from './ProviderCard'
import { oauthServices } from '../domain/destinations'

type Props = CalendarProps & { queue: UploadQueue; paused: boolean }

export function ConnectedServices({queue,paused,...calendar}:Props) {
  function connect(key:IntervalsKey) {
    if (key !== calendar.apiKey) queue.disconnect()
    calendar.setApiKey(key)
  }
  return <div role="region" aria-label="Connected services" className="space-y-3">
    <h2>Connected services</h2>
    <div className="rounded-2xl border border-slate-700 bg-[#1d222b] divide-y divide-slate-700">
      <CalendarPanel {...calendar} setApiKey={connect}/>
      <UploadPanel queue={queue} paused={paused} apiKey={calendar.apiKey}/>
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      {oauthServices.map(name=><ProviderCard key={name} name={name} paused={paused}/>)}
    </div>
  </div>
}
