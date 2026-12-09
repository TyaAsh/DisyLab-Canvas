import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, Film, History, ImagePlus, Layers, LoaderCircle, Minus, RefreshCw, Settings2, Upload, X } from 'lucide-react'
import { AgentSelect, getModelBrand } from './skill-ui/AgentSelect'
import { RecreationShotReview } from './RecreationShotReview'
import { RecreationHistory } from './RecreationHistory'
import { RecreationCanvasPicker } from './RecreationCanvasPicker'
import type { RecreationCanvasAsset } from './videoRecreationCanvas'
import { useFloatingWorkbench } from './useFloatingWorkbench'
import { GenerationRequestError, generateRemoteImages, generateRemoteVideo, prepareReferenceImageForRequest, publishHfsyReferenceImage, publishHfsyVideoReferenceVideo, publicImageSourceUrl, readImageSourceBlob, readRecoverableImage, readRecoverableVideo, resolveProviderLabel, videoReferenceRules, videoReferenceSettingsIssue, type ApiRequestSettings, type ImageResolution, type VideoGenerationOptions } from './imageApi'
import { filmResolutionHeight, filmVideoSize, type FilmVideoProfile } from './skills/filmProduction'
import { emptyRecreationDraft, isRecreationDialogCancel, parseRecreationPlan, recreationAnalysisPrompt, recreationFileSelection, recreationKeyframePrompt, recreationKeyframeSignature, recreationReviewPrompt, recreationReviewSamples, recreationReviewSignature, recreationPlanIssue, recreationResumeStage, recreationSourceRatio, recreationUsesStoryboard, reviseRecreationShot, RECREATION_LIMITS, type RecreationAsset, type RecreationAssetContext, type RecreationDraft, type RecreationTaskSummary } from './videoRecreation'
import { VideoTaskWaitNotice } from './VideoTaskWaitNotice'
import { videoTaskConsoleUrl } from './videoTaskWait'
import { RecreationSubjectReview } from './RecreationSubjectReview'
import { recreationStoryboard, recreationVideoFrame, sampleRecreationVideo, withRecreationVideo } from './videoRecreationMedia'
import { recreationOutputSeconds, recreationOutputTime, recreationWholeDurationIssue, recreationWholeIssue, recreationWholePrompt, recreationWholeSignature, recreationSubjectIssue, type RecreationWholeProfile } from './videoRecreationWhole'
import { referenceMediaIssue } from './referenceMediaValidation'
import './video-recreation.css'

export type RecreationModel = { key: string; name: string; settings: ApiRequestSettings; ratios?: readonly string[]; resolutions?: readonly string[]; maxImages?: number; profile?: FilmVideoProfile; whole?: RecreationWholeProfile }
type Props = {
  initial: RecreationDraft
  active?: boolean
  textModels: RecreationModel[]; imageModels: RecreationModel[]; videoModels: RecreationModel[]
  analyze: (key: string, prompt: string, images: string[], signal: AbortSignal) => Promise<string>
  loadMedia: (id: string) => Promise<Blob>
  saveAsset: (blob: Blob, kind: 'image' | 'video', label: string, signature: string, sourceUrl?: string, context?: RecreationAssetContext) => Promise<RecreationAsset>
  reconcileDraft?: (draft: RecreationDraft) => Promise<RecreationDraft>
  saveDraft: (draft: RecreationDraft) => Promise<void>
  listTasks?: (scope: 'canvas' | 'project') => Promise<RecreationTaskSummary[]>
  listCanvasAssets?: () => Promise<RecreationCanvasAsset[]>
  pickFromCanvas?: (options: { kind: 'video' | 'image'; limit: number; excluded: string[] }) => Promise<RecreationCanvasAsset[] | null>
  onResumeTask?: (task: RecreationTaskSummary) => Promise<void>
  onNewTask?: () => Promise<void>
  onViewPlan?: () => Promise<void>
  onClose: () => void; onSettings: () => void
}

function AssetPreview({ asset, load, kind }: { asset?: RecreationAsset; load: Props['loadMedia']; kind: 'image' | 'video' }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true, objectUrl = ''
    setUrl(''); setError(false)
    if (asset?.mediaId) void load(asset.mediaId).then(blob => { if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) } }).catch(() => { if (active) setError(true) })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [asset?.mediaId, load])
  return url ? kind === 'image' ? <img src={url} alt="复刻预览画面" /> : <video src={url} controls playsInline preload="metadata" /> : <span>{error ? '本地素材丢失' : asset?.taskId ? '已提交，可继续取回' : '待生成'}</span>
}

