import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { handler, loadSite } from './http.mjs'
import { localApi } from './oauth.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
let files
try {
  files = loadSite(root)
} catch (error) {
  console.error('Cannot load dist. Run npm run build first.',error.message)
  process.exit(1)
}
const server = createServer(handler(files,localApi(root)))
server.on('error',error=>{
  console.error('TrainiApp server error:',error.code)
  process.exit(1)
})
server.listen(5173,'127.0.0.1',()=>console.log('TrainiApp ready at http://localhost:5173'))

let closing = false
function shutdown() {
  if (closing) return
  closing = true
  console.log('Stopping TrainiApp and draining requests')
  server.close(()=>process.exit(0))
  setTimeout(()=>process.exit(1),240000).unref()
}
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
