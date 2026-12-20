import type { Activity } from '../session'

// FIT protocol 1.0, little-endian definitions. Invalid values represent missing data.
const enumeration = 0, byte = 2, short = 0x84, long = 0x86, serial = 0x8c
type Fields = [number, number][]
const size = (type:number) => type === short ? 2 : type === long || type === serial ? 4 : 1

function crc(data:number[]) {
  let sum = 0
  for (const value of data) {
    sum ^= value
    for (let bit=0;bit<8;bit++) sum = (sum>>>1) ^ (sum&1 ? 0xa001 : 0)
  }
  return sum
}

export function encodeFit(a:Activity) {
  const bytes:number[] = [14,0x10,0x34,0x08,0,0,0,0,46,70,73,84]
  const put = (n:number,width:number) => {
    for(let i=0;i<width;i++) bytes.push((n>>>(8*i))&255)
  }
  function define(local:number, global:number, fields:Fields) {
    bytes.push(0x40|local,0,0)
    put(global,2)
    bytes.push(fields.length)
    for (const [id,type] of fields) bytes.push(id,size(type),type)
    return (...values:(number|undefined)[]) => {
      bytes.push(local)
      fields.forEach(([,type],i)=>{
        const width = size(type)
        const n = Math.round(values[i] ?? -1)
        put(n>=0 && n<2**(8*width)-1 ? n : -1,width)
      })
    }
  }

  const start = Math.floor(Date.parse(a.startedAt)/1000)-631065600
  const time = (ms:number) => start+Math.floor(ms/1000)
  const end = time(a.wallMs)
  // File ID, development manufacturer, indoor cycling.
  define(0,0,[[0,enumeration],[1,short],[2,short],[3,serial],[4,long]])(4,255,1,1,start)
  const event = define(1,21,[[253,long],[0,enumeration],[1,enumeration]])
  const record = define(2,20,[[253,long],[7,short],[3,byte],[4,byte]])
  event(start,0,0)
  let pause = 0
  function pausesUntil(ms:number) {
    while (pause<a.pauses.length && a.pauses[pause].end<=ms) {
      const p = a.pauses[pause++]
      event(time(p.start),0,4)
      event(time(p.end),0,0)
    }
  }
  // One measured sample per FIT second, preserving the original raw stream in JSON.
  let previous = -1
  for (const sample of a.samples) {
    pausesUntil(sample.wallMs)
    const at = time(sample.wallMs)
    if (sample.watts === null || at===previous) continue
    record(at,sample.watts,sample.bpm,sample.rpm)
    previous = at
  }
  pausesUntil(a.wallMs)
  event(end,0,4)

  const summary:Fields = [[254,short],[253,long],[0,enumeration],[1,enumeration],
    [2,long],[7,long],[8,long]]
  const lap = define(3,19,[...summary,[25,enumeration],[24,enumeration],[19,short],[15,byte]])
  lap(0,end,9,1,start,a.wallMs,a.durationMs,2,7,a.averageWatts,a.averageBpm)
  const session = define(4,18,[...summary,[5,enumeration],[6,enumeration],[25,short],[26,short],
    [20,short],[16,byte],[34,short],[35,short],[36,short],[45,short],[48,long]])
  session(0,end,8,1,start,a.wallMs,a.durationMs,2,6,0,1,a.averageWatts,a.averageBpm,
    a.normalizedWatts,a.tss===undefined?undefined:a.tss*10,
    a.intensityFactor===undefined?undefined:a.intensityFactor*1000,a.ftp,a.joules)
  define(5,34,[[253,long],[0,long],[1,short],[2,enumeration],[3,enumeration],[4,enumeration]])(
    end,a.durationMs,1,0,26,1)

  const length = bytes.length-12
  for (let i=0;i<4;i++) bytes[4+i]=(length>>>(8*i))&255
  const header = crc(bytes.slice(0,12))
  bytes.splice(12,0,header&255,header>>8)
  put(crc(bytes),2)
  return Uint8Array.from(bytes)
}
