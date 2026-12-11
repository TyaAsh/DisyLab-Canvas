export type CameraSettings = { lens?: string; focal?: string; aperture?: string }
export type DirectorSettings = { camera?: CameraSettings; styleId?: string; motionId?: string }
export type DirectorOption = { id: string; name: string; guide: string }

export const DIRECTOR_STYLES = [
  { id:'retro-symmetry', name:'复古对称美学', guide:'正面居中、严谨对称构图，复古布景，柔和粉彩与暖色胶片质感，克制且略带诙谐的电影氛围。' },
  { id:'3d-animation', name:'3D动画风', guide:'院线三维动画电影质感，鲜明的形体轮廓与自然表演；毛发、织物和硬表面材质层次清晰，柔和全局光照与电影布光，保留角色设计感。' },
  { id:'digital-realism-comic', name:'数字写实漫画', guide:'三维动画与二维手绘融合的电影画面：角色具有明确设计感与立体体积，以雕塑般的面部、发束和块面光影塑形，材质呈手绘上色质感，避免真人照片叠描边。人物、衣物及布景融入少量断续墨线和手绘排线；仅在深暗部使用细网点，高光边缘带克制的印刷套色偏移。暖金色阳光与青蓝阴影构成冷暖对照，保留空间纵深、硬边投影和漫画印刷质感。' },
  { id:'healing-anime', name:'治愈日漫风', guide:'手绘日式动画，清透自然光、水彩般背景、细腻云层与植被，温柔日常叙事和宁静治愈氛围。' },
  { id:'hongkong-night', name:'港夜迷离风', guide:'港式都市夜景，霓虹与湿润街道反射，青绿和暖红交织，浅景深、胶片颗粒，朦胧而孤独的电影气息。' },
  { id:'gothic-horror', name:'哥特式恐怖', guide:'哥特建筑、尖拱与阴影，冷色低调照明，薄雾、烛光与强烈明暗对照，压抑神秘但不依赖血腥画面。' },
  { id:'shaw-wuxia', name:'邵氏武侠风', guide:'复古武侠电影布景，古典服饰与江湖意境，鲜明色彩、戏剧化灯光、宽银幕构图及老胶片质感。' },
  { id:'psychedelic-youth', name:'美式迷幻青春', guide:'美式青春电影，梦幻紫蓝与洋红光影、柔焦光晕、细腻颗粒，强烈的青春情绪与迷离夜色。' },
  { id:'liminal-space', name:'异常阈限空间', guide:'空旷无人、似曾相识的过渡空间，重复的建筑结构和人工灯光，过分整洁的环境，安静、超现实且微妙不安。' },
] as const

/** Content-independent design language. Preview subjects and scenes are never generation templates. */
const STYLE_DESIGN_LANGUAGE:Partial<Record<typeof DIRECTOR_STYLES[number]['id'],string>>={
  '3d-animation':'Feature-film stylized 3D animation. Sculpted appealing silhouettes and a clear hierarchy of broad, medium and fine shapes; intentional anatomy and expressive facial proportions with readable eyelids, brows and asymmetric acting. Groom fur in coherent clumps that support the underlying shapes; keep cloth weave, matte paint, metal and translucent surfaces physically distinct. Use physically based material response, soft global illumination, believable contact shadows, controlled subsurface scattering and cinematic key/fill/rim relationships. Preserve designed animation forms rather than photographic anatomy. Avoid plastic collectible toys, stuffed-animal texture, generic glossy mascots, chibi proportions, oversized glass eyes, comic ink outlines or halftone overlays. Adapt palette, setting and subject to the user’s scene instead of forcing a particular animal, costume or time of day.',
  'digital-realism-comic':'Dimensional hand-painted CG and graphic comic-film rendering. Sculpted designed forms, expressive simplified facial geometry, sculptural hair masses and coherent 3D perspective; paint the material and tonal planes rather than tracing a photograph. Confident graphic hard-edged shadow shapes with controlled cel-like midtones, retaining volume, depth and convincing contact. Embed sparse broken ink accents and small intentional hand-drawn hatches in skin, fabric and set surfaces; fine halftone only in selected deep shadows and very restrained CMYK registration at occasional edges. Use cinematic warm/cool lighting separation appropriate to the scene. Avoid photographic skin pores, photo-plus-outline filters, uniform noise overlays, flat cartoons, thick outlines around every edge and glossy plastic. Keep the user’s subject, identity, action, setting and composition independent of the preview.',
}

