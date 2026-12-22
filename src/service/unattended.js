// Runs nobody is watching (tonight's Finals, queue.js): code inside runUnattended(...) can tell, through every await,
// that no window answer will come. IV Cloud's price question (src/main/ivcloudspend.js) then uses the spending limit
// instead of asking.
import { AsyncLocalStorage } from 'node:async_hooks'

export const unattended = new AsyncLocalStorage()
export const runUnattended = (why, fn) => unattended.run({ why }, fn)
export const isUnattended = () => !!unattended.getStore()
