import voices from './seedTtsVoices.json'

// Official HFSY documentation: /docs/api?model=seed-tts-3 (2026-12-23).
// IDs must remain strings: these values exceed JavaScript's safe integer range.
export const seedTtsVoices: { id: string; name: string }[] = voices
export function seedTtsCharacters(prompt: string) { return Array.from(prompt).length }
export function seedTtsUnits(prompt: string, minimum = 0) { return Math.ceil(Math.max(seedTtsCharacters(prompt), minimum, 1) / 1000) }
export function seedTtsBody(prompt: string, voice: string) {
  if (!prompt.trim() || prompt.includes('\u0000')) throw new Error('请输入朗读原文，不能全为空白或包含空字符。')
  if (seedTtsCharacters(prompt) > 10000) throw new Error('Seed TTS 3 单次最多 10,000 个字符，含标点、空格和换行；请分段提交。')
  if (typeof voice !== 'string' || !voice.trim()) throw new Error('请在音频参数中选择音色或填写字符串音色 ID。')
  return { model: 'seed-tts-3', prompt, voice_id: voice.trim() }
}
