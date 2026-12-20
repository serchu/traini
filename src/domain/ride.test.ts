import { expect, it } from 'vitest'
import { presets, Ride } from './ride'

it('weights irregular measurements by time and includes coasting', () => {
  const ride = new Ride()
  ride.start(0, 100)
  ride.sample(2000, 200)
  ride.sample(3000, 0)
  expect(ride.stats(4000)).toMatchObject({ average:100, smooth:100, elapsed:4000 })
  expect(ride.stats(5000)).toMatchObject({ average:80, smooth:67 })
})
it('keeps only the graph window plus its boundary and preserves the ride average', () => {
  const ride = new Ride()
  ride.start(0, 100)
  for (let i=1; i<=120; i++) ride.sample(i*1000, i < 60 ? 100 : 200)
  expect(ride.history.length).toBeLessThanOrEqual(62)
  expect(ride.stats(120000)).toMatchObject({ average:150, smooth:200 })
})
it('freezes the summary and resets on the next start', () => {
  const ride = new Ride()
  ride.start(10, 125)
  ride.stop(1010)
  ride.sample(2000, 300)
  expect(ride.stats(4000)).toMatchObject({ average:125, elapsed:1000 })
  ride.start(5000, 205)
  expect(ride.stats(5000)).toMatchObject({ average:205, elapsed:0 })
  expect(ride.history).toHaveLength(1)
})
it('uses fixed defaults or FTP percentages aligned to the trainer grid', () => {
  const range = {min:50,max:300,step:5}
  expect(presets(0,range).map(p=>p.watts)).toEqual([100,150,200,250])
  expect(presets(262,range).map(p=>p.watts)).toEqual([130,185,225,260,300])
  expect(presets(200,range)[4]).toEqual({label:'VO₂max',watts:230,available:true})
  expect(presets(270,range)[4].available).toBe(false)
  expect(presets(350,range)[3].available).toBe(false)
})

it('uses full rolling 30-second windows and includes the current sample only once', () => {
  const ride = new Ride()
  ride.start(0,100)
  for (let t=750;t<30000;t+=750) ride.sample(t,100)
  expect(ride.stats(29999).normalized).toBeUndefined()
  expect(ride.stats(30000).normalized).toBe(100)
  for (let t=30000;t<60000;t+=750) ride.sample(t,300)
  const expected = Math.round((Array.from({length:31},(_,i)=>(100+200*i/30)**4)
    .reduce((a,b)=>a+b)/31)**0.25)
  expect(ride.stats(60000)).toMatchObject({average:200,normalized:expected})
  expect(ride.stats(60000).normalized).toBe(expected)
})

it('preserves completed NP windows across interruptions without bridging gaps', () => {
  const ride = new Ride()
  ride.start(0,150)
  for(let t=1000;t<30000;t+=1000) ride.sample(t,150)
  ride.gap(30000)
  for(let t=40000;t<60000;t+=1000) ride.sample(t,300)
  ride.pause(60000)
  expect(ride.stats(80000).normalized).toBe(150)
  ride.resume(80000)
  for(let t=80000;t<95000;t+=1000) ride.sample(t,300)
  expect(ride.stats(95000).normalized).toBe(150)
})

it('calculates work and FTP-based stress for an hour at threshold', () => {
  const ride = new Ride()
  ride.start(0,200,200)
  for(let second=1;second<3600;second++) ride.sample(second*1000,200)
  expect(ride.stats(3600000)).toMatchObject({intensityFactor:1,tss:100,joules:720000})
  ride.start(4000000,200)
  expect(ride.stats(4001000)).toMatchObject({intensityFactor:undefined,tss:undefined,joules:200})
})
