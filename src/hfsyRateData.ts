export function parseHfsySuccessRates(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {}
  const payload = value as { success?: unknown; data?: unknown }
  if (payload.success !== true || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) return {}
  return Object.fromEntries(Object.entries(payload.data).filter(([id, rate]) => id.length <= 160 && typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && rate <= 100))
}
