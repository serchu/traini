import { readFileSync, realpathSync } from 'node:fs'
import { extname, join } from 'node:path'

const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png'
}

// Take a snapshot before listening. Rebuilding dist cannot mix versions in a running process.
export function loadSite(root) {
  const dist = join(realpathSync(root),'dist')
  const files = new Map()
  function add(path) {
    const file = join(dist,path)
    if (realpathSync(file)!==file) throw Error('Unexpected symlink in production build')
    const body = readFileSync(file)
    if (!body.length) throw Error('Empty production asset')
    files.set(path,{body,type:types[extname(path)]})
    return body
  }
  const html = add('/index.html').toString()
  files.set('/',files.get('/index.html'))
  for (const match of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    const path = match[1]
    if (!/^\/(?:assets\/[\w-]+-[\w-]{8,}\.(?:js|css)|traini\.(?:png|svg))$/.test(path))
      throw Error('Unexpected production asset in index.html')
    add(path)
  }
  if (![...files.keys()].some(path=>path.endsWith('.js'))) throw Error('Missing production entry point')
  return files
}

export function handler(files,api) {
  return async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    function fail(status) { res.statusCode=status; res.end() }
    if (!['localhost:5173','127.0.0.1:5173'].includes(req.headers.host)) return fail(403)
    if (req.url.startsWith('/api/traini/')) {
      try { await api(req,res,()=>fail(404)) }
      catch { if (!res.headersSent) fail(500); else res.destroy() }
      return
    }
    if (req.method!=='GET' && req.method!=='HEAD') {
      res.setHeader('Allow','GET, HEAD')
      return fail(405)
    }
    const path = req.url.split('?',1)[0]
    if (path==='/health') {
      res.setHeader('Content-Type','application/json')
      return res.end(req.method==='HEAD' ? undefined : '{"status":"ok"}')
    }
    const asset = files.get(path)
    if (!asset) return fail(404)
    res.setHeader('Cache-Control',path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.setHeader('Content-Type',asset.type)
    res.setHeader('Content-Length',asset.body.length)
    res.end(req.method==='HEAD' ? undefined : asset.body)
  }
}
