/** DOM wheel delta modes: pixel, line, page. Keep trackpads at their native resolution. */
export function wheelPixels(delta:number,mode:number,page=128) {
  return delta*(mode===1?16:mode===2?page:1)
}

export type CarouselWheelState={amount:number;lastEvent:number;lastStep:number}
export function carouselWheelStep(state:CarouselWheelState,delta:number,time:number) {
  if(time-state.lastEvent>160||Math.sign(delta)!==Math.sign(state.amount))state.amount=0
  state.lastEvent=time
  state.amount+=delta
  if(Math.abs(state.amount)<40||time-state.lastStep<240)return 0
  const direction=Math.sign(state.amount)
  state.amount=0;state.lastStep=time
  return direction
}
