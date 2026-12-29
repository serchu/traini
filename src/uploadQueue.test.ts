import { localIntervals } from './transport/localIntervals'
import { syncCalendar } from './transport/intervals'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Decoder, Stream } from '@garmin/fitsdk'
import { UploadQueue } from './uploadQueue'
import { uploadFit } from './transport/upload'
import type { Activity } from './session'

const activity:Activity = {
  startedAt:'2026-12-20T08:30:00Z',simulated:false,pauses:[],ftp:220,
  wallMs:1000,durationMs:1000,averageWatts:152,averageBpm:141,normalizedWatts:undefined,
  intensityFactor:undefined,tss:undefined,joules:152,
  samples:[{wallMs:0,elapsedMs:0,watts:152,bpm:141,rpm:85}]
}
const id = activity.startedAt
const key = 'example-key'
const online = {onLine:true}
const post = vi.fn()
const response = (status:number,body:unknown=[])=>({status,json:async()=>body})
const queue = ()=>new UploadQueue(async()=>activity)

beforeEach(()=>{
  const storage:Record<string,string> = {}
  vi.stubGlobal('localStorage',Object.assign(storage,{
    getItem:(k:string)=>storage[k]??null,
    setItem:(k:string,v:string)=>storage[k]=v,
    removeItem:(k:string)=>delete storage[k]
  }))
  online.onLine = true
  vi.stubGlobal('navigator',online)
  vi.stubGlobal('fetch',post.mockReset())
})
afterEach(()=>vi.unstubAllGlobals())

it('posts a Garmin-decodable FIT file and keeps the key out of the URL',async()=>{
  post.mockResolvedValue(response(201,[{id:'i12'}]))
  await expect(uploadFit(activity,key,new AbortController().signal)).resolves.toBe('uploaded')
  const [url,init] = post.mock.calls[0]
  expect(url).toBe('https://intervals.icu/api/v1/athlete/0/activities')
  expect(init).toMatchObject({method:'POST',credentials:'omit',redirect:'error',
    headers:{Authorization:'Basic '+btoa('API_KEY:'+key)}})
  const file = init.body.get('file')
  expect(file.name).toMatch(/\.fit$/)
  const decoder = new Decoder(Stream.fromByteArray(new Uint8Array(await file.arrayBuffer())))
  expect(decoder.checkIntegrity()).toBe(true)
  expect(decoder.read().messages.recordMesgs?.[0]).toMatchObject({power:152,heartRate:141})
})

it('persists offline items once, requires reauthorization and recognizes duplicates',async()=>{
  online.onLine=false
  const q = queue()
  q.setPaused(false)
  q.authorize(key)
  q.add(activity)
  q.add(activity)
  expect(q.pending).toEqual([id])
  expect(JSON.stringify(localStorage)).not.toContain(key)
  const fresh = queue()
  online.onLine=true
  fresh.setPaused(false)
  expect(post).not.toHaveBeenCalled()
  post.mockResolvedValue(response(200))
  fresh.authorize(key)
  await vi.waitFor(()=>expect(fresh.status(id)).toBe('duplicate'))
  fresh.add(activity)
  expect(fresh.pending).toEqual([])
  expect(post).toHaveBeenCalledOnce()
})

it('blocks simulation and supports removing a queued ride',async()=>{
  const q = queue()
  q.add({...activity,simulated:true})
  expect(q.pending).toEqual([])
  q.add(activity)
  q.remove(id)
  q.authorize(key)
  q.setPaused(false)
  await expect(uploadFit({...activity,simulated:true},key,new AbortController().signal)).rejects.toThrow()
  expect(post).not.toHaveBeenCalled()
})

it('holds failures for explicit retry and drops rejected credentials',async()=>{
  post.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(response(503))
    .mockResolvedValueOnce(response(201,[{id:'i5'}]))
  const q = queue()
  q.add(activity)
  q.setPaused(false)
  q.authorize(key)
  await vi.waitFor(()=>expect(q.failed).toBe(true))
  expect(q.connected).toBe(false)
  q.authorize('valid')
  await vi.waitFor(()=>expect(q.failed).toBe(true))
  expect(q.pending).toEqual([id])
  q.retry()
  await vi.waitFor(()=>expect(q.status(id)).toBe('uploaded'))
  expect(post).toHaveBeenCalledTimes(3)
})

