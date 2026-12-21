import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { middleware } from './oauth.mjs'
import { sessionStore, rememberSeconds } from './sessionStore.mjs'

const env = {STRAVA_CLIENT_ID:'strava-id',STRAVA_CLIENT_SECRET:'fixture-secret',
  SUUNTO_CLIENT_ID:'suunto-id',SUUNTO_CLIENT_SECRET:'fixture-secret',SUUNTO_SUBSCRIPTION_KEY:'sub'}
const origin = 'http://localhost:5173'
let directory
const post = vi.fn()
const ok = value=>({ok:true,status:200,json:async()=>value})
beforeEach(()=>{
  directory = mkdtempSync(join(tmpdir(),'traini-test-'))
  vi.stubGlobal('fetch',post.mockReset())
})
afterEach(()=>{
  vi.unstubAllGlobals()
  vi.useRealTimers()
  rmSync(directory,{recursive:true,force:true})
})

function server(name,cookie='') {
  const handle = middleware(env,sessionStore(env,directory))
  return async action=>{
    const req = {url:'/api/traini/'+name+'/'+action,
      headers:{host:'localhost:5173',cookie,origin,'x-traini':'1'},
      method:action.startsWith('callback')?'GET':'POST',
      socket:{remoteAddress:'127.0.0.1'},
      async *[Symbol.asyncIterator]() {yield Buffer.from('00000000.FIT0000')}
    }
    const res = {
      setHeader(k,v){if(k==='Set-Cookie'){cookie=v.split(';')[0];this.cookie=cookie;this.attributes=v}},
      end(body){this.body=body},on(){}
    }
    await handle(req,res,()=>{throw Error('Missing handler')})
    return res
  }
}
async function authorize(name,remember=true,expires=3600) {
  const browser = server(name)
  const start = await browser(remember?'connect?remember=1':'connect')
  expect(readdirSync(directory)).toEqual([])
  const state = new URL(JSON.parse(start.body).url).searchParams.get('state')
  post.mockResolvedValueOnce(ok({access_token:'sample-access',refresh_token:'sample-refresh',expires_in:expires}))
  const callback = await browser('callback?scope=activity:write&code=sample&state='+state)
  expect(callback.body).toContain('Connected')
  return {cookie:start.cookie,callback}
}
it.each(['strava','suunto'])('restores encrypted %s sessions only with the matching cookie and deletes on disconnect',async name=>{
  const {cookie,callback}=await authorize(name)
  expect(callback.attributes).toContain('Max-Age='+rememberSeconds)
  expect(callback.attributes).toContain('HttpOnly')
  const files = readdirSync(directory)
  expect(files).toHaveLength(1)
  const path = join(directory,files[0])
  if (process.platform!=='win32') expect(statSync(path).mode & 0o777).toBe(0o600)
  const raw = readFileSync(path).toString()
  for (const value of ['sample-access','sample-refresh',cookie.split('=')[1]]) expect(raw).not.toContain(value)
  expect(JSON.parse((await server(name)('status')).body).connected).toBe(false)
  const restarted = server(name,cookie)
  expect(JSON.parse((await restarted('status')).body)).toMatchObject({connected:true,rememberedUntil:expect.any(Number)})
  expect(post).toHaveBeenCalledOnce()
  await restarted('disconnect')
  expect(readdirSync(directory)).toEqual([])
  expect(JSON.parse((await server(name,cookie)('status')).body).connected).toBe(false)
})
it('keeps temporary sessions entirely in memory',async()=>{
  const {cookie,callback}=await authorize('suunto',false)
  expect(callback.attributes).toBeUndefined()
  expect(readdirSync(directory)).toEqual([])
  expect(JSON.parse((await server('suunto',cookie)('status')).body).connected).toBe(false)
})
it('does not restore expired or corrupted files',async()=>{
  vi.useFakeTimers()
  const {cookie}=await authorize('strava')
  vi.advanceTimersByTime((rememberSeconds+1)*1000)
  expect(JSON.parse((await server('strava',cookie)('status')).body).connected).toBe(false)
  expect(readdirSync(directory)).toEqual([])
  const second=await authorize('suunto')
  writeFileSync(join(directory,readdirSync(directory)[0]),'invalid')
  expect(JSON.parse((await server('suunto',second.cookie)('status')).body).connected).toBe(false)
})
it('records rotated refresh tokens before uploading and uses them after restart',async()=>{
  const {cookie}=await authorize('strava',true,1)
  post.mockResolvedValueOnce(ok({access_token:'next',refresh_token:'rotated',expires_in:10}))
    .mockResolvedValueOnce(ok({activity_id:12}))
    .mockResolvedValueOnce(ok({access_token:'last',expires_in:3600}))
    .mockResolvedValueOnce(ok({activity_id:13}))
  for (let i=0;i<2;i++) expect((await server('strava',cookie)('upload')).statusCode).toBe(200)
  expect(post.mock.calls[3][1].body.get('refresh_token')).toBe('rotated')
})
