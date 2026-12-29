import { intervals } from './intervals.mjs'
import { sessionStore, rememberSeconds } from './sessionStore.mjs'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { provider, ProviderError } from './providers.mjs'

const nonce = ()=>randomBytes(32).toString('hex')
const readEnv = path=>existsSync(path)?parseEnv(readFileSync(path,'utf8')):{}

export function middleware(env, store=sessionStore(env)) {
  const sessions = new Map()
  return async (req,res,next)=>{
    if (!req.url.startsWith('/api/traini/')) return next()
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Type','application/json')
    function reply(status,data) { res.statusCode=status; res.end(JSON.stringify(data)) }
    try {
      const host = req.headers.host
      if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) ||
        !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))
        return reply(403,{error:'Use localhost.'})
      const origin = (req.socket.encrypted?'https://':'http://')+host
      const url = new URL(req.url,origin)
      const route = /^\/api\/traini\/(strava|suunto)\/(connect|callback|status|disconnect|upload)$/.exec(url.pathname)
      const local = /^\/api\/traini\/intervals\/(status|calendar|upload)$/.exec(url.pathname)
      if (!route && !local) return reply(404,{})
      const [,name,action] = route ?? [null,'intervals',local[1]]
      if (action==='callback' ? req.method!=='GET' :
        req.method!=='POST' || req.headers.origin!==origin || req.headers['x-traini']!=='1')
        return reply(403,{})
      if (local) return await intervals(req,res,url,action,env.INTERVALS_API_KEY?.trim(),reply)
      const p = provider(name,env,origin)
      const cookie = 'traini_'+name+'_'+url.port
      const sid = (req.headers.cookie||'').split('; ').find(c=>c.startsWith(cookie+'='))?.slice(cookie.length+1)
      for (const [k,v] of sessions) if (v.until<Date.now()) sessions.delete(k)
      if (p.configured && sid && !sessions.has(sid)) {
        const restored = store.load(sid,name,origin)
        if (restored) sessions.set(sid,restored)
      }
      const entry = sessions.get(sid)
      const session = entry?.name===name && entry.origin===origin ? entry : undefined
      function forget() {
        if (session?.remember && session.tokens) store.remove(sid,session)
        sessions.delete(sid)
      }
      if (action==='status') return reply(200,{configured:p.configured,redirect:p.redirect,
        connected:!!session?.tokens,rememberedUntil:session?.tokens && session.remember ? session.until : undefined})
      if (action==='disconnect') {
        if (session) forget()
        res.setHeader('Set-Cookie',cookie+'=; HttpOnly; SameSite=Lax; Path=/api/traini/; Max-Age=0')
        return reply(200,{})
      }
      if (!p.configured) return reply(503,{error:'Missing provider configuration.'})
      if (action==='connect') {
        if (p.redirect!==origin+url.pathname.replace('/connect','/callback'))
          return reply(409,{error:'Open TrainiApp on the registered callback origin.'})
        if (session) forget()
        const state = nonce(), key = nonce()
        const remember = url.searchParams.get('remember')==='1'
        sessions.set(key,{name,origin,state,remember,until:Date.now()+600000})
        res.setHeader('Set-Cookie',cookie+'='+key+'; HttpOnly; SameSite=Lax; Path=/api/traini/')
        return reply(200,{url:p.authorize(state)})
      }
      if (action==='callback') {
        const query = url.searchParams
        if (!session?.state || query.get('state')!==session.state)
          return reply(403,{error:'Expired or invalid authorization. Connect again.'})
        delete session.state
        if (!query.get('code') || (name==='strava' && !query.get('scope')?.split(',').includes('activity:write')))
          return reply(403,{error:'Upload permission was not granted. Close this window and reconnect.'})
        const tokens = await p.exchange(query.get('code'))
        if (sessions.get(sid)!==session) return reply(403,{error:'Authorization cancelled.'})
        const until = Date.now()+(session.remember ? rememberSeconds*1000 : 86400000)
        if (session.remember) {
          store.save(sid,{...session,tokens,until})
          res.setHeader('Set-Cookie',cookie+'='+sid+'; HttpOnly; SameSite=Lax; Path=/api/traini/; Max-Age='+rememberSeconds)
        }
        Object.assign(session,{tokens,until})
        res.setHeader('Content-Type','text/html; charset=utf-8')
        return res.end('<title>TrainiApp</title>Connected. You can close this window.<script>history.replaceState(null,"","/");window.close()</script>')
      }
      if (!session?.tokens) return reply(401,{error:'Reconnect in Settings.'})
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size+=chunk.length
        if (size>16*1024*1024) return reply(413,{})
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      if (bytes.length<16 || bytes.toString('ascii',8,12)!=='.FIT') return reply(400,{error:'Expected a FIT file.'})
      const controller = new AbortController()
      res.on('close',()=>controller.abort())
      if (session.tokens.expires <= Date.now()+60000) {
        if (!session.tokens.refresh) { forget(); return reply(401,{error:'Reconnect in Settings.'}) }
        try {
          session.refreshing ??= p.exchange(null,session.tokens.refresh)
          const tokens = await session.refreshing
          if (sessions.get(sid)!==session) return reply(401,{})
          session.tokens = tokens
          if (session.remember) store.save(sid,session)
        } catch (error) {
          if (error.status===401) forget()
          throw error
        } finally { delete session.refreshing }
      }
      if (sessions.get(sid)!==session || res.destroyed) return reply(401,{})
      const status = await p.upload(session.tokens.access,bytes,
        AbortSignal.any([controller.signal,AbortSignal.timeout(210000)]))
      return reply(200,{status})
    } catch (e) {
      if (res.destroyed) return
      if (e instanceof ProviderError) return reply(e.status,{error:e.message})
      reply(502,{error:'Provider request unconfirmed. Check the service before retrying.'})
    }
  }
}

export function localApi(root) {
  const env = {...readEnv(join(root,'.env')),...process.env}
  const store = sessionStore(env)
  store.prune()
  return middleware(env,store)
}

export function localOAuth() {
  function install(server) {
    if (server.config.mode!=='test') server.middlewares.use(localApi(server.config.root))
  }
  return {name:'traini-local-oauth',configureServer:install,configurePreviewServer:install}
}
