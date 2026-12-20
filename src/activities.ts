import type { Activity } from './session'
import { encodeFit } from './domain/fit'

export function downloadActivity(a: Activity, format:'fit'|'json') {
  const blob = format==='fit' ? new Blob([encodeFit(a)],{type:'application/octet-stream'}) :
    new Blob([JSON.stringify(a)],{type:'application/json'})
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'traini-'+(a.simulated?'mock-':'')+a.startedAt.replaceAll(':','-')+'.'+format
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}

function transact<T>(mode:IDBTransactionMode, action:(store:IDBObjectStore)=>IDBRequest<T>) {
  return new Promise<T>((resolve,reject)=>{
    const open = indexedDB.open('traini-history',1)
    open.onupgradeneeded = () => open.result.createObjectStore('activities',{keyPath:'startedAt'})
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('activities',mode)
        tx.onabort = () => reject(tx.error)
        const request = action(tx.objectStore('activities'))
        tx.oncomplete = () => resolve(request.result)
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}
export const saveActivity = (a:Activity) => transact('readwrite',store=>store.add(a))
export const listActivities = () => transact<IDBValidKey[]>('readonly',store=>store.getAllKeys())
export const readActivity = (key:IDBValidKey) => transact<Activity>('readonly',store=>store.get(key))
export const deleteActivity = (key:IDBValidKey) => transact('readwrite',store=>store.delete(key))
