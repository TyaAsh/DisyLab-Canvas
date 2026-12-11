/** Serialize read/modify/write work for one canvas, while other canvases stay independent. */
export class OriginMutationQueue {
  private tails = new Map<string, Promise<unknown>>()

  run<T>(origin: { projectId: string; canvasId: string }, change: () => Promise<T>): Promise<T> {
    const key = JSON.stringify([origin.projectId, origin.canvasId])
    const previous = this.tails.get(key) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(change)
    this.tails.set(key, next)
    void next.finally(() => { if (this.tails.get(key) === next) this.tails.delete(key) }).catch(() => undefined)
    return next
  }
}
