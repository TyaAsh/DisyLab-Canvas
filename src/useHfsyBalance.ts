import { useEffect, useMemo, useState } from 'react'
import { fetchHfsyBalance, getCachedHfsyBalance, HFSY_ACCOUNT_REFRESH_INTERVAL_MS, HfsyAccountError, restoreHfsyAccountCache, safeAccountMessage } from './hfsyAccount'

type Connection = { id: string; apiKey: string }
type Balance = Awaited<ReturnType<typeof fetchHfsyBalance>>

/** Shared by the home and canvas buttons. Credentials never leave request headers. */
export function useHfsyBalance(connection: Connection | undefined) {
  const scope = useMemo(() => connection ? { id: connection.id, apiKey: connection.apiKey } : null, [connection?.id, connection?.apiKey])
  const [refresh, setRefresh] = useState(0)
  const [state, setState] = useState<{ scope: typeof scope; balance: Balance | null; loading: boolean; error: string }>({ scope: null, balance: null, loading: false, error: '' })
  useEffect(() => {
    if (!scope) return
    const controller = new AbortController()
    let busy = false
    const load = async () => {
      if (busy || controller.signal.aborted || document.visibilityState === 'hidden') return
      busy = true
      setState(previous => ({ scope, balance: previous.scope === scope ? previous.balance : null, loading: true, error: '' }))
      try {
        await restoreHfsyAccountCache(scope.apiKey)
        const previous = getCachedHfsyBalance(scope.apiKey)
        if (previous && !controller.signal.aborted) setState({ scope, balance: previous, loading: true, error: previous.warning ?? '' })
        const balance = await fetchHfsyBalance(scope.apiKey, controller.signal)
        if (!controller.signal.aborted) setState({ scope, balance, loading: false, error: balance.warning ?? '' })
      } catch (error) {
        if (!controller.signal.aborted) setState(previous => ({ scope, balance: error instanceof HfsyAccountError && [401,403].includes(error.status ?? 0) ? null : previous.scope === scope && previous.balance ? { ...previous.balance, stale: true } : null, loading: false, error: safeAccountMessage(error instanceof Error ? error.message : '余额查询失败') }))
      } finally { busy = false }
    }
    void load()
    const timer = window.setInterval(() => void load(), HFSY_ACCOUNT_REFRESH_INTERVAL_MS)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [scope, refresh])
  const current = state.scope === scope ? state : { balance: null, loading: Boolean(scope), error: '' }
  return { balance: current.balance, loading: current.loading, error: current.error, refresh: () => setRefresh(value => value + 1) }
}