function PreviewActions({ number, hasImage, notes: initialNotes, pending, onGenerate }: { number: number; hasImage: boolean; notes?: string; pending: boolean; onGenerate: (regenerate?: boolean, notes?: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState(initialNotes ?? '')
  return <div className="recreation-preview-actions">
    <div>{hasImage ? <><button type="button" onClick={() => setEditing(value => !value)} aria-expanded={editing}>修改画面</button><button type="button" onClick={() => onGenerate(true)}>重新生成预览</button></> : <button type="button" className="is-primary" onClick={() => onGenerate()}>{pending ? '取回 / 继续预览' : '生成这张预览'}</button>}</div>
    {editing && <div className="recreation-preview-edit"><label>画面 {number} 想怎么改？<textarea value={notes} maxLength={4000} placeholder="例如：把广告牌换成我的品牌，人物和构图保持不变。" onChange={event => setNotes(event.target.value)}/></label><small>只更新这张确认用预览，会使用图像额度。整条视频会在最终确认后生成。</small><button type="button" className="is-primary" disabled={!notes.trim()} onClick={() => onGenerate(true, notes)}>更新这张预览</button></div>}
  </div>
}

export type VideoRecreationHandle = { reveal: () => void }
export const VideoRecreationDialog = forwardRef<VideoRecreationHandle, Props>(function VideoRecreationDialog(props, ref) {
  const floating = useFloatingWorkbench()
  const titleId = useId()
  const [draft, setDraft] = useState<RecreationDraft>(() => ({ ...emptyRecreationDraft(), ...props.initial,
    referenceMode: props.initial.referenceMode ?? 'storyboard',
    previewMode: props.initial.previewMode,
    ratioMode: props.initial.ratioMode ?? (props.initial.plan ? 'custom' : 'source'),
    textModelKey: props.initial.textModelKey || props.textModels[0]?.key || '', imageModelKey: props.initial.imageModelKey || props.imageModels[0]?.key || '', videoModelKey: props.initial.videoModelKey || props.videoModels[0]?.key || '' }))
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState<'source' | 'shots' | 'frames' | 'result'>(() => recreationResumeStage(props.initial))
  const [historyOpen, setHistoryOpen] = useState(false)
  const [canvasPicker, setCanvasPicker] = useState<'video' | 'image'>()
  const [pickingCanvas, setPickingCanvas] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [job, setJob] = useState<'import' | 'analyze' | 'review' | 'keyframes' | 'video'>('import')
  const [previewCurrent, setPreviewCurrent] = useState(false)
  const [previewEditing, setPreviewEditing] = useState(false)
  const [previewNotes, setPreviewNotes] = useState(props.initial.reviewNotes ?? '')
  const [currentPart, setCurrentPart] = useState(0)
  const [completedParts, setCompletedParts] = useState(0)
  const [providerProgress, setProviderProgress] = useState<number>()
  const [jobShotIds, setJobShotIds] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLElement>(null)
  const activeCanvas = useRef(props.active !== false); activeCanvas.current = props.active !== false
  const reveal = () => { if (!activeCanvas.current) return; setMinimized(false); if (!dialog.current?.open) dialog.current?.show() }
  const minimize = () => { dialog.current?.close(); setMinimized(true); setDragging(false); dragDepth.current = 0 }
  useImperativeHandle(ref, () => ({ reveal: () => {
    if (latest.current.result?.mediaId && props.onNewTask) { void startNewTask(); return }
    reveal()
  } }))
  const controller = useRef<AbortController | null>(null)
  const latest = useRef(draft); latest.current = draft
  const save = useRef(props.saveDraft); save.current = props.saveDraft
  const load = useRef(props.loadMedia); load.current = props.loadMedia
  const stableLoad = useRef((id: string) => load.current(id)).current
  const writeQueue = useRef(Promise.resolve())
  const persist = (value: RecreationDraft) => {
    const snapshot = { ...structuredClone(value), updatedAt: new Date().toISOString() }
    const next = writeQueue.current.catch(() => undefined).then(() => save.current(snapshot))
    writeQueue.current = next
    return next
  }
  const commit = async (value: RecreationDraft) => { latest.current = value; setDraft(value); await persist(value) }
  const change = (patch: Partial<RecreationDraft>) => {
    setDraft(current => ({ ...current, ...patch, result: undefined, wholeConfirmation: undefined, ...('brief' in patch || 'transcript' in patch || 'brandImages' in patch ? { plan: undefined } : {}) }))
    if (view === 'frames' && ('plan' in patch || 'ratio' in patch || 'imageModelKey' in patch)) setView('shots')
  }
  useEffect(() => {
    const element = dialog.current
    const stopFileCancel = (event: Event) => { if (event.target instanceof HTMLInputElement && event.target.type === 'file') event.stopPropagation() }
    element?.addEventListener('cancel', stopFileCancel, true)
    if (activeCanvas.current) element?.show()
    return () => { element?.removeEventListener('cancel', stopFileCancel, true); controller.current?.abort(); void persist(latest.current).catch(() => undefined) }
    // The mounted dialog owns one frozen canvas session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (props.active === false) {
      dialog.current?.close()
      void persist(latest.current).catch(() => undefined)
    } else if (!minimized && !dialog.current?.open) dialog.current?.show()
    // Canvas switches hide a session without unmounting or aborting its task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.active, minimized])
  useEffect(() => { content.current?.scrollTo({ top: 0 }) }, [view, historyOpen, canvasPicker])
  useEffect(() => {
    if (busy) return
    const timer = setTimeout(() => { void persist(draft).catch(err => setError(`保存失败：${err instanceof Error ? err.message : String(err)}`)) }, 500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, busy])
  useEffect(() => {
    // Newly connected models fill only empty selections; explicit choices remain pinned.
    setDraft(current => {
      const textModelKey = current.textModelKey || props.textModels[0]?.key || ''
      const imageModelKey = current.imageModelKey || props.imageModels[0]?.key || ''
      const videoModelKey = current.videoModelKey || props.videoModels[0]?.key || ''
      return textModelKey === current.textModelKey && imageModelKey === current.imageModelKey && videoModelKey === current.videoModelKey
        ? current : { ...current, textModelKey, imageModelKey, videoModelKey }
    })
  }, [props.textModels, props.imageModels, props.videoModels])
  useEffect(() => {
    let active = true
    const original = latest.current
    if (props.reconcileDraft && original.plan) void props.reconcileDraft(original).then(repaired => {
      if (active && latest.current === original && !controller.current && repaired !== original) {
        void commit(repaired).then(() => { if (active) setView(recreationResumeStage(repaired)) }).catch(err => { if (active) setError(String(err)) })
      }
    }).catch(err => { if (active) setError(`查找已有素材失败：${err instanceof Error ? err.message : String(err)}`) })
    return () => { active = false }
    // Reconcile once when mounting a recovered task, before any paid generation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const imageModel = props.imageModels.find(model => model.key === draft.imageModelKey)
  const storyboardMode = recreationUsesStoryboard(draft)
  const boardReview = !storyboardMode && draft.previewMode === 'board'
  const reviewPending = !!draft.reviewPreview?.submitted && !draft.reviewPreview.mediaId
  useEffect(() => {
    let active = true
    setPreviewCurrent(false)
    if (draft.reviewPreview?.mediaId && imageModel) void recreationReviewSignature(draft, imageModel.settings.baseUrl).then(signature => { if (active) setPreviewCurrent(signature === draft.reviewPreview?.signature) })
    return () => { active = false }
  }, [draft, imageModel])
  const videoModel = props.videoModels.find(model => model.key === draft.videoModelKey)
  const profile = videoModel?.whole
  useEffect(()=>{
    if(busy||!profile?.resolutions.length)return
    setDraft(current=>current.wholeVideo?.submitted||profile.resolutions.includes(current.resolution)?current:{...current,resolution:profile.resolutions[0],result:undefined,wholeConfirmation:undefined})
  },[busy,videoModel?.key,profile])
  const rules = videoModel && videoReferenceRules(videoModel.settings.baseUrl, videoModel.settings.model)
  const publicSource = publicImageSourceUrl(draft.source?.url)
  const videoLimits = rules?.media({ kind: 'video', mediaId: draft.source?.mediaId, url: draft.source?.url || draft.source?.name, publicUrl: publicSource })
  const planIssue = draft.plan && recreationPlanIssue(draft.plan, draft.metadata?.seconds ?? 0)
  let targetSeconds: number | undefined
  try { targetSeconds = recreationOutputSeconds(draft) } catch { /* The preflight issue below explains invalid or unread duration. */ }
  const subjectIssue = recreationSubjectIssue(draft)
  const wholeIssue = recreationWholeIssue({ ...draft, plan: undefined }, profile, videoLimits)
    || (videoModel && targetSeconds && videoReferenceSettingsIssue(videoModel.settings.baseUrl, videoModel.settings.model, 'all_reference', targetSeconds, 1, draft.resolution))
    || (videoLimits?.publicOnly && !publicSource && resolveProviderLabel(videoModel!.settings.baseUrl) !== 'HFSY' ? '当前连接需要可访问的原视频链接。请使用带公开来源的视频节点，或选择支持本地参考视频上传的连接。' : undefined)
  const modelIssue = !storyboardMode ? wholeIssue || (boardReview && !draft.wholeVideo?.submitted && !draft.wholeVideo?.mediaId && (!imageModel ? '请选择图像模型，用于制作确认用预览。' : imageModel.ratios && !imageModel.ratios.includes('16:9') ? '预览模型需要支持 16:9 分镜图。' : (imageModel.maxImages ?? 0) < draft.brandImages.length + 1 ? '预览模型需要同时接收元素参考图与原片画面，请减少参考图或更换模型。' : undefined)) : !imageModel ? '请选择支持参考图的图像模型。'
    : imageModel.ratios && !imageModel.ratios.includes(draft.ratio) ? '图像模型不支持当前画幅，请更换模型或画幅。'
      : (imageModel.maxImages ?? 0) < draft.brandImages.length + 1 ? '图像模型无法同时接收替换图片与原片画面，请减少替换图片或更换模型。' : wholeIssue
  const compatibleModels = wholeIssue && targetSeconds ? props.videoModels.flatMap(model => {
    if (model.key === draft.videoModelKey || !model.whole) return []
    const candidateRules = videoReferenceRules(model.settings.baseUrl, model.settings.model)
    const limits = candidateRules.media({ kind: 'video', mediaId: draft.source?.mediaId, url: draft.source?.url || draft.source?.name, publicUrl: publicSource })
    const resolution = model.whole.resolutions.includes(draft.resolution) ? draft.resolution : model.whole.resolutions[0]
    if (!resolution || limits.publicOnly && !publicSource && resolveProviderLabel(model.settings.baseUrl) !== 'HFSY') return []
    if (recreationWholeIssue({ ...draft, plan: undefined, resolution }, model.whole, limits) || videoReferenceSettingsIssue(model.settings.baseUrl, model.settings.model, 'all_reference', targetSeconds, 1, resolution)) return []
    return [{ model, resolution }]
  }).sort((a, b) => Number(b.resolution === draft.resolution) - Number(a.resolution === draft.resolution)) : []
  const run = async (kind: typeof job, work: (signal: AbortSignal) => Promise<void>) => {
    if (controller.current) return
    const active = new AbortController(); controller.current = active
    setBusy(true); setError(''); setNotice(''); setJob(kind); setCurrentPart(0); setCompletedParts(0); setProviderProgress(undefined); setJobShotIds(null)
    setStage(kind === 'import' ? '正在导入素材…' : '正在准备…')
    try { await work(active.signal) } catch (err) {
      setError(active.signal.aborted ? '已停止。已完成素材保留在画布，已提交的视频任务可继续取回。' : err instanceof Error ? err.message : String(err))
    } finally { controller.current = null; setBusy(false); setStage('') }
  }
  const readSource = async (signal: AbortSignal) => {
    if (draft.source?.mediaId) return props.loadMedia(draft.source.mediaId)
    if (draft.source?.url) {
      const response = await fetch(draft.source.url, { signal })
      if (!response.ok) throw new Error('无法读取原片，请重新上传视频文件。')
      return response.blob()
    }
    throw new Error('请先上传一段参考视频。')
  }
  const importFiles = (files: File[]) => run('import', async signal => {
    if (!files.length) return
    const selection = recreationFileSelection(files, draft.brandImages.length)
    const images: string[] = []
    if (selection.video) await withRecreationVideo(selection.video, signal, async video => {
      if (video.duration > RECREATION_LIMITS.seconds) throw new Error('请上传 60 秒以内的视频。')
    })
    for (const file of selection.images) {
      signal.throwIfAborted()
      const bitmap = await createImageBitmap(file)
      try {
        const canvas = document.createElement('canvas'), scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        const context = canvas.getContext('2d'); if (!context) throw new Error('无法读取品牌图')
        context.fillStyle = '#fff'; context.fillRect(0,0,canvas.width,canvas.height); context.drawImage(bitmap,0,0,canvas.width,canvas.height)
        images.push(canvas.toDataURL('image/jpeg', .9))
      } finally { bitmap.close() }
    }
    const source = selection.video ? await props.saveAsset(selection.video, 'video', `原片 · ${selection.video.name}`, crypto.randomUUID(), undefined, { role: 'source' }) : undefined
    await commit({ ...draft, brandImages: [...draft.brandImages, ...images], brandNodeIds: [...draft.brandImages.map((_, i) => draft.brandNodeIds?.[i] || ''), ...images.map(() => '')], ...(source && selection.video ? {
      source: { mediaId: source.mediaId, name: selection.video.name }, frames: [], metadata: undefined, keyframes: {}, clips: {}, previousKeyframes: {}, wholeVideo: undefined, wholeConfirmation: undefined,
    } : {}), plan: undefined, result: undefined })
    setView('source')
  })
  const useCanvasAssets = (assets: RecreationCanvasAsset[]) => {
    setCanvasPicker(undefined)
    void run('import', async signal => {
      const current = latest.current
      const videos = assets.filter(asset => asset.kind === 'video'), images = assets.filter(asset => asset.kind === 'image' && !current.brandNodeIds?.includes(asset.nodeId))
      if (videos.length > 1 || images.length + current.brandImages.length > RECREATION_LIMITS.images) throw new Error(`请选择一段原视频，替换图片最多 ${RECREATION_LIMITS.images} 张。`)
      const read = async (asset: RecreationCanvasAsset) => {
        if (asset.mediaId) try { return { blob: await props.loadMedia(asset.mediaId), mediaId: asset.mediaId } } catch { signal.throwIfAborted() }
        const url = asset.publicUrl || asset.url
        if (!url) throw new Error(`“${asset.name}”的本地素材已丢失，请在画布中重新上传。`)
        return { blob: asset.kind === 'image' ? await readImageSourceBlob(url, signal, asset.name) : (await readRecoverableVideo({ sourceUrl: url, signal })).blob, mediaId: undefined }
      }
      setStage('正在读取选中的画布素材…')
      let sourcePatch: Partial<RecreationDraft> = {}
      if (videos[0]) {
        const asset = videos[0], source = await read(asset)
        if (source.blob.size > RECREATION_LIMITS.bytes) throw new Error('原片不能超过 200 MB。')
        const metadata = await withRecreationVideo(source.blob, signal, async video => {
          if (video.duration > RECREATION_LIMITS.seconds) throw new Error('请选择 60 秒以内的画布视频。')
          return { seconds: video.duration, width: video.videoWidth, height: video.videoHeight, bytes: source.blob.size, type: source.blob.type }
        })
        const mediaId = source.mediaId || (await props.saveAsset(source.blob, 'video', `原片 · ${asset.name}`, crypto.randomUUID(), asset.publicUrl, { role: 'source' })).mediaId
        sourcePatch = { source: { mediaId, nodeId: asset.nodeId, name: asset.name, url: publicImageSourceUrl(asset.publicUrl || asset.url) }, metadata, frames: [], plan: undefined, keyframes: {}, clips: {}, previousKeyframes: {}, wholeVideo: undefined, wholeConfirmation: undefined,
          ...(current.ratioMode !== 'custom' ? { ratio: recreationSourceRatio(metadata.width, metadata.height) } : {}) }
      }
      const prepared: string[] = []
      for (const asset of images) prepared.push(await prepareReferenceImageForRequest((await read(asset)).blob, signal, asset.name))
      signal.throwIfAborted()
      await commit({ ...current, ...sourcePatch, ...(images.length ? { brandImages: [...current.brandImages, ...prepared], brandNodeIds: [...current.brandImages.map((_, i) => current.brandNodeIds?.[i] || ''), ...images.map(asset => asset.nodeId)], plan: undefined } : {}), result: undefined, wholeConfirmation: undefined })
      setView('source'); setNotice(videos.length ? '已使用画布中的原视频，可以继续设置时长和替换内容。' : `已添加 ${prepared.length} 张画布图片。`)
    })
  }
  const pickCanvasAssets = async (kind: 'video' | 'image') => {
    if (!props.pickFromCanvas) { setCanvasPicker(kind); return }
    setPickingCanvas(true); minimize()
    try {
      const assets = await props.pickFromCanvas({ kind, limit: kind === 'video' ? 1 : RECREATION_LIMITS.images - latest.current.brandImages.length, excluded: kind === 'image' ? latest.current.brandNodeIds?.filter(Boolean) ?? [] : [] })
      if (assets?.length) useCanvasAssets(assets)
    } catch (err) { setError(err instanceof Error ? err.message : '画布选择失败') }
    finally { setPickingCanvas(false); reveal() }
  }
  const analyze = () => run('analyze', async signal => {
    if (!draft.brief.trim()) throw new Error('请说明你的品牌、产品及需要替换的内容。')
    if (!props.textModels.some(model => model.key === draft.textModelKey)) throw new Error('请先选择可用的视觉分析模型。')
    setStage('读取原片并抽取镜头参考…')
    const blob = await readSource(signal)
    if (blob.size > RECREATION_LIMITS.bytes) throw new Error('原片不能超过 200 MB。')
    const sampled = await sampleRecreationVideo(blob, signal, percent => { setStage('正在看懂原视频…'); setProviderProgress(percent) })
    const sampledDraft = { ...draft, ...sampled, ...(draft.ratioMode !== 'custom' ? { ratio: recreationSourceRatio(sampled.metadata.width, sampled.metadata.height) } : {}) }
    await commit(sampledDraft)
    setStage('正在整理要保留和替换的内容…'); setProviderProgress(undefined)
    const raw = await props.analyze(draft.textModelKey, recreationAnalysisPrompt(sampledDraft), [...sampled.frames.map(frame => frame.image), ...draft.brandImages], signal)
    signal.throwIfAborted()
    const plan = parseRecreationPlan(raw, sampled.metadata.seconds, sampledDraft.brandImages.length)
    if (!plan.subjects?.length && sampledDraft.brandImages.length === 1) plan.subjects = [{ id: crypto.randomUUID(), source: '原片中需要替换的元素（请确认）', target: '图片 1 中的元素', identity: '全片保持图片 1 中的外形、颜色、材质与布局特征一致', referenceImages: [1] }]
    await commit({ ...sampledDraft, generationMode: 'whole', plan, result: undefined })
    setView('shots')
  })
  const makeKeyframes = (options: { shotId?: string; regenerate?: boolean; notes?: string } = {}) => run('keyframes', async signal => {
    if (modelIssue) throw new Error(modelIssue)
    let task = latest.current
    if (props.reconcileDraft) task = await props.reconcileDraft(task)
    if (options.shotId && options.regenerate) task = reviseRecreationShot(task, options.shotId, options.notes)
    if (!task.plan || !imageModel) throw new Error('请先分析原视频。')
    const issue = recreationPlanIssue(task.plan, task.metadata?.seconds ?? 0)
    if (issue) throw new Error(issue)
    const shots = options.shotId ? task.plan.shots.filter(shot => shot.id === options.shotId) : task.plan.shots
    if (!shots.length) throw new Error('没有找到这段视频，请重新打开原任务。')
    setJobShotIds(shots.map(shot => shot.id))
    const current = { ...task, keyframes: { ...task.keyframes }, result: undefined }
    await commit(current)
    let source: Blob | undefined
    const failures: number[] = []
    for (const shot of shots) {
      const index = task.plan!.shots.findIndex(item => item.id === shot.id)
      signal.throwIfAborted()
      setCurrentPart(index + 1); setProviderProgress(undefined); setStage(`正在准备画面 ${index + 1}…`)
      const signature = await recreationKeyframeSignature(task, shot, imageModel.settings.baseUrl)
      let cached = current.keyframes[shot.id]?.signature === signature ? current.keyframes[shot.id] : undefined
      try {
        if (cached?.mediaId) {
          try { await props.loadMedia(cached.mediaId); setCompletedParts(value => value + 1); continue } catch (error) {
            if (!cached.taskId && !cached.sourceUrl) throw error
            cached = { ...cached, mediaId: '' }; current.keyframes[shot.id] = cached
          }
        }
        const previous = task.previousKeyframes?.[shot.id]?.at(-1), editingPreview = Boolean(shot.previewNotes && previous?.mediaId)
        const request = cached?.request ?? { prompt: recreationKeyframePrompt(task, shot, editingPreview), modelKey: task.imageModelKey, modelName: imageModel.name, ratio: task.ratio, resolution: imageModel.resolutions?.[0] ?? '1K', sourceSeconds: task.metadata?.seconds, start: shot.start, end: shot.end, submittedAt: new Date().toISOString(), provenance: cached ? 'reconstructed' as const : 'submitted' as const,
          references: [...task.brandImages.map((_, i) => ({ kind: 'image' as const, name: `替换图片 ${i + 1}`, nodeId: task.brandNodeIds?.[i] || undefined })), editingPreview && previous ? { kind: 'image' as const, name: '上一版预览画面', nodeId: previous.nodeId, mediaId: previous.mediaId } : { kind: 'video' as const, name: '原片构图参考', nodeId: task.source?.nodeId, mediaId: task.source?.mediaId }] }
        if (cached?.submitted && !cached.taskId && !cached.sourceUrl) { setView('frames'); throw new Error(`画面 ${index + 1} 上次请求未返回任务编号，请先核对服务商记录，确认失败后再重新提交。`) }
        if (!cached?.sourceUrl && !cached?.taskId) {
          setStage(`正在制作画面 ${index + 1}…`)
          const frame = editingPreview && previous ? await prepareReferenceImageForRequest(await props.loadMedia(previous.mediaId), signal)
            : await withRecreationVideo(source ??= await readSource(signal), signal, async (video, seek) => { await seek(Math.min(shot.end - .001, shot.start + .05)); return recreationVideoFrame(video, 1024).canvas.toDataURL('image/jpeg', .9) })
          current.keyframes[shot.id] = { mediaId: '', signature, submitted: true, request }
          await commit({ ...current, keyframes: { ...current.keyframes } })
          try {
            const [image] = await generateRemoteImages(imageModel.settings, {
              prompt: request.prompt, count: 1, aspectRatio: task.ratio, resolution: (imageModel.resolutions?.[0] ?? '1K') as ImageResolution, referenceImages: [...task.brandImages, frame], signal,
              onProgress: percent => setProviderProgress(percent),
              onTaskId: taskId => { current.keyframes[shot.id] = { mediaId: '', signature, taskId, request, submitted: true }; void commit({ ...current, keyframes: { ...current.keyframes } }).catch(() => controller.current?.abort()) },
            })
            if (!image) throw new Error('图像模型没有返回关键帧。')
            current.keyframes[shot.id] = { ...current.keyframes[shot.id], sourceUrl: image.url }
            await commit({ ...current, keyframes: { ...current.keyframes } })
          } catch (error) {
            if (error instanceof GenerationRequestError && (error.requestId || error.resultUrls?.length)) {
              current.keyframes[shot.id] = { ...current.keyframes[shot.id], ...(error.requestId ? { taskId: error.requestId } : {}), ...(error.resultUrls?.[0] ? { sourceUrl: error.resultUrls[0] } : {}) }
              await commit({ ...current, keyframes: { ...current.keyframes } })
            }
            throw error
          }
        }
        const asset = current.keyframes[shot.id]
        setStage(`画面 ${index + 1} 已提交，正在取回原任务结果…`)
        const result = await readRecoverableImage({ settings: imageModel.settings, taskId: asset.taskId, sourceUrl: asset.sourceUrl, signal, preferTask: Boolean(cached?.taskId),
          onProgress: (percent, status) => { setProviderProgress(percent); if (status === 'downloading') setStage(`正在保存画面 ${index + 1}，不会重新生成…`) },
          onResultUrl: async sourceUrl => { current.keyframes[shot.id] = { ...current.keyframes[shot.id], sourceUrl }; await commit({ ...current, keyframes: { ...current.keyframes } }) },
        })
        current.keyframes[shot.id] = { ...current.keyframes[shot.id], ...await props.saveAsset(result.blob, 'image', `关键帧 ${index + 1}`, signature, result.sourceUrl, { role: 'keyframe', shotId: shot.id, index, request }), sourceUrl: result.sourceUrl, taskId: result.taskId || asset.taskId, request, readError: undefined }
        await commit({ ...current, keyframes: { ...current.keyframes } })
        setCompletedParts(value => value + 1)
      } catch (error) {
        if (signal.aborted) throw error
        const asset = current.keyframes[shot.id]
        if (!asset?.taskId && !asset?.sourceUrl) throw error
        current.keyframes[shot.id] = { ...asset, readError: error instanceof Error ? error.message : String(error) }
        await commit({ ...current, keyframes: { ...current.keyframes } }); failures.push(index + 1)
      }
    }
    setView('frames')
    if (failures.length) throw new Error(`画面 ${failures.join('、')} 的原任务已保留，暂未取回结果。可点击对应画面的“取回 / 继续预览”；已完成的画面会继续复用。`)
  })
  const makeReviewPreview = (revise = false) => run('review', async signal => {
    let current = latest.current
    if (props.reconcileDraft) current = await props.reconcileDraft(current)
    const recovering = !!current.reviewPreview?.submitted && !current.reviewPreview.mediaId && !revise
    const previewModel = recovering && current.reviewPreview?.request?.modelKey ? props.imageModels.find(model => model.key === current.reviewPreview!.request!.modelKey) : imageModel
    if (!previewModel || !current.plan) throw new Error(recovering ? '请恢复原预览任务的图像模型连接后继续取回，不会重新生成。' : '请先确认替换内容并选择图像模型。')
    if(revise&&current.reviewPreview?.submitted&&!current.reviewPreview.mediaId)throw new Error('上一张预览尚未取回，请先取回原预览任务再修改，避免丢失任务或重复计费。')
    if (revise) current = { ...current, reviewNotes: previewNotes.trim(), reviewRevision: (current.reviewRevision ?? 0) + 1, reviewPreview: undefined, result: undefined, wholeConfirmation: undefined }
    const signature = recovering ? current.reviewPreview!.signature : await recreationReviewSignature(current, previewModel.settings.baseUrl)
    let preview = recovering || current.reviewPreview?.signature === signature ? current.reviewPreview : undefined
    if (preview?.mediaId) {
      try { await props.loadMedia(preview.mediaId); await commit(current); setView('frames'); return } catch { preview = { ...preview, mediaId: '' } }
    }
    if (preview?.submitted && !preview.taskId && !preview.sourceUrl) throw new Error('上次预览请求未返回任务编号，请先核对服务商记录，避免重复生成。')
    const samples = recreationReviewSamples(current, (previewModel.maxImages ?? 0) - current.brandImages.length)
    const request = preview?.request ?? { prompt: recreationReviewPrompt(current, samples), modelKey: current.imageModelKey, modelName: previewModel.name, ratio: '16:9', resolution: previewModel.resolutions?.[0] ?? '1K', submittedAt: new Date().toISOString(), provenance: 'submitted' as const,
      references: [{ kind: 'video' as const, name: current.source?.name || '原视频构图抽样', nodeId: current.source?.nodeId, mediaId: current.source?.mediaId }, ...current.brandImages.map((_, i) => ({ kind: 'image' as const, name: `元素参考图片 ${i + 1}`, nodeId: current.brandNodeIds?.[i] || undefined }))] }
    const checkpoint = async (patch: Partial<RecreationAsset>) => { preview = { mediaId: '', signature, ...preview, request, ...patch }; current = { ...current, reviewPreview: preview }; await commit(current) }
    try {
      if (!preview?.taskId && !preview?.sourceUrl) {
        const issue = recreationSubjectIssue(current)
        if (issue) throw new Error(issue)
        const capacity = previewModel.maxImages ?? 0
        if (capacity < current.brandImages.length + 1) throw new Error('预览模型需要同时接收元素参考图与原片构图，请减少参考图或更换图像模型。')
        if (!samples.length) throw new Error('缺少原片参考画面，请重新分析原视频。')
        setStage('正在制作统一角色与场景的分镜预览…')
        await checkpoint({ submitted: true })
        const [image] = await generateRemoteImages(previewModel.settings, { prompt: request.prompt, count: 1, aspectRatio: '16:9', resolution: request.resolution as ImageResolution, referenceImages: [...current.brandImages, ...samples.map(({frame}) => frame.image)], signal,
          onTaskId: taskId => { void checkpoint({ taskId }).catch(() => controller.current?.abort()) }, onProgress: percent => setProviderProgress(percent) })
        if (!image?.url) throw new Error('图像模型没有返回分镜预览。')
        await checkpoint({ sourceUrl: image.url })
      }
      setStage('正在取回并保存原预览，不会重新生成…')
      const result = await readRecoverableImage({ settings: previewModel.settings, taskId: preview?.taskId, sourceUrl: preview?.sourceUrl, preferTask: recovering && Boolean(preview?.taskId), signal, onProgress: percent => setProviderProgress(percent), onResultUrl: async sourceUrl => { await checkpoint({ sourceUrl }) } })
      const saved = await props.saveAsset(result.blob, 'image', '统一分镜预览', signature, result.sourceUrl, { role: 'review', request })
      await checkpoint({ ...saved, sourceUrl: result.sourceUrl, readError: undefined })
      setPreviewEditing(false); setView('frames')
    } catch (error) {
      if (error instanceof GenerationRequestError) await checkpoint({ ...(error.requestId ? { taskId: error.requestId } : {}), ...(error.resultUrls?.[0] ? { sourceUrl: error.resultUrls[0] } : {}), readError: `${error.message}。${error.detail}`.replaceAll(previewModel.settings.apiKey || '\u0000', '[已隐藏凭据]').replace(/https?:\/\/[^\s"<>]+/gi, value => { try { return new URL(value).origin } catch { return '[媒体地址]' } }).slice(0, 1800) })
      if (current.reviewPreview?.submitted) setView('frames')
      throw error
    }
  })

  const makeVideo = (resubmit = false) => run('video', async signal => {
    // A submitted receipt is immutable. Recovery must not be blocked by new
    // model limits, a changed preview, or edits to the next draft.
    let previous=latest.current
    if(previous.wholeVideo?.submitted&&!resubmit){
      let asset=previous.wholeVideo
      const save=async(patch:Partial<typeof asset>)=>{asset={...asset,...patch};previous={...previous,wholeVideo:asset};await commit(previous)}
      if(!asset.mediaId&&!asset.taskId&&!asset.sourceUrl)throw new Error('原请求未返回任务编号，请先核对厂商记录；不会重新提交或重复计费。')
      let blob:Blob
      if(asset.mediaId)blob=await props.loadMedia(asset.mediaId)
      else{
        const original=props.videoModels.find(model=>model.key===(asset.request?.modelKey||previous.videoModelKey))
        if(!original)throw new Error('请恢复原任务使用的模型连接后取回；不会提交新请求。')
        try{
          const result=await readRecoverableVideo({settings:original.settings,taskId:asset.taskId,sourceUrl:asset.sourceUrl,signal,onProgress:(value,status)=>{setProviderProgress(value);setStage(status==='downloading'?'厂商已完成，正在保存原视频…':'正在查询原视频任务…')},onResultUrl:(sourceUrl,taskId)=>{void save({sourceUrl,...(taskId?{taskId}:{})}).catch(()=>controller.current?.abort())}})
          blob=result.blob
          if(result.sourceUrl)await save({sourceUrl:result.sourceUrl})
        }catch(error){if(error instanceof GenerationRequestError)await save({readError:error.message,...(error.resultUrls?.[0]?{sourceUrl:error.resultUrls[0]}:{})});throw error}
        const saved=await props.saveAsset(blob,'video','复刻成片',asset.signature,asset.sourceUrl,{role:'result',request:asset.request});await save(saved)
      }
      const actual=await withRecreationVideo(blob,signal,async video=>video.duration);await save({outputSeconds:actual})
      const issue=recreationWholeDurationIssue(actual,asset.seconds)
      if(issue)throw new Error(issue)
      await commit({...previous,wholeVideo:asset,result:{...asset,mediaId:asset.mediaId}});setView('result');setHistoryOpen(!!props.listTasks);return
    }
    if (modelIssue) throw new Error(modelIssue)
    let current = latest.current
    if (!current.plan || planIssue || !profile || !videoModel || recreationUsesStoryboard(current) && !imageModel) throw new Error(planIssue || '请先确认完整方案。')
    if (props.reconcileDraft) current = await props.reconcileDraft(current)
    if (resubmit) current = { ...current, wholeRevision: (current.wholeRevision ?? 0) + 1, wholeVideo: undefined, result: undefined }
    const seconds = recreationOutputSeconds(current)
    const issue = recreationWholeIssue(current, profile, videoLimits)
    if (issue) throw new Error(issue)
    if (recreationUsesStoryboard(current)) for (const [index, shot] of current.plan!.shots.entries()) {
      if (current.keyframes[shot.id]?.signature !== await recreationKeyframeSignature(current, shot, imageModel!.settings.baseUrl)) throw new Error(`画面 ${index + 1} 的方案已修改，请先更新预览再确认。`)
      await props.loadMedia(current.keyframes[shot.id].mediaId)
    }
    const desiredSignature = await recreationWholeSignature(current, videoModel.settings.baseUrl)
    const signature = current.wholeVideo?.submitted?current.wholeVideo.signature:desiredSignature
    let pending = current.wholeVideo?.submitted||current.wholeVideo?.signature===signature ? current.wholeVideo : undefined
    if (!recreationUsesStoryboard(current) && current.previewMode === 'board' && !pending?.submitted && !pending?.mediaId) {
      if (!imageModel || current.reviewPreview?.signature !== await recreationReviewSignature(current, imageModel.settings.baseUrl) || !current.reviewPreview.mediaId) throw new Error('替换内容或预览已修改，请先更新并确认分镜预览。')
      await props.loadMedia(current.reviewPreview.mediaId)
    }
    if (pending?.submitted && !pending.taskId && !pending.sourceUrl && !pending.mediaId) throw new Error('上次整段请求未返回任务编号。请先核对服务商记录，确认失败后再点击“重新提交完整视频”。')
    const prompt = recreationWholePrompt(current, seconds)
    const request = pending?.request ?? { prompt, modelKey: current.videoModelKey, modelName: videoModel.name, ratio: current.ratio, resolution: current.resolution, seconds, sourceSeconds: current.metadata?.seconds, submittedAt: new Date().toISOString(), provenance: pending ? 'reconstructed' as const : 'submitted' as const,
      references: [{ kind: 'video' as const, name: current.source?.name || '参考原片', nodeId: current.source?.nodeId, mediaId: current.source?.mediaId }, ...current.brandImages.map((_, i) => ({ kind: 'image' as const, name: `替换图片 ${i + 1}`, nodeId: current.brandNodeIds?.[i] || undefined })), ...(!recreationUsesStoryboard(current)&&current.previewMode==='board'&&current.reviewPreview?.mediaId?[{kind:'image' as const,name:'已确认的统一分镜预览（外观参考）',mediaId:current.reviewPreview.mediaId}]:[]), ...(recreationUsesStoryboard(current) ? current.plan!.shots.map((shot, i) => ({ kind: 'image' as const, name: `整体预览 · 关键帧 ${i + 1}`, nodeId: current.keyframes[shot.id]?.nodeId, mediaId: current.keyframes[shot.id]?.mediaId })) : [])] }
    if (profile.promptLimit && prompt.length > profile.promptLimit) throw new Error('当前完整方案超过模型提示词上限，请精简描述或切换模型。')
    current = { ...current, generationMode: 'whole', result: undefined, wholeConfirmation: { signature, confirmedAt: new Date().toISOString() } }
    await commit(current)
    const checkpoint = async (patch: Partial<NonNullable<RecreationDraft['wholeVideo']>>) => {
      pending = { mediaId: '', signature, seconds, ...pending, request, ...patch }
      current = { ...current, wholeVideo: pending }
      await commit(current)
    }
    const onProgress = (value: number, status: string) => { setProviderProgress(value); setStage(status === 'downloading' ? '正在保存完整视频…' : `正在生成 ${seconds} 秒完整视频…`) }
    const onResultUrl = (sourceUrl: string, taskId: string) => { void checkpoint({ sourceUrl, ...(taskId ? { taskId } : {}) }).catch(() => controller.current?.abort()) }
    let blob: Blob
    try {
      if (pending?.mediaId) blob = await props.loadMedia(pending.mediaId)
      else if (pending?.taskId || pending?.sourceUrl) {
        setStage('正在取回上次的完整视频任务…')
        const recoveryModel=props.videoModels.find(model=>model.key===(pending?.request?.modelKey||current.videoModelKey))
        if(!recoveryModel)throw new Error('请恢复原任务使用的模型连接后取回；不会提交新的生成请求。')
        const result = await readRecoverableVideo({ settings: recoveryModel.settings, taskId: pending.taskId, sourceUrl: pending.sourceUrl, signal, onProgress, onResultUrl })
        blob = result.blob
        if (result.sourceUrl) await checkpoint({ sourceUrl: result.sourceUrl })
      } else {
        setStage(recreationUsesStoryboard(current) ? '正在准备已确认的整体画面和原视频…' : '正在准备原视频和统一的主体参考…')
        const source = await readSource(signal)
        const mediaIssue = referenceMediaIssue({ ...current.metadata, bytes: source.size, type: source.type, duration: current.metadata?.seconds }, videoLimits ?? {})
        if (mediaIssue) throw new Error(`原片不符合当前模型的参考要求：${mediaIssue}`)
        const hfsy = resolveProviderLabel(videoModel.settings.baseUrl) === 'HFSY'
        const referenceImages:Array<string|Blob> = recreationUsesStoryboard(current) ? [...current.brandImages, await recreationStoryboard(current, props.loadMedia, signal)] : [...current.brandImages,...(current.previewMode==='board'&&current.reviewPreview?.mediaId?[await props.loadMedia(current.reviewPreview.mediaId)]:[])]
        const images = await Promise.all(referenceImages.map(image=>hfsy?publishHfsyReferenceImage(videoModel.settings,image,signal):prepareReferenceImageForRequest(image,signal)))
        let referenceVideo = publicImageSourceUrl(current.source?.url)
        let objectUrl: string | undefined
        try {
          if (!referenceVideo) {
            if (hfsy) referenceVideo = await publishHfsyVideoReferenceVideo(videoModel.settings, source, signal)
            else { objectUrl = URL.createObjectURL(source); referenceVideo = objectUrl }
          }
          signal.throwIfAborted()
          await checkpoint({ submitted: true })
          const result = await generateRemoteVideo(videoModel.settings, {
            prompt: request.prompt, seconds, size: Object.values(filmVideoSize(current.ratio, filmResolutionHeight(current.resolution as FilmVideoProfile['resolution']))).join('x'),
            aspectRatio: current.ratio, resolution: current.resolution as VideoGenerationOptions['resolution'], mode: 'all_reference', referenceVideo, referenceImages: images,
            generateAudio: current.audio, signal, onProgress, onResultUrl,
            onTaskId: taskId => { void checkpoint({ taskId }).catch(() => controller.current?.abort()) },
          })
          blob = result.blob
          await checkpoint({ ...(result.taskId ? { taskId: result.taskId } : {}), ...(result.sourceUrl ? { sourceUrl: result.sourceUrl } : {}) })
        } finally { if (objectUrl) URL.revokeObjectURL(objectUrl) }
      }
    } catch (error) {
      if (error instanceof GenerationRequestError && (error.requestId || error.resultUrls?.length)) await checkpoint({ ...(error.requestId ? { taskId: error.requestId } : {}), ...(error.resultUrls?.[0] ? { sourceUrl: error.resultUrls[0] } : {}) })
      throw error
    }
    setStage('正在核对完整视频的时长…')
    if (!pending?.mediaId) {
      const saved = await props.saveAsset(blob, 'video', '复刻成片', signature, pending?.sourceUrl, { role: 'result', request })
      await checkpoint(saved)
    }
    const actual = await withRecreationVideo(blob, signal, async video => video.duration)
    await checkpoint({ outputSeconds: actual })
    const durationIssue = recreationWholeDurationIssue(actual, seconds)
    if (durationIssue) throw new Error(durationIssue)
    await commit({ ...current, result: current.wholeVideo })
    setView('result')
    setHistoryOpen(!!props.listTasks)
  })

  const totalParts = draft.plan?.shots.length ?? 0
  const workShots = jobShotIds ? draft.plan?.shots.filter(shot => jobShotIds.includes(shot.id)) ?? [] : draft.plan?.shots ?? []
  const workTotal = workShots.length
  const workTitle = { import: '正在放入素材', analyze: '正在看懂原视频', review: '正在制作统一分镜预览', keyframes: '正在制作预览画面', video: `正在生成 ${targetSeconds ?? ''} 秒完整视频` }[job]
  const pendingReview = draft.result?.mediaId ? '成片已完成，可以查看' : view === 'shots' ? '内容已整理好，等你确认' : view === 'frames' ? '预览画面已准备好，等你确认' : '素材和要求已保存'
  const phaseProgress = job !== 'keyframes' ? providerProgress
    : workTotal ? Math.min(100, (completedParts + (completedParts < workTotal ? (providerProgress ?? 0) / 100 : 0)) / workTotal * 100) : undefined
  const workCount = job === 'keyframes' && workTotal ? `预览 ${completedParts} / ${workTotal}` : job === 'video' ? `${targetSeconds ?? ''} 秒 · 1 条完整视频` : ''
  const configureModels = async () => {
    try { await persist(latest.current); minimize(); props.onSettings() } catch (err) { setError(`保存失败：${String(err)}`) }
  }
  const finish = async () => {
    if (controller.current) { minimize(); return }
    try { await persist(latest.current); props.onClose() } catch (err) { setError(`保存失败：${String(err)}`) }
  }
  const startNewTask = async () => {
    if (controller.current || !props.onNewTask) return
    try { await persist(latest.current); await props.onNewTask() } catch (err) { setError(`新建失败：${err instanceof Error ? err.message : String(err)}`) }
  }
  const leaveHistory = () => setHistoryOpen(false)
  const modelSelect = (label: string, key: 'textModelKey' | 'imageModelKey' | 'videoModelKey', models: RecreationModel[]) => <div className="recreation-field agent-video-plan-settings"><span>{label}</span><AgentSelect ariaLabel={label} value={draft[key]} placeholder="选择模型" variant="floating" appearance="media" disabled={busy} icon={<Settings2 size={13}/>} options={models.map(model => {
    const reference = key === 'videoModelKey' ? videoReferenceRules(model.settings.baseUrl, model.settings.model).media({ kind: 'video', mediaId: draft.source?.mediaId, publicUrl: publicSource }) : undefined
    return { value: model.key, label: model.name, brand: getModelBrand(model.settings.model), detail: model.whole ? `成片 ${model.whole.durations?.join(' / ') || `${model.whole.minSeconds}–${model.whole.maxSeconds}`} 秒${reference?.seconds ? ` · 样片 ${reference.seconds[0]}–${reference.seconds[1]} 秒` : ''}` : undefined }
  })} onChange={value => {const next=models.find(model=>model.key===value);change({[key]:value,...(key==='videoModelKey'&&next?.whole?{resolution:next.whole.resolutions.includes(draft.resolution)?draft.resolution:next.whole.resolutions[0]}:{})})}}/></div>
  const durationSettings = <section className="recreation-duration" aria-label="成片时长设置"><div><strong>成片时长</strong><small>{draft.metadata ? `原片 ${draft.metadata.seconds.toFixed(2)} 秒` : '读取原片后显示时长'}</small></div><div className="recreation-duration-options" role="group" aria-label="时长方式"><button type="button" aria-pressed={draft.durationMode !== 'custom'} onClick={() => change({ durationMode: 'source' })}>跟随原片</button><button type="button" aria-pressed={draft.durationMode === 'custom'} onClick={() => change({ durationMode: 'custom', durationSeconds: draft.durationSeconds ?? (draft.metadata ? Math.round(draft.metadata.seconds) : 10) })}>自定义</button></div>{draft.durationMode === 'custom' && <label>生成多少秒？<input type="number" min="1" max="60" step="1" value={draft.durationSeconds ?? ''} onChange={event => change({ durationSeconds: event.target.value ? Number(event.target.value) : undefined })}/></label>}<small>{draft.durationMode === 'custom' ? '会按目标时长调整整条视频的节奏，保留完整内容顺序。' : '默认生成与样片时长一致的完整视频。'}</small>{profile && <div className="recreation-duration-limits"><span>成片支持时长 <b>{profile.durations?.join(' / ') || `${profile.minSeconds}–${profile.maxSeconds}`} 秒</b></span><span>输入样片时长 <b>{videoLimits?.seconds ? `${videoLimits.seconds[0]}–${videoLimits.seconds[1]} 秒` : '按当前模型的参考要求'}</b></span></div>}</section>
  const preflight = modelIssue && <section className="recreation-model-preflight" aria-label="生成条件检查" role="status"><p>{modelIssue}</p>
    {modelIssue === wholeIssue && compatibleModels.length > 0 ? <><small>以下已启用模型可接收当前样片，并保留 {targetSeconds} 秒成片设置：</small>{compatibleModels.slice(0, 3).map(({ model, resolution }) => <button type="button" key={model.key} onClick={() => { change({ videoModelKey: model.key, resolution }); setError(''); setNotice(`已改用 ${model.name}，成片仍为 ${targetSeconds} 秒。预览画面继续保留，生成前请确认模型和规格。`) }}>改用 {model.name} · {resolution.toUpperCase()}</button>)}</> : <><small>{wholeIssue ? '当前已启用模型中没有可直接适配的选项，请启用支持当前样片和成片时长的模型。' : '请检查模型设置后继续。'}</small><button type="button" onClick={() => void configureModels()}>配置并启用其他模型</button></>}
  </section>
  const productionSettings = <details className="recreation-disclosure recreation-production"><summary><Settings2 size={13}/>制作设置 <small>{draft.ratioMode !== 'custom' ? '画幅跟随原片' : draft.ratio} · {draft.resolution}</small><ChevronDown size={13}/></summary>
    <p>使用项目中已启用的模型。</p>
    {modelSelect('看懂原视频的模型', 'textModelKey', props.textModels)}
    {(storyboardMode || boardReview) && modelSelect('生成预览画面的模型', 'imageModelKey', props.imageModels)}{modelSelect('生成完整视频的模型', 'videoModelKey', props.videoModels)}
    <section className="recreation-parameter-group"><span>画幅</span><div className="video-ratio-options" role="group" aria-label="复刻画幅">{['source', ...new Set([draft.ratio, ...profile?.ratios ?? []])].filter(ratio => ratio !== 'auto').map(value => {
      const selected = value === 'source' ? draft.ratioMode !== 'custom' : draft.ratioMode === 'custom' && draft.ratio === value
      const [w,h] = value.split(':').map(Number)
      return <button key={value} type="button" className={`recreation-parameter-choice${selected ? ' is-selected' : ''}`} aria-pressed={selected} onClick={() => change(value === 'source' ? { ratioMode: 'source', ...(draft.metadata ? { ratio: recreationSourceRatio(draft.metadata.width, draft.metadata.height) } : {}) } : { ratio: value, ratioMode: 'custom' })}><span className="ratio-shape" aria-hidden="true" style={{ width: w ? Math.min(18,18*w/h) : 16, height: h ? Math.min(18,18*h/w) : 16, borderStyle: value === 'source' ? 'dashed' : undefined }}/><small>{value === 'source' ? '跟随原片' : value}</small></button>
    })}</div></section>
    <section className="recreation-parameter-group"><span>清晰度</span><div className="video-quality-options" role="group" aria-label="复刻清晰度">{[...new Set(profile?.resolutions.length?profile.resolutions:[draft.resolution])].map(value => <button key={value} type="button" className={`recreation-parameter-choice${draft.resolution === value ? ' is-selected' : ''}`} aria-pressed={draft.resolution === value} onClick={() => change({ resolution: value })}>{value.toUpperCase()}</button>)}</div></section>
    <div className="image-output-toggles recreation-output-toggles"><button type="button" role="switch" aria-checked={draft.audio} onClick={() => change({ audio: !draft.audio })}><span>生成声音</span><i aria-hidden="true"/></button><button type="button" role="switch" aria-checked={draft.captions} onClick={() => change({ captions: !draft.captions })}><span>按方案生成字幕</span><i aria-hidden="true"/></button></div>
    <small>声音与字幕由视频模型生成；需要指定台词时，请在素材页补充。文字准确性以生成结果为准。</small>
    <button type="button" onClick={() => void configureModels()}>配置模型</button>
  </details>
  const activeIssue = error || (view !== 'source' ? subjectIssue : undefined) || (view !== 'source' ? planIssue : undefined)
  return <>
    {minimized && !pickingCanvas && props.active !== false && <aside className="recreation-task-dock" aria-label="视频复刻任务">
      <button type="button" className="recreation-dock-open" onClick={reveal} aria-label="查看视频复刻进度">
        <span className="recreation-dock-icon">{busy ? <LoaderCircle size={18} className="recreation-spinner"/> : draft.result && !error ? <Check size={18}/> : <Film size={18}/>}</span>
        <span><strong>{busy ? workTitle : error ? '制作遇到问题，点击处理' : pendingReview}</strong><small>{busy ? workCount || stage : '视频复刻 · 点击打开制作台'}</small></span>
      </button>
      <button type="button" className="recreation-dock-action" aria-label={busy ? '停止视频复刻任务' : '保存并关闭视频复刻任务'} onClick={() => busy ? controller.current?.abort() : void finish()}>{busy ? '停止' : <X size={14}/>}</button>
      {busy && <progress max={100} value={phaseProgress} aria-label="视频复刻任务进度"/>}
    </aside>}
    <dialog ref={dialog} style={{ ...floating.style, ...(props.active === false ? { display: 'none' } : {}) }} className={`video-recreation-dialog recreation-workbench${dragging ? ' is-dragging' : ''}${floating.interacting ? ' is-window-interacting' : ''}`} aria-modal="false" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); if (isRecreationDialogCancel(event.target, event.currentTarget)) minimize() }}
      onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); minimize() } }}
      onDragEnter={event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.stopPropagation(); dragDepth.current++; if (!busy) setDragging(true) }}
      onDragOver={event => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = busy ? 'none' : 'copy' }}
      onDragLeave={event => { event.preventDefault(); event.stopPropagation(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) }}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); dragDepth.current = 0; setDragging(false); if (!busy) void importFiles([...event.dataTransfer.files]) }}>
      <header {...floating.dragProps} title="拖动顶部可移动制作台，拖动边缘可调整大小"><div><Film size={17}/><h2 id={titleId}>视频复刻</h2></div><div className="recreation-window-actions">{props.listTasks && <button type="button" aria-label="查找复刻记录" aria-pressed={historyOpen} onClick={() => historyOpen ? leaveHistory() : setHistoryOpen(true)}><History size={15}/><span>记录</span></button>}<button type="button" className="recreation-minimize" aria-label="收起视频制作台" onClick={minimize}><Minus size={15}/><span>收起</span></button></div></header>
      {!historyOpen && <nav aria-label="视频复刻步骤">{(['source', 'shots', 'frames', 'result'] as const).map((item, i) => <button type="button" key={item} aria-current={view === item ? 'step' : undefined} disabled={busy || item !== 'source' && !draft.plan || item === 'result' && !draft.result} onClick={() => { setError(''); setView(item) }}><b>{i + 1}</b>{['放入素材', '确认替换', storyboardMode ? '确认画面' : '生成前确认', '完成'][i]}</button>)}</nav>}
      <main ref={content} aria-busy={busy}>
        {!historyOpen && !busy && props.listTasks && draft.plan && <div className="recreation-history-heading"><button type="button" onClick={() => setHistoryOpen(true)}><ArrowLeft size={13}/>返回记录</button></div>}
        {historyOpen && props.listTasks && <RecreationHistory list={props.listTasks} running={busy} onBack={leaveHistory} onResume={async task => { if (controller.current || !props.onResumeTask) return; await persist(latest.current); await props.onResumeTask(task); setHistoryOpen(false); setView(recreationResumeStage(latest.current)) }}/>}
        <div hidden={historyOpen}>
        {!busy && props.initial.plan && view !== 'result' && <div className="recreation-restored-note"><Check size={14}/><span>已找回上次制作记录。已完成且设置未变的素材会继续复用。</span></div>}
        {busy && <section className="recreation-progress-view" aria-label="视频复刻制作进度">
          <span className="recreation-progress-symbol"><LoaderCircle size={25} className="recreation-spinner"/></span>
          <h3>{workTitle}</h3><p role="status" aria-live="polite">{stage}</p>
          <div className="recreation-progress-track"><progress value={phaseProgress} max={100} aria-label="当前制作进度"/><div><span>{workCount || '正在处理素材'}</span><span>{providerProgress === undefined ? '处理中' : `${Math.round(providerProgress)}%`}</span></div></div>
          <p>可以收起制作台，继续在画布工作。需要你确认或制作完成时，任务卡会提示。</p>
          <button type="button" className="recreation-background-button" onClick={minimize}><Minus size={14}/>收起，继续在画布工作</button>
          {workTotal > 0 && job === 'keyframes' && <div className="recreation-live-parts">{workShots.map(shot => {
            const originalIndex = draft.plan!.shots.findIndex(item => item.id === shot.id)
            const asset = draft.keyframes[shot.id]
            const done = Boolean(asset?.mediaId), active = currentPart === originalIndex + 1 && !done
            return <div key={shot.id} className={active ? 'is-current' : ''}><span>{done ? <Check size={14}/> : originalIndex + 1}</span><span>画面 {originalIndex + 1}</span><small>{done ? '已完成' : active ? '制作中' : '等待制作'}</small>{asset?.mediaId && <span className="recreation-live-thumbnail"><AssetPreview asset={asset} load={stableLoad} kind="image"/></span>}</div>
          })}</div>}
        </section>}
        {!busy && view === 'source' && canvasPicker && props.listCanvasAssets && <RecreationCanvasPicker key={canvasPicker} kind={canvasPicker} list={props.listCanvasAssets} load={stableLoad} limit={canvasPicker === 'video' ? 1 : RECREATION_LIMITS.images - draft.brandImages.length} excluded={canvasPicker === 'image' ? draft.brandNodeIds?.filter(Boolean) : []} onUse={useCanvasAssets} onBack={() => setCanvasPicker(undefined)}/>}
        {!busy && view === 'source' && !canvasPicker && <section className="recreation-source">
          <div className="recreation-step-intro"><span>第一步</span><h3>把喜欢的视频，换成你的内容</h3><p>放入原视频，再告诉我想换什么。动作、拍摄方式和节奏会参考原视频。</p></div>
          {props.listCanvasAssets && <div className="recreation-source-actions"><span>参考原视频</span><button type="button" onClick={() => void pickCanvasAssets('video')}><Layers size={14}/>从画布选视频</button></div>}
          <div className={`recreation-source-media${draft.source?.mediaId ? ' has-preview' : ''}`}>
            <label className="recreation-upload-button recreation-source-upload" role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.querySelector('input')?.click() } }}><Upload size={17}/><span><b>{draft.source ? '更换原视频' : '拖入原视频，或点击上传'}</b><small>{draft.source?.name ?? '60 秒以内 · MP4 / WebM / MOV · 最大 200 MB'}</small></span><input hidden type="file" accept="video/mp4,video/webm,video/quicktime" onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void importFiles(files) }}/></label>
            {draft.source?.mediaId && <div className="recreation-source-preview"><AssetPreview asset={{ mediaId: draft.source.mediaId, signature: '' }} kind="video" load={stableLoad}/></div>}
          </div>
          <label>你想把什么换成什么？<textarea value={draft.brief} placeholder="例如：把原片主角换成我的吉祥物，保留动作和视频节奏。" onChange={event => change({ brief: event.target.value })}/></label>
          {durationSettings}
          <div className="recreation-brand-heading"><span>想替换的人物 / 场景 / 道具图片</span><div className="recreation-brand-actions">{props.listCanvasAssets && <button type="button" disabled={draft.brandImages.length >= RECREATION_LIMITS.images} onClick={() => void pickCanvasAssets('image')}><Layers size={14}/>从画布选图片</button>}<label className="recreation-upload-button" role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.querySelector('input')?.click() } }}><ImagePlus size={14}/><span>上传 <small>{draft.brandImages.length}/{RECREATION_LIMITS.images}</small></span><input hidden type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void importFiles(files) }}/></label></div></div>
          <small>可添加多个 IP、场景、道具或产品，也可为同一元素提供多个角度的图片。</small>
          <div className="recreation-brands">{draft.brandImages.map((image, i) => <div key={i}><img src={image} alt={`替换素材 ${i + 1}`}/><button type="button" aria-label={`移除替换素材 ${i + 1}`} onClick={() => change({ brandImages: draft.brandImages.filter((_, index) => index !== i), brandNodeIds: draft.brandNodeIds?.filter((_, index) => index !== i) })}><X size={14}/></button></div>)}</div>
          <details className="recreation-disclosure"><summary><ChevronDown size={13}/>需要参考原片台词？<small>选填</small></summary><label>原片台词 / 字幕<textarea value={draft.transcript} placeholder="粘贴台词或 SRT 字幕；当前分析读取画面，不会听取原音轨。" maxLength={12000} onChange={event => change({ transcript: event.target.value })}/></label></details>
        </section>}
        {!busy && view === 'shots' && draft.plan && <>
          <details className="recreation-disclosure recreation-duration" aria-label="复刻方式"><summary>制作方式<small>{storyboardMode ? '逐镜预览' : '直接编辑原视频'} · 可调整</small><ChevronDown size={13}/></summary><div className="recreation-duration-options" role="group" aria-label="复刻方式"><button type="button" aria-pressed={!storyboardMode} disabled={!!draft.wholeVideo?.submitted && !draft.wholeVideo.mediaId} onClick={() => change({ referenceMode: 'direct', wholeVideo: undefined })}>原视频直接替换（推荐）</button><button type="button" aria-pressed={storyboardMode} disabled={!!draft.wholeVideo?.submitted && !draft.wholeVideo.mediaId} onClick={() => change({ referenceMode: 'storyboard', wholeVideo: undefined })}>逐镜预览（旧版流程）</button></div><small>{storyboardMode ? '逐镜生成确认图，再作为视频参考。不同预览可能有外形差异。' : '学习原片的连续动作，统一元素特征后直接生成整条视频，不需要逐镜生成替换图。'}{draft.wholeVideo?.submitted && !draft.wholeVideo.mediaId ? '原视频任务尚未取回，请先完成或处理原任务后切换。' : ''}</small></details>
          {!storyboardMode && <RecreationSubjectReview plan={draft.plan} images={draft.brandImages} onChange={plan => change({ plan })}/>}
          {storyboardMode ? <RecreationShotReview plan={draft.plan} frames={draft.frames} onChange={plan => change({ plan })} onError={setError}/> : <details className="recreation-disclosure"><summary>查看原片分析与高级调整<small>可跳过</small><ChevronDown size={13}/></summary><RecreationShotReview plan={draft.plan} frames={draft.frames} direct onChange={plan => change({ plan })} onError={setError}/></details>}
        </>}
        {!busy && view === 'frames' && draft.plan && <section className="recreation-frame-review">
          <div className="recreation-step-intro"><span>生成前确认</span><h3>{storyboardMode ? '确认整条视频的内容和画面' : '按原视频连续动作，统一替换所需元素'}</h3><p>{storyboardMode ? '下面是整条视频的画面顺序。确认后，一次生成一条完整视频。' : '先确认替换后的分镜预览，满意后用原视频驱动整段动作。确认生成视频后才会使用视频额度。'}</p></div>
          <section className="recreation-whole-confirmation" aria-label="完整视频生成确认">
            <strong>{targetSeconds ?? '—'} 秒 · 1 条完整视频</strong>
            <dl><div><dt>原片时长</dt><dd>{draft.metadata?.seconds.toFixed(2)} 秒</dd></div><div><dt>输出规格</dt><dd>{draft.ratio} · {draft.resolution.toUpperCase()}</dd></div><div><dt>视频模型</dt><dd>{videoModel?.name || '请选择支持整段参考的模型'}</dd></div><div><dt>声音 / 字幕</dt><dd>{draft.audio ? '生成声音' : '无声'} · {draft.captions ? '按方案生成字幕' : '无字幕'}</dd></div></dl>
            {draft.durationMode !== 'custom' && draft.metadata && Math.abs(draft.metadata.seconds - Math.round(draft.metadata.seconds)) > .001 && <small>接口采用整秒时长，本次目标为 {targetSeconds ?? '待设置'} 秒；原片精确时长如上。</small>}
            <p>{draft.brief}</p><small>{storyboardMode ? '完整原视频、替换图片和已确认的整体预览，会一起交给视频模型。' : '完整原视频与主体参考图会一起交给支持视频编辑的模型。全片保持元素特征一致；实际动作和外形稳定性以模型输出为准。'}</small>
          </section>
          {durationSettings}
          {boardReview && <section className="recreation-unified-preview" aria-label="统一分镜预览"><h4>先看替换后的整体效果</h4><p>统一角色、场景与道具后一次绘制分镜预览。成片由原视频驱动连续动作，预览图不作为逐帧插值输入。</p>
            {draft.reviewPreview?.mediaId && <AssetPreview asset={draft.reviewPreview} kind="image" load={stableLoad}/>}
            {!previewCurrent && <p className="recreation-notice">{draft.reviewPreview?.mediaId ? '替换内容已改变，需要更新预览后再生成视频。' : reviewPending ? '预览已提交，请继续取回原图片。' : '先生成分镜预览，确认满意后再制作完整视频。'}</p>}
            {reviewPending && <div className="recreation-notice" role="status"><p>原预览任务已保留。继续取回只查询和下载原图片，不会重新生成。</p>{draft.reviewPreview?.taskId && <small>任务编号：{draft.reviewPreview.taskId}</small>}{draft.reviewPreview?.readError && <details className="recreation-disclosure"><summary>查看取回失败原因<ChevronDown size={13}/></summary><p>{draft.reviewPreview.readError}</p></details>}</div>}
            <div className="recreation-preview-actions"><button type="button" disabled={reviewPending} onClick={() => setPreviewEditing(value => !value)}>修改整体效果</button><button type="button" onClick={() => void makeReviewPreview(false)}>{reviewPending ? '继续取回原预览' : previewCurrent ? '查看已保存预览' : '生成分镜预览'}</button></div>
            {previewEditing && <label>预览和成片都想怎么改？<textarea value={previewNotes} onChange={event => setPreviewNotes(event.target.value)} maxLength={4000}/><small>修改会重新生成预览，使用图像额度；修改要求也会用于成片。</small><button type="button" disabled={!previewNotes.trim()} onClick={() => void makeReviewPreview(true)}>按修改更新预览</button></label>}
          </section>}
          {!storyboardMode && <section className="recreation-direct-confirmation" aria-label="原视频与主体确认">
            {draft.source?.mediaId && <AssetPreview asset={{ mediaId: draft.source.mediaId, signature: '' }} kind="video" load={stableLoad}/>}
            <div className="recreation-brands">{draft.brandImages.map((image, i) => <div key={i}><img src={image} alt={`全片统一参考图片 ${i + 1}`}/><small>图片 {i + 1}</small></div>)}</div>
            {draft.plan.subjects?.map(subject => <article key={subject.id}><strong>{subject.source} → {subject.target}</strong><p>{subject.identity}</p><small>参考图片：{subject.referenceImages.join('、') || '仅文字描述'}</small></article>)}
            <button type="button" onClick={() => setView('shots')}>修改元素和替换内容</button>
          </section>}
          {storyboardMode && props.reconcileDraft && <button type="button" className="recreation-text-button" onClick={() => void run('keyframes', async () => { setStage('查找画布里已保存的结果…'); const original = latest.current; const repaired = await props.reconcileDraft!(original); await commit(repaired); setView('frames'); setNotice(repaired === original ? '已检查画布，没有发现可补回的预览。缺少的画面可点击“生成这段预览”。' : '已找回画布中的预览画面，没有重新生成。') })}>画布已有结果？查找并补回</button>}
          {storyboardMode && <div className="recreation-preview-grid">{draft.plan.shots.map((shot, i) => {
            const asset = draft.keyframes[shot.id], previous = draft.previousKeyframes?.[shot.id]?.at(-1)
            return <article key={shot.id} aria-label={`画面 ${i + 1} 预览`}><h4>画面 {i + 1} <small>原片 {shot.start.toFixed(1)}–{shot.end.toFixed(1)} 秒{targetSeconds && draft.metadata && Math.abs(targetSeconds - draft.metadata.seconds) > .1 ? ` · 成片 ${recreationOutputTime(draft, shot.start).toFixed(1)}–${recreationOutputTime(draft, shot.end).toFixed(1)} 秒` : ''}</small></h4><AssetPreview asset={asset?.mediaId ? asset : previous ?? asset} load={stableLoad} kind="image"/>
            {!asset?.mediaId && previous && <small>上一版画面 · 新预览尚未完成</small>}{asset?.recoveredFromCanvas && <small className="recreation-recovered"><Check size={12}/>已从画布找回</small>}<p>{shot.camera}</p>
            {asset?.readError && !asset.mediaId && <p className="recreation-notice">{asset.sourceUrl ? '图片已生成，等待取回。' : '原任务已保留，等待取回。'}{asset.readError}</p>}
            <PreviewActions number={i + 1} hasImage={Boolean(asset?.mediaId)} notes={shot.previewNotes} pending={Boolean(asset?.taskId || asset?.sourceUrl || asset?.submitted)} onGenerate={(regenerate, notes) => void makeKeyframes({ shotId: shot.id, regenerate, notes })}/>
            {asset && !asset.mediaId && <details className="recreation-disclosure"><summary>预览任务记录<ChevronDown size={12}/></summary><p>{asset.taskId ? `任务编号：${asset.taskId}` : '上次请求未返回结果，请先核对服务商记录。'}</p><button type="button" onClick={() => void makeKeyframes({ shotId: shot.id, regenerate: true })}>重新提交这张预览（可能计费）</button></details>}
          </article>})}</div>}
          <button type="button" className="recreation-text-button" onClick={() => setView('source')}>还不满意？修改替换要求</button>
          {draft.wholeVideo && !draft.result && <section className="recreation-whole-task" aria-label="完整视频任务记录"><h4>完整视频任务</h4><p>{draft.wholeVideo.mediaId ? `已保存返回视频${draft.wholeVideo.outputSeconds ? `，实际 ${draft.wholeVideo.outputSeconds.toFixed(2)} 秒` : ''}，尚待核对。` : draft.wholeVideo.taskId ? `任务编号：${draft.wholeVideo.taskId}` : draft.wholeVideo.sourceUrl ? '结果已返回，可以继续保存。' : '上次请求未返回任务编号，请先核对服务商记录。'}</p>{draft.wholeVideo.mediaId && <AssetPreview asset={draft.wholeVideo} kind="video" load={stableLoad}/>}<button type="button" onClick={() => void makeVideo(true)}>重新提交完整视频（可能计费）</button></section>}
        </section>}
        {!busy && view === 'result' && draft.result && <section><div className="recreation-step-intro"><span>制作完成</span><h3>你的完整视频做好了</h3><p>{draft.wholeVideo?.outputSeconds ? `${draft.wholeVideo.outputSeconds.toFixed(2)} 秒 · ` : ''}成片已保存在画布，可以查看或导出。</p></div><div className="recreation-result"><AssetPreview asset={draft.result} load={stableLoad} kind="video"/></div></section>}
        {!busy && view !== 'result' && !canvasPicker && preflight}
        {!busy && view !== 'result' && !canvasPicker && productionSettings}
        {!busy && !draft.textModelKey && <div className="recreation-notice"><p>先连接一个能看懂画面的模型，就可以开始。</p><button type="button" onClick={() => void configureModels()}>配置模型</button></div>}
        {!draft.wholeVideo?.mediaId&&draft.wholeVideo?.submitted&&<div className="recreation-video-wait"><VideoTaskWaitNotice submittedAt={draft.wholeVideo.request?.submittedAt} resultUrl={draft.wholeVideo.sourceUrl} taskId={draft.wholeVideo.taskId} consoleUrl={videoModel&&videoTaskConsoleUrl(videoModel.settings.baseUrl)}/></div>}
        {notice && <p className="recreation-notice" role="status">{notice}</p>}
        {activeIssue && <p className="recreation-error" role="alert">{activeIssue}</p>}
        </div>
      </main>
      {dragging && <div className="recreation-drop-indicator" aria-live="polite"><Upload size={24}/><strong>松开以添加视频或替换图片</strong></div>}
      <footer><div className="recreation-footer-note">{busy ? <><span>{workCount || workTitle}</span><small>收起后会继续制作</small></> : <><span>{view === 'shots' && totalParts ? storyboardMode ? `整体预览 ${draft.plan!.shots.filter(shot => draft.keyframes[shot.id]?.mediaId).length}/${totalParts}` : '确认元素与替换内容' : view === 'frames' && totalParts ? `${targetSeconds ?? '—'} 秒 · 1 条完整视频` : '内容自动保存在画布'}</span><small>{reviewPending ? '继续取回不会重新生成图片' : view === 'frames' ? '确认后提交整段视频生成，会使用视频额度' : '可随时收起，稍后继续'}</small></>}</div>
        {busy ? <button type="button" onClick={() => controller.current?.abort()}>停止制作</button> : historyOpen ? <button type="button" className="is-primary" disabled={!props.onNewTask} onClick={() => void startNewTask()}>新建复刻</button> : canvasPicker ? <button type="button" onClick={() => setCanvasPicker(undefined)}>返回素材</button> : <>
          {view === 'source' && <button type="button" className="is-primary" disabled={!draft.source || !draft.brief.trim() || !draft.textModelKey} onClick={() => void analyze()}><RefreshCw size={14}/>帮我看懂原视频</button>}
          {(view === 'shots' || view === 'frames') && reviewPending && <button type="button" className="is-primary" onClick={() => void makeReviewPreview()}>继续取回预览（不重新生成）</button>}
          {view === 'shots' && !reviewPending && <button type="button" className="is-primary" disabled={!!modelIssue || !!subjectIssue || !!planIssue} onClick={() => storyboardMode ? void makeKeyframes() : boardReview ? void makeReviewPreview() : setView('frames')}>{storyboardMode || boardReview ? '内容没问题，生成预览' : '替换没问题，继续'}</button>}
          {view === 'frames' && !reviewPending && <button type="button" className="is-primary" disabled={!draft.wholeVideo?.submitted&&(!!modelIssue || !!subjectIssue || !!planIssue || !!(storyboardMode && draft.plan?.shots.some(shot => !draft.keyframes[shot.id]?.mediaId)) || !!(boardReview && !previewCurrent))} onClick={() => void makeVideo()}>{draft.wholeVideo?.submitted&&!draft.result ? '取回上次完整视频（不重新计费）' : `确认并生成 ${targetSeconds ?? '—'} 秒完整视频`}</button>}
          {view === 'result' && <button type="button" className="is-primary" onClick={() => void finish()}>完成，回到画布</button>}
        </>}
      </footer>
      {(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const).map(edge => <div key={edge} className={`recreation-window-resize edge-${edge}`} role="button" tabIndex={edge === 'se' ? 0 : -1} aria-label={`调整视频制作台大小（${({ n: '上侧', ne: '右上角', e: '右侧', se: '右下角', s: '下侧', sw: '左下角', w: '左侧', nw: '左上角' })[edge]}）`} {...floating.resizeProps(edge)}/>)}
    </dialog>
  </>
})
