import { useEffect, useState } from 'react'
import { isDesktopApp } from './providerTransport'
const cache = new Map<string, Promise<string>>()
export function useNativeThumbnail(mediaId?: string, original?: string) {
  const [resolved, setResolved] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!isDesktopApp() || !mediaId) return
    let active = true, task = cache.get(mediaId)
    if (!task) {
      task = import('./desktopNative').then(module => module.nativeImageThumbnail(mediaId)); cache.set(mediaId, task)
      if (cache.size > 256) cache.delete(cache.keys().next().value!)
      void task.catch(() => cache.delete(mediaId))
    }
    void task.then(url => { if (active) setResolved({ id: mediaId, url }) }).catch(() => undefined)
    return () => { active = false }
  }, [mediaId])
  return resolved && resolved.id === mediaId ? resolved.url : original
}
