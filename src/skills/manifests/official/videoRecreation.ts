import type { SkillManifest } from '../../types'

export const VIDEO_RECREATION_SKILL: SkillManifest = {
  id: 'official.video-recreation', slug: 'video-recreation', version: '1.3.0', name: '视频复刻',
  description: '学习原视频的连续动作，确认全片统一的主体替换与成片时长，直接生成一条完整视频。',
  kind: 'video', execution: 'configured', source: 'official', enabled: true,
  parameters: [{ name: 'subject', label: '品牌与替换要求', type: 'string', bind: 'prompt', required: true }],
  inputs: [{ name: 'source', type: 'video', required: true }, { name: 'brandImages', type: 'image', multiple: true }],
  output: { name: 'recreatedVideo', type: 'video' },
  template: { prompt: '学习完整原片的连续动作、人物对应关系、景别、运镜和节奏。默认采用原视频直接替换：先识别同一主体贯穿不同镜头的身份，确认原片中的谁替换成哪个人物或产品，以及参考图编号、固定外形与保留内容。再让用户确认成片时长、画幅、声音和模型，确认前不得提交付费生成。先一次生成统一角色、场景、道具的分镜预览，让用户修改与确认。分镜图只供审阅，修改要求进入成片方案，不把独立改图做成分镜拼图输入视频模型。直接将完整原视频与统一的主体参考图一次提交给支持视频编辑的模型，保持动作轨迹、遮挡和人物身份连续，输出一条完整视频。逐镜预览仅在用户主动选择时使用。成片时长默认跟随原片，也可指定（例如15秒样片生成10秒），按目标时长调整完整内容的节奏。禁止逐镜生成视频或拼接成片；模型不支持主体替换或目标时长时，应在提交前提示更换模型，不能静默降级或承诺逐帧一致。没有转录时不得编造原片台词。\n\n{{subject}}' },
  capability: { supportedModes: ['video_recreation'], requiresReference: true, allowedModelCapabilities: ['text', 'image', 'video'] }, createdAt: 0, updatedAt: 0,
}

export const isVideoRecreationSkill = (skill: Pick<SkillManifest, 'id' | 'source'>) => skill.source === 'official' && skill.id === VIDEO_RECREATION_SKILL.id
