import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { UploadQueue } from '../uploadQueue'
import { ConnectedServices } from './ConnectedServices'

function render(apiKey='',paused=false) {
  vi.stubGlobal('navigator',{onLine:true})
  const queue = new UploadQueue()
  return renderToStaticMarkup(<ConnectedServices apiKey={apiKey} setApiKey={vi.fn()}
    queue={queue} paused={paused} disabled={paused} preview={vi.fn()} change={vi.fn()}/>)
}

afterEach(()=>vi.unstubAllGlobals())

it('keeps uploads disabled until connected and offers provider authorization',()=>{
  const html = render()
  expect(html).toContain('Connect &amp; sync')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Enable uploads/)
  expect(html).toContain('Connect Strava')
  expect(html).toContain('Connect Suunto')
  expect(html).not.toContain('Manual FIT')
})

it('offers separate upload authorization without rendering credentials',()=>{
  const html = render('example-private-key')
  expect(html).not.toContain('example-private-key')
  expect(html).toContain('Calendar connected')
  expect(html).toContain('>Disconnect</button>')
  expect(html).toMatch(/<button class="primary">Enable uploads/)
})

it('blocks sync and upload authorization during rides',()=>{
  const html = render('example-private-key',true)
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Sync calendar/)
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Enable uploads/)
})
