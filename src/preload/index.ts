import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api, FlowEvent, OrderRow } from '../shared/types'

const api: Api = {
  mac: process.platform === 'darwin',
  generateBilling: (region) => ipcRenderer.invoke('billing:generate', region),
  listContacts: () => ipcRenderer.invoke('contacts:list'),
  saveContact: (c) => ipcRenderer.invoke('contacts:save', c),
  deleteContact: (id) => ipcRenderer.invoke('contacts:delete', id),
  listOrders: () => ipcRenderer.invoke('orders:list'),
  checkOrder: (id) => ipcRenderer.invoke('orders:check', id),
  onOrders(cb) {
    const listener = (_: IpcRendererEvent, o: OrderRow[]) => cb(o)
    ipcRenderer.on('orders', listener)
    return () => ipcRenderer.off('orders', listener)
  },
  markOrder: (id, s) => ipcRenderer.invoke('orders:mark', id, s),
  loadCard: () => ipcRenderer.invoke('card:load'),
  saveCard: (c) => ipcRenderer.invoke('card:save', c),
  wipe: () => ipcRenderer.invoke('data:wipe'),
  start: (r) => ipcRenderer.invoke('flow:start', r),
  answer: (retry) => ipcRenderer.invoke('flow:answer', retry),
  cancel: () => ipcRenderer.invoke('flow:cancel'),
  finish: () => ipcRenderer.invoke('flow:finish'),
  openTerms: (region) => ipcRenderer.invoke('terms', region),
  onFlow(cb) {
    const listener = (_: IpcRendererEvent, e: FlowEvent) => cb(e)
    ipcRenderer.on('flow', listener)
    return () => ipcRenderer.off('flow', listener)
  }
}
contextBridge.exposeInMainWorld('giftlane', api)
