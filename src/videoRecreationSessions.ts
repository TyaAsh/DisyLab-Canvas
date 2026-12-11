export type RecreationOrigin = { projectId: string; canvasId: string }
export const recreationScopeKey = (origin: RecreationOrigin) => JSON.stringify([origin.projectId, origin.canvasId])
export const sameRecreationScope = (a: RecreationOrigin, b: RecreationOrigin) => a.projectId === b.projectId && a.canvasId === b.canvasId
export function currentRecreationSession<T extends { origin: RecreationOrigin }>(sessions: T[], origin: RecreationOrigin) {
  return sessions.find(session => sameRecreationScope(session.origin, origin)) ?? null
}
export function storeRecreationSession<T extends { origin: RecreationOrigin }>(sessions: T[], session: T) {
  return [...sessions.filter(current => !sameRecreationScope(current.origin, session.origin)), session]
}
