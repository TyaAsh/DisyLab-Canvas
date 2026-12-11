import type { RecreationDraft } from './videoRecreation'

export type RecreationEditStep = 'source' | 'shots' | 'frames'

export function recreationHasSubmittedWork(draft: RecreationDraft) {
  return Boolean(draft.reviewPreview || draft.wholeVideo || draft.result
    || Object.keys(draft.keyframes).length || Object.keys(draft.clips).length
    || draft.soundtrack?.task)
}

/** New versions keep editable inputs; the original record owns all existing receipts. */
export function editableRecreationCopy(draft: RecreationDraft, step: RecreationEditStep, keepPreview = false): RecreationDraft {
  const copy = structuredClone(draft)
  return { ...copy, ...(step === 'source' ? { plan: undefined } : {}),
    keyframes: keepPreview ? Object.fromEntries(Object.entries(copy.keyframes).filter(([, asset]) => asset.mediaId).map(([id, asset]) => [id, { ...asset, nodeId: undefined }])) : {}, clips: {}, previousKeyframes: {},
    reviewPreview: keepPreview && copy.reviewPreview?.mediaId ? { ...copy.reviewPreview, nodeId: undefined } : undefined,
    reviewRevision: (copy.reviewRevision ?? 0) + (keepPreview ? 0 : 1), wholeVideo: undefined,
    wholeRevision: (copy.wholeRevision ?? 0) + 1, wholeConfirmation: undefined,
    result: undefined, soundtrack: undefined, updatedAt: undefined }
}

/** Release the UI even when a dependency fails to honor cancellation. */
export async function waitForRecreationWork(work: () => Promise<void>, signal: AbortSignal) {
  signal.throwIfAborted()
  let abort: (() => void) | undefined
  try {
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    await Promise.race([work(), stopped])
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
  }
}