it('cancels the upload when a ride starts and resumes only when idle',async()=>{
  post.mockImplementationOnce((_,options)=>new Promise((_,reject)=>{
    options.signal.addEventListener('abort',()=>reject(Error('aborted')))
  })).mockResolvedValueOnce(response(201,[{id:'i1'}]))
  const q = queue()
  q.add(activity)
  q.authorize(key)
  expect(post).not.toHaveBeenCalled()
  q.setPaused(false)
  await vi.waitFor(()=>expect(post).toHaveBeenCalledOnce())
  q.setPaused(true)
  await vi.waitFor(()=>expect(q.current).toBeUndefined())
  expect(q.pending).toEqual([id])
  q.setPaused(false)
  await vi.waitFor(()=>expect(q.status(id)).toBe('uploaded'))
})

it('isolates provider statuses and never retries ambiguous OAuth uploads automatically',async()=>{
  const send = vi.fn().mockRejectedValue(new Error('interrupted'))
  const suunto = new UploadQueue(async()=>activity,send,'Suunto')
  const strava = new UploadQueue(async()=>activity,vi.fn().mockResolvedValue('uploaded'),'Strava')
  for(const q of [suunto,strava]) {
    q.authorize('session')
    q.add(activity)
    q.setPaused(false)
  }
  await vi.waitFor(()=>expect(suunto.failed).toBe(true))
  expect(suunto.status(id)).toBe('review')
  expect(strava.status(id)).toBe('uploaded')
  expect(queue().status(id)).toBeUndefined()
  suunto.retry()
  suunto.add(activity)
  expect(send).toHaveBeenCalledOnce()
})

it('sends identical FIT bytes to each destination and isolates duplicate results across reloads',async()=>{
  const {providerUpload} = await import('./transport/oauth')
  const payloads = new Map<string,Uint8Array>()
  post.mockImplementation(async (url:string,options:RequestInit)=>{
    const file = options.body instanceof FormData ? options.body.get('file') : options.body
    if (!(file instanceof Blob)) throw Error('Expected FIT payload')
    payloads.set(url,new Uint8Array(await file.arrayBuffer()))
    if (url.startsWith('https://intervals.icu/')) return response(201,[{id:'i12'}])
    return {ok:true,...response(200,{status:url.includes('strava')?'duplicate':'uploaded'})}
  })
  const destinations = ()=>[queue(),
    new UploadQueue(async()=>activity,providerUpload('Strava'),'Strava'),
    new UploadQueue(async()=>activity,providerUpload('Suunto'),'Suunto')]
  for (let round=0;round<2;round++) {
    const queues = destinations()
    for (const q of queues) {
      q.authorize(key)
      q.setPaused(false)
      q.add(activity)
    }
    await vi.waitFor(()=>expect(queues.map(q=>q.status(id))).toEqual(['uploaded','duplicate','uploaded']))
  }
  expect(post).toHaveBeenCalledTimes(3)
  expect(payloads.size).toBe(3)
  const fit = payloads.get('https://intervals.icu/api/v1/athlete/0/activities')
  expect(payloads.get('/api/traini/strava/upload')).toEqual(fit)
  expect(payloads.get('/api/traini/suunto/upload')).toEqual(fit)
})

it('routes server-managed sync and uploads locally without browser authorization headers',async()=>{
  post.mockResolvedValueOnce(new Response('[]')).mockResolvedValueOnce(response(201,[{id:'i12'}]))
  const signal = new AbortController().signal
  await syncCalendar(localIntervals,signal)
  await expect(uploadFit(activity,localIntervals,signal)).resolves.toBe('uploaded')
  expect(post.mock.calls[0][0]).toMatch(/^\/api\/traini\/intervals\/calendar\?/)
  expect(post.mock.calls[1][0]).toBe('/api/traini/intervals/upload')
  expect(post.mock.calls[1][1].body).toBeInstanceOf(Blob)
  for(const [,init] of post.mock.calls) expect(init.headers).toEqual({'X-Traini':'1'})
})
