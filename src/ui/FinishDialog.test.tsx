import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Session } from '../session'
import { UploadQueue } from '../uploadQueue'
import { FinishDialog } from './FinishDialog'

it.each([true,false])('preselects only authorized upload services when connected=%s',connected=>{
  const session = new Session()
  session.simulated = false
  session.ride.start(0,125)
  session.ride.pause(1000)
  const queue = new UploadQueue()
  if (connected) queue.authorize('test')
  const confirm = vi.fn()
  const html = renderToStaticMarkup(<FinishDialog session={session} resume={vi.fn()} confirm={confirm} queue={queue}/>)
  expect(html.match(/type="checkbox"/g)).toHaveLength(3)
  expect(html.match(/checked=""/g)??[]).toHaveLength(connected?1:0)
  if (connected) expect(html).toMatch(/checked=""[^>]*\/><span>Intervals.icu/)
  expect(queue.current).toBeUndefined()
  expect(confirm).not.toHaveBeenCalled()
})

it('preselects all authorized destinations and defaults to no download',async()=>{
  const {providerQueues} = await import('../uploadQueue')
  const session = new Session()
  session.simulated = false
  session.ride.start(0,125)
  session.ride.pause(2000)
  const queue = new UploadQueue()
  for (const q of [queue,...Object.values(providerQueues)]) q.authorize('test')
  try {
    const html = renderToStaticMarkup(<FinishDialog session={session} resume={vi.fn()} confirm={vi.fn()} queue={queue}/>)
    expect(html.match(/checked=""/g)).toHaveLength(3)
    expect(html).toContain('value="none" selected=""')
    expect(html).not.toContain('Garmin Connect')
  } finally { for (const q of Object.values(providerQueues)) q.disconnect() }
})
