import { mainstreamTextModelIds } from './textModelPolicy'
import { defaultMediaModelEnabled, isRemovedModel, hfsyCatalogMetadata, HFSY_PUBLIC_CATALOG_CHECKED_AT } from './modelCatalog'
export { isRemovedProvider as isRetiredProvider } from './modelCatalog'
import type { ApiModelConfig } from './store'

export const CATALOG_SYNC_KEY = 'disylab.provider-catalog-sync.v7'
/** Remove old price-page omissions immediately, without deleting task history. */
export function pruneHfsyCachedModels<T extends { models: ApiModelConfig[]; baseUrl: string; modelsFetchedAt?: string }>(connection: T) {
  let hostname = ''
  try { hostname = new URL(connection.baseUrl).hostname } catch { return connection.models }
  if (!/^(?:(?:www|api|apigo)\.)?hfsyapi\.cn$/i.test(hostname) || Date.parse(connection.modelsFetchedAt ?? '') >= Date.parse(HFSY_PUBLIC_CATALOG_CHECKED_AT)) return connection.models
  const models = connection.models.filter(model => hfsyCatalogMetadata(model.id))
  return models.length === connection.models.length ? connection.models : models
}
export function nextCatalogCheck(now = Date.now(), random = Math.random()) {
  return now + (48 + Math.max(0, Math.min(1, random)) * 24) * 60 * 60 * 1000
}
export function recommendCatalogModels(models: ApiModelConfig[]) {
  models = models.filter(model => !isRemovedModel(model))
  const recommended = mainstreamTextModelIds(models.filter(model => model.capability === 'text'))
  return models.map(model => ({ ...model, enabled: model.manuallyEnabled ?? (model.capability === 'text' ? recommended.has(model.id) : defaultMediaModelEnabled(model)) }))
}
export function mergeProviderCatalog(previous: ApiModelConfig[], incoming: Omit<ApiModelConfig, 'enabled'>[], autoEnable: (model: Omit<ApiModelConfig, 'enabled'>) => boolean, options: { allowEmpty?: boolean } = {}) {
  if (!incoming.length && !options.allowEmpty) throw new Error('厂商返回空目录，保留已有模型')
  incoming = incoming.filter(model => !isRemovedModel(model))
  const old = new Map(previous.map(model => [model.id, model]))
  return recommendCatalogModels(incoming.map(model => {
    const saved = old.get(model.id)
    return { ...model, metadata:model.metadata ?? saved?.metadata,...(saved?.audioProtocol?{audioProtocol:saved.audioProtocol}:{}), manuallyEnabled: saved?.manuallyEnabled, enabled: saved?.enabled ?? autoEnable(model) }
  }))
}
