export interface Link {
  id?: string
  name: string
  reconnect?: Connect
  read(id: number): Promise<DataView>
  subscribe(id: number, receive: (v: DataView) => void): Promise<void>
  write(id: number, bytes: Uint8Array): Promise<void>
  close(): void
}
export type Connect = (service: number, lost: () => void) => Promise<Link>

export function bluetoothIssue(secure: boolean, available: boolean, agent: string) {
  if (!secure) return 'Web Bluetooth requires a secure page. Use the localhost URL printed by Vite on this computer or HTTPS.'
  if (available) return
  if (/Linux/.test(agent) && /Chrome\//.test(agent) && !/Android/.test(agent))
    return 'Web Bluetooth is unavailable. In Chrome on Linux, enable chrome://flags/#experimental-web-platform-features and relaunch Chrome.'
  return 'This browser does not expose Web Bluetooth. Try desktop Chrome on localhost or HTTPS.'
}

export function browserIssue() {
  return bluetoothIssue(window.isSecureContext, typeof navigator.bluetooth?.requestDevice === 'function', navigator.userAgent)
}

const active = new Set<string>()
export const bluetooth: Connect = async (service, lost) => {
  const issue = browserIssue()
  if (issue) throw Error(issue)
  const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }],
    ...(service === 0x1818 ? { optionalServices: [0x1826], exclusionFilters: [{ services: [0x1826] }] } : {}) })
  if (service === 0x1818) {
    if (!window.confirm('Confirm this is your external powermeter, not the trainer: ' + (device.name || 'Unnamed device')))
      throw Error('External powermeter selection cancelled')
  }
  return openDevice(device,service,lost)
}

async function openDevice(device: BluetoothDevice, service:number, lost:()=>void):Promise<Link> {
  if (active.has(device.id)) throw Error("Device already in use")
  active.add(device.id)
  const server = device.gatt!
  const cleanup: (() => void)[] = []
  let closed = false
  function close() {
    if (closed) return
    closed = true
    active.delete(device.id)
    cleanup.splice(0).forEach(fn => fn())
    device.removeEventListener('gattserverdisconnected', dropped)
    if (server.connected) server.disconnect()
  }
  function dropped() { close(); lost() }
  device.addEventListener('gattserverdisconnected', dropped)
  try {
    await server.connect()
    if (service === 0x1818) {
      // A trainer can advertise CPS without including FTMS in the advertisement.
      const machines = await server.getPrimaryServices(0x1826).catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'NotFoundError') return []
        throw e
      })
      if (machines.length) throw Error('Trainer detected. Select a separate external powermeter.')
    }
    const primary = await server.getPrimaryService(service)
    const get = (id: number) => primary.getCharacteristic(id)
    return {
      id: device.id,
      name: device.name || 'Unnamed device',
      close,
      reconnect: (_,onLost) => openDevice(device,service,onLost),
      async read(id) { return (await get(id)).readValue() },
      async subscribe(id, receive) {
        const c = await get(id)
        const listener = () => { if (c.value) receive(c.value) }
        c.addEventListener('characteristicvaluechanged', listener)
        cleanup.push(() => c.removeEventListener('characteristicvaluechanged', listener))
        await c.startNotifications()
      },
      async write(id, bytes) {
        const c = await get(id)
        await c.writeValueWithResponse(new Uint8Array(bytes))
      }
    }
  } catch (e) { close(); throw e }
}
