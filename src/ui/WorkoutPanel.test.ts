import { expect, it } from 'vitest'
import { Workout, library } from '../domain/workout'
import { blockLabel } from './WorkoutPanel'

const grid = {min:50,max:300,step:5}

it('shows target watts on the trainer grid including the current offset',()=>{
  const w = new Workout(library[3], 210)
  expect(blockLabel(w,w.steps[1],grid)).toBe('3m @ 240 W')
  w.offsetWatts = 5
  expect(blockLabel(w,w.steps[1],grid)).toBe('3m @ 245 W')
})

it('shows fixed watts and both ramp endpoints for imported intervals',()=>{
  const w = new Workout({name:'Test',unit:'watts',blocks:[
    {name:'Steady',seconds:180,from:125,to:125},
    {name:'Ramp',seconds:90,from:125,to:100}
  ]},250)
  expect(blockLabel(w,w.steps[0],grid)).toBe('3m @ 125 W')
  expect(blockLabel(w,w.steps[1],grid)).toBe('1m 30s @ 125 → 100 W')
})
