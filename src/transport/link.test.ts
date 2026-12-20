import { expect, it, vi } from 'vitest'
import { bluetoothIssue, bluetooth } from './link'

const linux = 'X11; Linux x86_64 Chrome/159'
it('prioritizes insecure origins over browser advice', () => {
  expect(bluetoothIssue(false, false, linux)).toContain('localhost')
})
it('suggests the Chrome flag only for desktop Linux Chromium browsers', () => {
  expect(bluetoothIssue(true, false, linux)).toContain('chrome://flags')
  expect(bluetoothIssue(true, false, 'Linux Firefox/120')).not.toContain('flags')
  expect(bluetoothIssue(true, false, 'Linux Android Chrome/159')).not.toContain('flags')
})
it('does not warn when the API is present on a secure page', () => {
  expect(bluetoothIssue(true, true, linux)).toBeUndefined()
})

it('accepts a separate CPS meter of any brand and rejects an FTMS trainer', async () => {
  const server = {
    connect: async () => {}, getPrimaryServices: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{}]),
    getPrimaryService: async () => ({})
  }
  const device = { name:'Crank meter', id:'1', gatt:server, addEventListener:vi.fn(), removeEventListener:vi.fn() }
  vi.stubGlobal('navigator',{ bluetooth:{requestDevice:async () => device} })
  vi.stubGlobal('window',{ isSecureContext:true, confirm:() => true })
  try {
    const link = await bluetooth(0x1818, () => {})
    expect(link.name).toBe('Crank meter')
    link.close()
    await expect(bluetooth(0x1818, () => {})).rejects.toThrow('Trainer detected')
    expect(server.getPrimaryServices).toHaveBeenCalledWith(0x1826)
  } finally { vi.unstubAllGlobals() }
})

it('reuses the selected device and rechecks the external meter on reconnect', async () => {
  const server = {
    connect:vi.fn(async()=>{}), getPrimaryServices:vi.fn(async()=>[]),
    getPrimaryService:async()=>({})
  }
  const device = Object.assign(new EventTarget(),{name:'Pedals',id:'meter',gatt:server})
  const requestDevice = vi.fn(async()=>device)
  vi.stubGlobal('navigator',{bluetooth:{requestDevice}})
  vi.stubGlobal('window',{isSecureContext:true,confirm:()=>true})
  try {
    const lost = vi.fn()
    const first = await bluetooth(0x1818,lost)
    device.dispatchEvent(new Event('gattserverdisconnected'))
    expect(lost).toHaveBeenCalledOnce()
    const second = await first.reconnect!(0x1818,vi.fn())
    expect(requestDevice).toHaveBeenCalledOnce()
    expect(server.connect).toHaveBeenCalledTimes(2)
    expect(server.getPrimaryServices).toHaveBeenCalledTimes(2)
    second.close()
  } finally { vi.unstubAllGlobals() }
})
