import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { middleware } from './oauth.mjs'
import { provider } from './providers.mjs'

const origin='http://localhost:5173'
const env = {STRAVA_CLIENT_ID:'s1',STRAVA_CLIENT_SECRET:'secret1',SUUNTO_CLIENT_ID:'s2',
  SUUNTO_REDIRECT_URI:'http://localhost:5173/api/traini/suunto/callback',SUUNTO_CLIENT_SECRET:'secret2',SUUNTO_SUBSCRIPTION_KEY:'sub'}
const request = vi.fn()
beforeEach(()=>{ vi.stubGlobal('fetch',request.mockReset()) })
afterEach(()=>vi.unstubAllGlobals())
const ok = data=>({ok:true,status:200,json:async()=>data})
function browser(config = env) {
  const handle = middleware(config)
  let cookie=''
  return async (url,source=origin)=>{
    const req = {url:'/api/traini/'+url,socket:{remoteAddress:'127.0.0.1'},
      headers:{host:'localhost:5173',origin:source,'x-traini':'1',cookie},
      method:url.includes('callback')?'GET':'POST'}
    const response = {
      setHeader(k,v){if(k==='Set-Cookie') cookie=v.split(';')[0]},
      end(body){ this.body=body }
    }
    await handle(req,response,()=>{throw Error('Missing handler')})
    return response
  }
}

it.each(['strava','suunto'])('handles %s OAuth with one-use state, private tokens and disconnect',async name=>{
  const visit = browser()
  const start = await visit(name+'/connect')
  const url = new URL(JSON.parse(start.body).url)
  const redirect = name==='suunto'?'http://localhost:5173/api/traini/suunto/callback':origin+'/api/traini/strava/callback'
  expect(url.searchParams.get('redirect_uri')).toBe(redirect)
  expect(start.body).not.toContain('secret')
  const callback = name+'/callback?code=example&scope=activity:write&state='
  expect((await visit(callback+'wrong')).statusCode).toBe(403)
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(ok({access_token:'access-value',refresh_token:'refresh-value',expires_in:3600}))
  const valid = callback+url.searchParams.get('state')
  expect((await visit(valid)).body).toContain('Connected')
  expect(request.mock.calls[0][1].body.get('redirect_uri')).toBe(redirect)
  expect((await visit(valid)).statusCode).toBe(403)
  const status = await visit(name+'/status')
  expect(status.body).not.toContain('access-value')
  expect(JSON.parse(status.body).connected).toBe(true)
  await visit(name+'/disconnect')
  expect(JSON.parse((await visit(name+'/status')).body).connected).toBe(false)
})

it('rejects cross-origin calls and missing Strava write permission',async()=>{
  const visit=browser()
  expect((await visit('strava/connect','https://other.invalid')).statusCode).toBe(403)
  const start = await visit('strava/connect')
  const state = new URL(JSON.parse(start.body).url).searchParams.get('state')
  expect((await visit('strava/callback?code=x&scope=read&state='+state)).statusCode).toBe(403)
  expect(request).not.toHaveBeenCalled()
})

it('refreshes access with the provider-specific credential format',async()=>{
  request.mockResolvedValue(ok({access_token:'fresh',expires_in:3600}))
  for (const name of ['strava','suunto']) {
    const tokens = await provider(name,env,origin).exchange(null,'refresh')
    expect(tokens.access).toBe('fresh')
    const options = request.mock.calls.at(-1)[1]
    expect(options.body.get('grant_type')).toBe('refresh_token')
    if(name==='suunto') expect(options.headers.Authorization).toMatch(/^Basic /)
    else expect(options.body.get('client_secret')).toBe('secret1')
  }
})

it('sends Strava a FIT and waits for an activity ID or explicit duplicate',async()=>{
  const p = provider('strava',env,origin)
  request.mockResolvedValueOnce(ok({id_str:'123'})).mockResolvedValueOnce(ok({activity_id:222}))
  const args = ['access',Buffer.from('test'),new AbortController().signal,async()=>{}]
  expect(await p.upload(...args)).toBe('uploaded')
  expect(request.mock.calls[0][1].body.get('data_type')).toBe('fit')
  expect(request.mock.calls[1][0]).toMatch(/uploads\/123$/)
  request.mockResolvedValueOnce(ok({error:'duplicate of activity 222'}))
  expect(await p.upload(...args)).toBe('duplicate')
})

it('keeps Suunto private, sends only signed headers to storage and polls for PROCESSED',async()=>{
  const p = provider('suunto',env,origin)
  const signed = {method:'PUT',url:'https://storage.invalid/file',headers:{signed:'yes'},id:'42'}
  request.mockResolvedValueOnce(ok(signed)).mockResolvedValueOnce(ok({}))
    .mockResolvedValueOnce(ok({status:'PROCESSING'})).mockResolvedValueOnce(ok({status:'PROCESSED'}))
  const bytes = Buffer.from('test')
  expect(await p.upload('access',bytes,new AbortController().signal,async()=>{})).toBe('uploaded')
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({privacy:'PRIVATE',notifyUser:false})
  expect(request.mock.calls[1][1].headers).toEqual(signed.headers)
  expect(request.mock.calls[1][1].body).toBe(bytes)
  expect(request.mock.calls[3][0]).toMatch(/upload\/42$/)
})

it('shows the configured callback and prevents a cross-origin redirect',async()=>{
  const visit = browser({...env,SUUNTO_REDIRECT_URI:'http://localhost:4173/api/traini/suunto/callback'})
  expect(JSON.parse((await visit('suunto/status')).body).redirect).toBe('http://localhost:4173/api/traini/suunto/callback')
  expect((await visit('suunto/connect')).statusCode).toBe(409)
  expect(request).not.toHaveBeenCalled()
})

it('keeps Intervals credentials server-side and restricts local calendar and FIT requests',async()=>{
  const handle = middleware({INTERVALS_API_KEY:'private-test'})
  async function visit(path,originHeader=origin,bytes=Buffer.alloc(0)) {
    const req = {url:'/api/traini/intervals/'+path,method:'POST',socket:{remoteAddress:'127.0.0.1'},
      headers:{host:'localhost:5173',origin:originHeader,'x-traini':'1'},
      async *[Symbol.asyncIterator](){yield bytes}}
    const res = {setHeader(){},on(){},end(data){this.body=JSON.parse(data)}}
    await handle(req,res)
    return res
  }
  expect((await visit('status')).body).toEqual({configured:true})
  expect((await visit('upload','https://other.invalid')).statusCode).toBe(403)
  expect((await visit('upload')).statusCode).toBe(400)
  expect((await visit('calendar')).statusCode).toBe(400)
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(new Response('[]'))
  const calendar = await visit('calendar?oldest=2026-01-01&newest=2026-01-14')
  expect(calendar.body).toEqual([])
  expect(request.mock.calls[0][0]).toBe('https://intervals.icu/api/v1/athlete/0/events?category=WORKOUT&resolve=true&oldest=2026-01-01&newest=2026-01-14')
  request.mockResolvedValueOnce(new Response('[{"id":42}]',{status:201}))
  const upload = await visit('upload',origin,Buffer.from('12345678.FIT1234'))
  expect(upload.statusCode).toBe(201)
  expect(request.mock.calls[1][1].body.get('file').name).toBe('traini.fit')
  for(const [,init] of request.mock.calls) {
    expect(init.redirect).toBe('error')
    expect(init.headers.Authorization).toBe('Basic '+btoa('API_KEY:private-test'))
  }
})
