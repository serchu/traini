import { expect, it } from 'vitest'
import { BrakeMap } from './brakeMap'

const range = {min:0,max:200,step:2}
function learned() {
  const map = new BrakeMap()
  for (let t=0;t<=3000;t+=1000) map.observe(t,30,120,85)
  for (let t=4000;t<=7000;t+=1000) map.observe(t,90,240,85)
  return map
}

it('interpolates on the device grid without extrapolating or trusting changed gearing', () => {
  const map = learned()
  expect(map.select(8000,181,30,120,85,range)).toBe(60)
  expect(map.next(8000,181,30,85,1,range)).toBe(50)
  expect(map.next(9000,181,50,85,1,range)).toBe(60)
  expect(map.next(10000,181,60,85,1,range)).toBeUndefined()
  expect(map.select(11000,275,30,120,85,range)).toBeUndefined()
  expect(map.select(12000,240,30,145,85,range)).toBeUndefined()
  expect(map.select(13000,240,30,120,95,range)).toBeUndefined()
  expect(map.select(620000,240,30,120,85,range)).toBeUndefined()
})

it('cancels a prediction on cadence drift, missing cadence or expiry', () => {
  for (const [time,rpm] of [[9000,92],[9000,undefined],[17000,85]] as const) {
    const map = learned()
    expect(map.select(8000,240,30,120,85,range)).toBe(90)
    expect(map.next(time,240,30,rpm,1,range)).toBeUndefined()
    expect(map.next(time+1000,240,30,85,1,range)).toBeUndefined()
  }
})

it('rejects unstable samples and forgets obsolete resistance levels', () => {
  const map = learned()
  for (let i=0;i<8;i++) map.observe(8000+i*1000,120,300+i%2*20,85)
  expect(map.select(16000,300,30,120,85,range)).toBeUndefined()
  for (let i=0;i<4;i++) map.observe(17000+i*1000,30,160,85)
  expect(map.select(21000,240,30,160,85,range)).toBeUndefined()
})
