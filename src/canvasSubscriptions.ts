import { useCallback, useSyncExternalStore } from 'react'

/** Notify only the nodes whose generation state changed. */
export class KeyedCanvasStore<T> {
  private values = new Map<string, T>()
  private listeners = new Map<string, Set<() => void>>()
  get = (id: string) => this.values.get(id)
  subscribe = (id: string, listener: () => void) => {
    let callbacks = this.listeners.get(id)
    if (!callbacks) { callbacks = new Set(); this.listeners.set(id, callbacks) }
    callbacks.add(listener)
    return () => { callbacks.delete(listener); if (!callbacks.size) this.listeners.delete(id) }
  }
  replace(next: ReadonlyMap<string, T>) {
    const changed = new Set([...this.values.keys(), ...next.keys()])
    const previous = this.values; this.values = new Map(next)
    for (const id of changed) if (!Object.is(previous.get(id), next.get(id))) this.listeners.get(id)?.forEach(listener => listener())
  }
}
export function useCanvasValue<T>(store: KeyedCanvasStore<T>, id: string) {
  return useSyncExternalStore(useCallback(listener => store.subscribe(id, listener), [store, id]), () => store.get(id), () => store.get(id))
}
