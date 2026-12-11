export const VIDEO_WAIT_WARNING_MS = 5 * 60 * 1000
export function videoWaitMessage(submittedAt:string|undefined,hasResult:boolean,now=Date.now()) {
  const started=Date.parse(submittedAt||'')
  if(!Number.isFinite(started)||now-started<VIDEO_WAIT_WARNING_MS)return ''
  return hasResult?'厂商已返回结果，正在下载保存。若等待较久，可前往上游厂商下载；取回原任务不会重新计费。':'任务已等待超过五分钟，厂商可能仍在排队或生成。可继续等待，或前往上游厂商查看任务；取回原任务不会重新计费。'
}
export function videoTaskConsoleUrl(base:string) {try{const url=new URL(base);if(!/^https?:$/.test(url.protocol))return;if(/(?:^|\.)hfsyapi\.cn$/i.test(url.hostname))return 'https://www.hfsyapi.cn/console/task';return url.origin}catch{return}}
