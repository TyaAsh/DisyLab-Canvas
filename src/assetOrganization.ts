export type AssetFolder = { id: string; name: string }
export type OrganizedAsset = { id: string; folderId?: string | null; tags?: string[] }

export function readAssetFolderList(value: unknown): AssetFolder[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  return value.flatMap(item => {
    if (!item || typeof item.id !== 'string' || !item.id || ['all','unfiled'].includes(item.id) || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim()) return []
    ids.add(item.id)
    return [{ id:item.id, name:item.name.trim().slice(0,40) }]
  })
}

export function assetFolderName(value: string, folders: readonly AssetFolder[], editingId?: string) {
  const name = value.trim()
  if (!name || name.length > 40) throw new Error('文件夹名称应为 1–40 个字符')
  if (folders.some(folder => folder.id !== editingId && folder.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error('已存在同名文件夹')
  return name
}

export function unfileAssets<T extends OrganizedAsset>(assets: readonly T[], folderId: string): T[] {
  return assets.map(asset => asset.folderId === folderId ? { ...asset, folderId:null } : asset)
}

export function normalizeAssetTags(value: string | readonly string[]) {
  return [...new Set((typeof value === 'string' ? value.split(/[,，\n]/) : value).map(tag => tag.trim().slice(0,30)).filter(Boolean))].slice(0,12)
}
