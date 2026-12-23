import specifications from './hfsyModelSpecs.json'
import { resolveProviderLabel } from './imageApi'
import { hfsyVideoFamily } from './hfsyVideoFamilies'
const labels:Record<string,string>={reference_images:'参考图片',images:'参考图片',image:'参考图片',videos:'参考视频',audios:'参考音频',duration:'成片时长',ratio:'画幅',orientation:'横竖屏',resolution:'清晰度',size:'输出尺寸',prompt:'提示词'}
export function ModelReferenceSpecs({baseUrl,model}:{baseUrl?:string;model?:string}) {
  if(!baseUrl||!model||resolveProviderLabel(baseUrl)!=='HFSY')return null
  const spec=(specifications.models as Record<string,{parameters:{name:string;description:string}[];notes:string[]}>)[model.toLowerCase()]
  if(!spec)return null
  if(hfsyVideoFamily(baseUrl,model))return <div className="hfsy-model-details">
    <details><summary>素材要求</summary><dl>{spec.parameters.filter(parameter=>['images','videos','audios'].includes(parameter.name)).map(parameter=><div key={parameter.name}><dt>{labels[parameter.name]}</dt><dd>{parameter.description.replace(/URL数组/g,'素材').replace(/URL/g,'链接')}</dd></div>)}</dl>{spec.notes.map(note=><p key={note}>{note}</p>)}</details>
    <details><summary>接口详情</summary><p>实际型号：<code>{model}</code></p><dl>{spec.parameters.map(parameter=><div key={parameter.name}><dt>{parameter.name}</dt><dd>{parameter.description}</dd></div>)}</dl></details>
  </div>
  return <details className="model-reference-specs"><summary>素材与输出规格</summary><dl>{spec.parameters.map(parameter=><div key={parameter.name}><dt>{labels[parameter.name]||(/image_url/.test(parameter.name)?'参考图片':/video_url/.test(parameter.name)?'参考视频':/audio_url/.test(parameter.name)?'参考音频':parameter.name)}</dt><dd>{parameter.description}</dd></div>)}</dl>{spec.notes.length>0&&<ul>{spec.notes.map(note=><li key={note}>{note}</li>)}</ul>}<small>按当前厂商模型文档校验；本地视频托管上限 24 MB，超出可使用公网来源链接。</small></details>
}
