import { useEffect, useState } from 'react'
import { deleteActivity, downloadActivity, listActivities, readActivity } from '../activities'
import type { Activity } from '../session'
import { formatTime } from './History'

export function Exports({activity}: {activity:Activity}) {
  return <div className="flex gap-2">
    <button onClick={()=>downloadActivity(activity,'fit')}>Download FIT</button>
    <button onClick={()=>downloadActivity(activity,'json')}>Download JSON</button>
  </div>
}

export function ActivityHistory({onDelete}:{onDelete:(id:string)=>void}) {
  const [keys,setKeys] = useState<string[]>()
  const [selected,select] = useState<Activity>()
  const [error,setError] = useState(false)
  useEffect(()=>{
    listActivities().then(ids=>setKeys(ids.map(String).reverse())).catch(()=>setError(true))
  },[])
  return <section className="space-y-3">
    <h2>Activity history</h2>
    <p>Saved in this browser only. Download a copy before clearing site data.</p>
    {error && <p role="alert">Could not access local activities.</p>}
    {keys?.length===0 && <p>No saved activities yet.</p>}
    {keys?.map(id=><div key={id} className="border-t border-slate-600 pt-3">
      <button aria-expanded={selected?.startedAt===id} onClick={async()=>{
        if (selected?.startedAt===id) { select(undefined); return }
        try { select(await readActivity(id)) } catch { setError(true) }
      }}>{new Date(id).toLocaleString()} {selected?.startedAt===id?'−':'+'}</button>
      {selected?.startedAt===id && <div className="space-y-2 mt-3">
        <strong>{selected.simulated?'Simulation':'Indoor cycling'} · {formatTime(selected.durationMs)}</strong>
        <p>Mean power {selected.averageWatts??'—'} W · HR {selected.averageBpm??'—'} bpm · NP {selected.normalizedWatts??'—'} W</p>
        <Exports activity={selected}/>
        <button className="text-rose-300" onClick={async()=>{
          if (!window.confirm('Delete this activity from this browser?')) return
          try {
            await deleteActivity(id)
            setKeys(list=>list?.filter(key=>key!==id))
            select(undefined)
            onDelete(id)
          } catch { setError(true) }
        }}>Delete activity</button>
      </div>}
    </div>)}
  </section>
}
