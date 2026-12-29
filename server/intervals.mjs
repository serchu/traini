const root = 'https://intervals.icu/api/v1/athlete/0/'
const day = /^\d{4}-\d{2}-\d{2}$/

// Called only after loopback, method, origin and custom header checks.
export async function intervals(req,res,url,action,key,reply) {
  const configured = !!key && /^[!-~]+$/.test(key)
  if (action==='status') return reply(200,{configured})
  if (!configured) return reply(401,{})
  const controller = new AbortController()
  res.on('close',()=>controller.abort())
  const options = {
    headers:{Authorization:'Basic '+Buffer.from('API_KEY:'+key).toString('base64'),Accept:'application/json'},
    redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])
  }
  let response
  if (action==='calendar') {
    const oldest = url.searchParams.get('oldest')
    const newest = url.searchParams.get('newest')
    if (!day.test(oldest) || !day.test(newest) || Date.parse(newest)-Date.parse(oldest)!==13*86400000)
      return reply(400,{})
    const query = new URLSearchParams({category:'WORKOUT',resolve:'true',oldest,newest})
    response = await fetch(root+'events?'+query,options)
  } else {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size+=chunk.length
      if (size>16*1024*1024) return reply(413,{})
      chunks.push(chunk)
    }
    const bytes = Buffer.concat(chunks)
    if (bytes.length<16 || bytes.toString('ascii',8,12)!=='.FIT') return reply(400,{})
    const body = new FormData()
    body.append('file',new Blob([bytes],{type:'application/octet-stream'}),'traini.fit')
    response = await fetch(root+'activities',{...options,method:'POST',body})
  }
  if (!response.ok) return reply(response.status,{})
  return reply(response.status,await response.json())
}
