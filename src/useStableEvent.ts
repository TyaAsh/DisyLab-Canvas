import { useCallback, useRef } from 'react'
// Context actions keep their identity while using the current committed canvas state.
export function useStableEvent<T extends (...args: any[]) => any>(action: T): T {
  const latest = useRef(action); latest.current = action
  return useCallback(((...args: Parameters<T>) => latest.current(...args)) as T, [])
}