export const CAMERA_OPTIONS: Record<keyof CameraSettings, readonly DirectorOption[]> = {
  lens:[{id:'auto',name:'自动',guide:''},{id:'spherical',name:'球面镜头',guide:'球面镜头，自然透视与圆润焦外。'},{id:'anamorphic',name:'变形宽银幕',guide:'变形宽银幕镜头的椭圆焦外与克制的横向耀光，保持用户指定画幅。'},{id:'macro',name:'微距镜头',guide:'微距镜头，贴近主体展示微小结构和表面细节。'},{id:'fisheye',name:'鱼眼镜头',guide:'鱼眼镜头，超广视野与明显的桶形透视。'},{id:'black-diffusion',name:'黑柔',guide:'使用镜前黑柔滤镜，柔化高光反差并产生柔和光晕，保留自然肤质、眼睛及主体细节；不要将整幅画面模糊化。'}],
  focal:[{id:'auto',name:'自动',guide:''},...[18,24,35,50,85,135].map(mm=>({id:String(mm),name:`${mm}mm`,guide:`全画幅等效 ${mm}mm 焦距，${mm<=24?'宽广视野，强调空间纵深':mm<=50?'自然视角与环境关系':'中长焦压缩空间，突出主体'}。`}))],
  aperture:[{id:'auto',name:'自动',guide:''},...[1.4,2.8,4,5.6,8,11].map(f=>({id:String(f),name:`f/${f}`,guide:`光圈 f/${f}，${f<=2.8?'浅景深，主体清晰且背景柔和虚化':f<=5.6?'适中景深，兼顾主体与环境':'较深景深，前后景保留清晰细节'}。`}))],
}

export const DIRECTOR_MOTIONS = [
  {id:'front-follow',name:'迎面跟拍',guide:'镜头在主体前方平稳后退，保持迎面行进的主体大小与距离。'},
  {id:'side-follow',name:'侧面跟拍',guide:'镜头与行进主体平行移动，从侧面稳定跟拍，背景产生侧向视差。'},
  {id:'left',name:'镜头左移',guide:'摄影机向左水平移动，主体与背景产生真实视差，不是原地摇镜。'},
  {id:'right',name:'镜头右移',guide:'摄影机向右水平移动，主体与背景产生真实视差，不是原地摇镜。'},
  {id:'up',name:'镜头上移',guide:'摄影机平稳垂直升高，逐步显露更高的视点与环境。'},
  {id:'down',name:'镜头下移',guide:'摄影机平稳垂直降低，逐步接近主体与地面。'},
  {id:'push',name:'急速推进',guide:'摄影机快速向主体推进，产生强烈纵深与接近感，结尾平稳落定。'},
  {id:'pull',name:'急速后移',guide:'摄影机快速远离主体，扩大视野并揭示周围环境，结尾平稳落定。'},
  {id:'fpv',name:'FPV穿越机',guide:'FPV 第一人称飞行摄影，贴近环境快速穿行，伴随自然倾斜与连续空间变化。'},
  {id:'gimbal-spin',name:'盗梦空间',guide:'盗梦空间式云台360°旋转运镜（Inception / SpinShot / barrel roll），参考香港叮叮车交错掠过时的旋转转场节奏：镜头朝向主体，沿拍摄方向平稳前移，同时绕镜头光轴持续向同一方向翻转一整圈（360°），整个取景空间与地平线由正立经过侧倾、倒置再回到正立，形成天地翻转的视觉感受；场景结构保持刚性，不折叠建筑、不扭曲空间。主体保持在画面中心附近，前后景产生真实移动视差，旋转匀顺、起止平缓，保留近景掠过时自然的方向性运动模糊。如需转场，在近景遮挡或快速掠过处衔接，前后镜头匹配旋转方向、角度和速度。不是绕主体公转、水平全景摇摄或让主体自身旋转；按用户场景拍摄，不复制示例中的电车或街景。'},
  {id:'spiral',name:'盘旋抬升',guide:'摄影机围绕主体螺旋环绕并缓慢升高，连续揭示环境与空间层次。'},
  {id:'handheld',name:'手持拍摄',guide:'自然手持摄影，克制且不规则的细微晃动与呼吸感，主体保持可辨认。'},
  {id:'low-orbit',name:'低角度环绕',guide:'摄影机保持低机位仰视并围绕主体移动，强调主体轮廓与背景视差。'},
  {id:'pov',name:'第一视角',guide:'使用人物第一人称主观视角前进，带自然步行起伏，让观众置身场景。'},
  {id:'dolly-zoom',name:'希区柯克',guide:'滑动变焦（dolly zoom）：摄影机后移同时拉长焦距，保持主体画面大小基本不变，背景透视明显压缩。'},
  {id:'bullet-time',name:'子弹时间',guide:'主体动作近乎凝固，摄影机快速环绕冻结的瞬间，突出空间关系与时间停滞感。'},
  {id:'whip-pan',name:'快速摇摄',guide:'摄影机快速水平摇转，运动中出现自然方向性模糊，结尾准确停在主体上。'},
  {id:'step-print',name:'定格抽帧',guide:'以低采样率抽帧及重复帧形成分明的时间节拍和残影，主体动作具有定格般的顿挫感。'},
  {id:'rack-focus',name:'焦点转移',guide:'机位保持稳定，焦点从近处主体缓慢转到背景，再回到主体，明确展示前后景清晰与虚化的交换。'},
  {id:'robot-arm',name:'机械臂',guide:'精密机械臂摄影，沿平滑可重复的弧线接近并绕过主体，稳定、准确地改变机位和视角。'},
] as const

