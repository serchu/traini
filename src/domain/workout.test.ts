import { expect, it } from 'vitest'
import { Workout, library } from './workout'

const grid = {min:50,max:300,step:5}

it('expands repeated intervals, aligns ramps and changes targets at boundaries', () => {
  const w = new Workout(library[0],200)
  expect(w.duration).toBe(120)
  expect(w.target(grid)).toBe(100)
  w.advance(1000)
  w.advance(16000)
  expect(w.target(grid)).toBe(115)
  w.advance(31000)
  expect(w.target(grid)).toBe(160)
  w.skip()
  expect(w.target(grid)).toBe(110)
  w.skip()
  expect(w.current.name).toBe('Tempo')
  w.offsetWatts = 5
  expect(w.target(grid)).toBe(165)
})

it('rejects the whole workout if a later target exceeds the trainer limit', () => {
  const w = new Workout(library[3],275)
  expect(w.target(grid)).toBeUndefined()
  expect(w.fits(grid,-20)).toBe(true)
  expect(w.fits(grid,-90)).toBe(false)
})

it('cues once per second in the final three seconds of a step', () => {
  const w = new Workout(library[0],200)
  expect([0,26999,27000,27100,28000,29000,30000].map(t=>w.advance(t))).toEqual(
    [false,false,true,false,true,true,false])
})

it('applies a constant watt offset across different efforts and respects both limits', () => {
  const w = new Workout(library[0],200)
  w.offsetWatts = -5
  expect(w.target(grid)).toBe(95)
  w.skip()
  expect(w.target(grid)).toBe(155)
  w.skip()
  expect(w.target(grid)).toBe(105)
  w.offsetWatts = -50
  expect(w.canAdjust(grid,-5)).toBe(false)
  w.offsetWatts = 140
  expect(w.canAdjust(grid,5)).toBe(false)
})
