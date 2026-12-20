import { useState } from 'react'
import { heartLine } from './HeartLine'
import type { Block, Workout } from '../domain/workout'
import type { Range } from '../domain/protocol'

export function clock(seconds: number) {
  return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
}

export function blockLabel(w: Workout, block: Block, range: Range) {
  const minutes = Math.floor(block.seconds / 60)
  const seconds = block.seconds % 60
  const duration = [minutes && minutes+'m', seconds && seconds+'s'].filter(Boolean).join(' ')
  const watts = (value:number) => {
    const raw = w.watts(value)
    if (raw < range.min || raw > range.max) return Math.round(raw)
    return range.min + Math.round((raw-range.min)/range.step)*range.step
  }
  const from = watts(block.from), to = watts(block.to)
  return duration+' @ '+from+(from===to ? '' : ' → '+to)+' W'
}

export function WorkoutPanel({w,range,update}: {w:Workout; range:Range; update:()=>void}) {
  const [hovered,setHovered] = useState<number>()
  const block = hovered === undefined ? undefined : w.steps[hovered]
  const b = w.current
  const next = w.steps[w.index+1]
  const x = (sec:number) => sec*800/w.duration
  const hr = heartLine(w.heart,at=>x(at/1000),128)
  const peak = Math.max(100,...w.steps.map(i=>w.watts(Math.max(i.from,i.to))))*1.2
  const y = (watts:number) => 128-120*watts/peak
  const zone = (value:number) => w.watts(value,0)*100/w.ftp
  const available = w.fits(range)
  return <>
    <section className="my-3">
      <div className="flex items-center justify-between gap-2">
        <div><p>{b ? 'Block '+(w.index+1)+' / '+w.steps.length+' · '+w.state : 'ERG off'}</p>
          <h2 className="text-xl">{b?.name ?? 'Workout complete'}</h2></div>
        <strong className="text-4xl">{clock(w.remaining)}</strong>
      </div>
      <div className="relative my-2" onPointerLeave={()=>setHovered(undefined)}>
      <svg className="block w-full" style={{height:125}} viewBox="0 0 800 130" preserveAspectRatio="none" role="img" aria-label="Workout targets with measured power in white and heart rate in pink">
        {[32,64,96].map(v=><path key={v} d={'M0 '+v+'h800'} stroke="#414957" strokeDasharray="5 6"/>)}
        {w.steps.map((i,n)=><polygon key={i.start}
          points={[[x(i.start),128],[x(i.start),y(w.watts(i.from))],[x(i.end),y(w.watts(i.to))],[x(i.end),128]].join(' ')}
          stroke="#1d222b" opacity={w.index===n?1:.7}
          fill={zone(i.from)>=110?'#ed6783':zone(i.from)>=95?'#eab308':zone(i.from)>=75?'#37b896':'#6487ae'}/>)}
        <path d={w.trace.map(p=>(p.gap?'M':'L')+x(p.second)+' '+y(p.watts)).join(' ')} fill="none" stroke="white" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        {hr.line}
        <path d={'M'+x(w.elapsed)+' 0v130'} stroke="white" strokeDasharray="4 4" strokeWidth="2"/>
        {w.steps.map((step,n)=><rect key={step.start} x={x(step.start)} width={x(step.seconds)}
          height="130" fill={hovered===n?'#ffffff20':'transparent'}
          onPointerEnter={()=>setHovered(n)}/>)}
      </svg>
      {block && <div role="tooltip"
        className="pointer-events-none absolute top-1 w-48 max-w-full -translate-x-1/2 rounded-lg border border-slate-600 bg-slate-950/95 px-2 py-1 text-center shadow-lg"
        style={{left:'clamp(6rem, '+(50*(block.start+block.end)/w.duration)+'%, 100% - 6rem)'}}>
        <div className="truncate text-xs text-slate-300">{block.name}</div>
        <strong>{blockLabel(w,block,range)}</strong>
      </div>}
      </div>
      <div className="flex justify-between gap-2"><p>{b && next ? 'Next · '+next.name+' · '+Math.round(w.watts(next.from))+' W' : 'Final block'}</p>
        <span>{clock(w.elapsed)} / {clock(w.duration)}</span></div>
      <p className="mt-2 flex flex-wrap gap-3">{w.plan.unit==='watts' && <span>Intervals.icu · Fixed watts</span>}<span className="text-white">━ Power</span>{hr.label}</p>
      {w.state==='ready' && w.plan.id && <details className="mt-3">
        <summary className="cursor-pointer text-blue-300">Review {w.steps.length} blocks · {w.plan.date}</summary>
        <ol className="max-h-56 overflow-auto">
          {w.steps.map(step=><li key={step.start} className="flex items-center justify-between gap-3 border-b border-slate-700 py-2">
            <span className="truncate">{step.name}</span>
            <span className="whitespace-nowrap">{clock(step.seconds)} · {Math.round(w.watts(step.from))}
              {step.from!==step.to && ' → '+Math.round(w.watts(step.to))} W</span>
          </li>)}
        </ol>
      </details>}
      {!available && <p className="text-amber-300">Targets outside {range.min}–{range.max} W. Adjust watts here{w.plan.unit==='watts' ? '.' : ' or review your ride presets in Settings.'}</p>}
    </section>
    {b && <div className="grid grid-cols-4 gap-2 items-center text-center text-lg">
      {[-5,0,5].map(d=>d===0?<strong key={d} aria-label="Workout offset">{w.offsetWatts>0?'+':''}{w.offsetWatts} W</strong>:
        <button key={d} disabled={w.state==='starting' || !w.canAdjust(range,d)}
          onClick={()=>{w.offsetWatts+=d;update()}}>{d>0?'+':''}{d} W</button>)}
      <button disabled={!next || w.state!=='running'} onClick={()=>{w.skip();update()}}>Skip ›</button>
    </div>}
  </>
}