export function normalizeDirectorSettings(value: unknown): DirectorSettings {
  if (!value || typeof value !== 'object') return {}
  const input=value as DirectorSettings, result:DirectorSettings={}
  if (input.camera && typeof input.camera==='object') {
    const camera:CameraSettings={}
    for(const key of Object.keys(CAMERA_OPTIONS) as (keyof CameraSettings)[]) {
      const option=CAMERA_OPTIONS[key].find(option=>option.id===input.camera?.[key]&&option.id!=='auto')
      if(option)camera[key]=option.id
    }
    if(Object.keys(camera).length)result.camera=camera
  }
  if(DIRECTOR_STYLES.some(style=>style.id===input.styleId))result.styleId=input.styleId
  if(DIRECTOR_MOTIONS.some(motion=>motion.id===input.motionId))result.motionId=input.motionId
  return result
}

type DirectorSource={director?:unknown;creationRequest?:{parameters?:{directorSettings?:unknown}}}

/** Explicit current choices (including {}) win; legacy candidates can recover their saved request choices. */
export function inheritDirectorSettings(source:DirectorSource,kind?:'image'|'video'|'text'):DirectorSettings {
  const settings=Object.prototype.hasOwnProperty.call(source,'director')
    ?normalizeDirectorSettings(source.director):readDirectorSettings(source.creationRequest?.parameters?.directorSettings)??{}
  if(kind==='text')return {}
  if(kind==='image')delete settings.motionId
  if(kind==='video')delete settings.camera
  return settings
}

export function directorSettingsFromRequest(request?:{parameters?:{directorSettings?:unknown}}):DirectorSettings {
  return readDirectorSettings(request?.parameters?.directorSettings)??{}
}

export function directorPrompt(value: unknown, kind:'image'|'video') {
  const settings=normalizeDirectorSettings(value)
  const camera=kind==='image'?Object.entries(settings.camera??{}).map(([key,id])=>CAMERA_OPTIONS[key as keyof CameraSettings].find(option=>option.id===id)?.guide).filter(Boolean):[]
  const style=DIRECTOR_STYLES.find(style=>style.id===settings.styleId)
  const motion=kind==='video'?DIRECTOR_MOTIONS.find(motion=>motion.id===settings.motionId):undefined
  const styleGuide=style&&[
    `视觉风格：${style.name}。${style.guide}`,
    STYLE_DESIGN_LANGUAGE[style.id],
    '风格继承范围：造型设计、材质表现、光影组织、笔触与渲染语言。主体身份、物种、服装、动作、场景、构图和叙事由用户当前提示词决定，不复制预览图的具体内容。内容参考用于保留身份与结构，最终视觉表现遵循所选风格。',
    kind==='video'?'在整个镜头的连续帧中保持一致的造型比例、材质与渲染语言，避免中途切换为其他画风。':undefined,
  ].filter(Boolean).join('\n')
  const lines=[...camera,styleGuide,motion&&`运镜：${motion.name}。${motion.guide}`].filter(Boolean)
  return lines.length?`【导演设置】\n${lines.join('\n')}`:''
}

export function removeDirectorSetting(value:unknown,tool:'camera'|'style'|'motion'):DirectorSettings {
  const settings=normalizeDirectorSettings(value)
  delete settings[tool==='camera'?'camera':tool==='style'?'styleId':'motionId']
  return settings
}

export function serializeDirectorSettings(value:unknown) {
  const settings=normalizeDirectorSettings(value)
  return Object.keys(settings).length?JSON.stringify(settings):undefined
}
export function readDirectorSettings(value:unknown):DirectorSettings|undefined {
  try { const settings=normalizeDirectorSettings(typeof value==='string'?JSON.parse(value):value); return Object.keys(settings).length?settings:undefined } catch { return undefined }
}
