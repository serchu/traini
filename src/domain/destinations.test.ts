import { expect, it } from 'vitest'
import { finishOptions, destinations } from './destinations'

it('saves locally when all destinations are cleared',()=>{
  expect(finishOptions([],'none',false)).toEqual({services:[],download:'none'})
})
it('keeps downloads independent of direct upload',()=>{
  expect(finishOptions(['Intervals.icu'],'json',false)).toEqual({services:['Intervals.icu'],download:'json'})
})
it('queues each selected provider once without forcing a download',()=>{
  expect(finishOptions(['Suunto','Strava','Suunto'],'none',false)).toEqual({services:['Strava','Suunto'],download:'none'})
})
it('never offers simulated telemetry to a destination',()=>{
  expect(finishOptions([...destinations],'json',true)).toEqual({services:[],download:'json'})
})
