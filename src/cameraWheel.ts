export const CAMERA_WHEEL_ROW_HEIGHT = 72
export const CAMERA_WHEEL_COPIES = 5

export function wrapCameraWheelIndex(index:number,count:number) {
  return count>0?((index%count)+count)%count:0
}

/** Recenter on an identical copy while retaining the fractional scroll offset. */
export function rebaseCameraWheel(position:number,count:number) {
  if(count<=0)return 0
  return position<count||position>=count*(CAMERA_WHEEL_COPIES-1)
    ?count*2+wrapCameraWheelIndex(position,count):position
}

export function nearestCameraWheelRow(index:number,position:number,count:number) {
  return count>0?Math.round((position-index)/count)*count+index:0
}

/** Frame-rate independent input smoothing: large mouse-wheel notches still move continuously. */
export function advanceCameraWheel(position:number,destination:number,elapsedMs:number) {
  return position+(destination-position)*(1-Math.exp(-Math.max(0,elapsedMs)/42))
}
