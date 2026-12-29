import { createServer } from 'node:http'
import { Duplex } from 'node:stream'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { handler, loadSite } from './http.mjs'
import { localApi } from './oauth.mjs'

let root, serve
const bundle = '/assets/index-AB_cd123.js'
beforeEach(()=>{
  root = mkdtempSync(join(tmpdir(),'traini-http-'))
  mkdirSync(join(root,'dist/assets'),{recursive:true})
  writeFileSync(join(root,'dist/index.html'),'<script src="'+bundle+'"></script>')
  writeFileSync(join(root,'dist',bundle),'original')
  writeFileSync(join(root,'.env'),'INTERVALS_API_KEY=test-only')
  vi.stubEnv('HOME',root)
  serve = handler(loadSite(root),localApi(root))
})
afterEach(()=>{ vi.unstubAllEnvs(); rmSync(root,{recursive:true,force:true}) })

// Use the Node HTTP parser and response writer without binding a network port.
async function request(path,method='GET',host='localhost:5173',extra='') {
  const chunks = []
  const socket = new Duplex({
    read(){},
    write(chunk,encoding,done){ chunks.push(chunk); done() }
  })
  socket.remoteAddress = '127.0.0.1'
  const server = createServer(serve)
  const finished = once(socket,'finish')
  server.emit('connection',socket)
  socket.push(method+' '+path+' HTTP/1.1\r\nHost: '+host+'\r\nConnection: close\r\n'+extra+'\r\n')
  await finished
  socket.destroy()
  server.close()
  return Buffer.concat(chunks).toString()
}

it('serves the boot snapshot and refreshes HTML while caching hashed assets',async()=>{
  writeFileSync(join(root,'dist',bundle),'rebuilt')
  expect(await request('/')).toContain('Cache-Control: no-cache')
  expect(await request('/index.html')).toContain(bundle)
  const asset = await request(bundle+'?v=1')
  expect(asset).toContain('immutable')
  expect(asset).toContain('original')
  expect(await request(bundle,'HEAD')).not.toContain('original')
  expect(await request('/health')).toContain('{"status":"ok"}')
})

it('rejects unknown hosts, methods, private files and paths outside the asset list',async()=>{
  expect(await request('/','GET','other.test:5173')).toContain('403 Forbidden')
  expect(await request('/','POST')).toContain('405 Method Not Allowed')
  for (const path of ['/.env','/server/index.mjs','/suunto_sync/tokens.json','/../.env','/%2e%2e/.env','/assets/secret.js'])
    expect(await request(path)).toContain('404 Not Found')
  rmSync(join(root,'dist',bundle))
  symlinkSync(join(root,'.env'),join(root,'dist',bundle))
  expect(()=>loadSite(root)).toThrow('symlink')
})

it('mounts the local API behind the same origin checks and never exposes the configured key',async()=>{
  const path = '/api/traini/intervals/status'
  expect(await request(path,'POST')).toContain('403 Forbidden')
  const response = await request(path,'POST','localhost:5173','Origin: http://localhost:5173\r\nX-Traini: 1\r\n')
  expect(response).toContain('{"configured":true}')
  expect(response).not.toContain('test-only')
  expect(response).toContain('Cache-Control: no-store')
})
