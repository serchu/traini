import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const rememberSeconds = 30*24*60*60
const defaultDirectory = join(homedir(),'.local','state','trainiapp','oauth')

// Neither the browser cookie nor the stored file alone can recover provider tokens.
export function sessionStore(env, directory=defaultDirectory) {
  function location(sid,name,origin) {
    const scope = JSON.stringify(['traini-oauth-v1',name,origin,env[name.toUpperCase()+'_CLIENT_ID']])
    const digest = createHash('sha256').update(scope).update(sid).digest('hex')
    const key = hkdfSync('sha256',env[name.toUpperCase()+'_CLIENT_SECRET'],Buffer.from(sid,'hex'),scope,32)
    return {path:join(directory,digest+'.session'),key}
  }

  function save(sid,session) {
    const {name,origin,until,tokens} = session
    const {path,key} = location(sid,name,origin)
    mkdirSync(directory,{recursive:true,mode:0o700})
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm',key,iv)
    const body = Buffer.concat([cipher.update(JSON.stringify({until,tokens})),cipher.final()])
    const temp = path+'.'+randomBytes(8).toString('hex')+'.tmp'
    try {
      writeFileSync(temp,Buffer.concat([iv,cipher.getAuthTag(),body]),{mode:0o600,flag:'wx'})
      renameSync(temp,path)
    } finally { rmSync(temp,{force:true}) }
  }

  function load(sid,name,origin) {
    if (!sid || !/^[a-f0-9]{64}$/.test(sid)) return
    const {path,key} = location(sid,name,origin)
    let data
    try { data = readFileSync(path) } catch (e) {
      if (e.code==='ENOENT') return
      throw e
    }
    try {
      const decipher = createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      decipher.setAuthTag(data.subarray(12,28))
      const {tokens,until} = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString())
      if (until>Date.now() && tokens?.access) return {name,origin,until,tokens,remember:true}
    } catch { /* Invalid or obsolete credentials require a new authorization. */ }
    rmSync(path,{force:true})
  }

  function remove(sid,session) {
    rmSync(location(sid,session.name,session.origin).path,{force:true})
  }

  // Also expire orphaned files after a browser clears its cookies.
  function prune() {
    try {
      for (const file of readdirSync(directory)) {
        if (!/^[a-f0-9]{64}\.session$/.test(file)) continue
        const path = join(directory,file)
        if (Date.now()-statSync(path).mtimeMs>rememberSeconds*1000) rmSync(path,{force:true})
      }
    } catch { /* A missing or unavailable directory must not prevent offline rides. */ }
  }
  return {save,load,remove,prune}
}
