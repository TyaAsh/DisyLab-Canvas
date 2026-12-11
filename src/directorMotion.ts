/** Optical paths for the local motion preview; no network or generation calls. */
export function directorMotionPose(id:string,phase:number) {
  const t=Math.max(0,Math.min(1,phase)),e=t*t*(3-2*t),a=e*Math.PI*1.25
  let x=0,y=1.6,z=6,fov=42,roll=0,tx=0,ty=1,tz=0,subjectZ=0,focus=6,sceneTime=0
  switch(id){
    case 'front-follow':z=6-e*3;tz=-e*3;subjectZ=-e*3;sceneTime=t;break
    case 'side-follow':x=5;z=3-e*5;tz=-e*5;subjectZ=-e*5;sceneTime=t;break
    case 'left':x=2-e*4;break
    case 'right':x=-2+e*4;break
    case 'up':y=1+e*4;break
    case 'down':y=5-e*4;break
    case 'push':z=9-e*6.2;break
    case 'pull':z=2.8+e*6.2;break
    case 'fpv':x=Math.sin(e*Math.PI*2)*2;z=10-e*14;y=1.3+Math.sin(e*Math.PI)*1.5;tz=z-5;roll=Math.sin(e*Math.PI*2)*.2;break
    // Roll about the viewing axis while tracking the subject during a short dolly.
    // SpinShot's visual language, not an orbit or a claim about hardware travel limits.
    case 'gimbal-spin':y=1.05;ty=1.05;z=6-e*2;roll=-e*Math.PI*2;break
    case 'spiral':x=Math.sin(a)*5;z=Math.cos(a)*5;y=1+e*4;break
    case 'handheld':x=Math.sin(t*31)*.06;y+=Math.cos(t*27)*.05;roll=Math.sin(t*23)*.015;break
    case 'low-orbit':x=Math.sin(a)*4;z=Math.cos(a)*4;y=.55;ty=1.2;break
    case 'pov':x=Math.sin(t*22)*.05;y=1.6+Math.cos(t*30)*.06;z=7-e*8;tz=z-5;break
    case 'dolly-zoom':z=3+e*6;fov=2*Math.atan(Math.tan(42*Math.PI/360)*3/z)*180/Math.PI;break
    case 'bullet-time':x=Math.sin(e*Math.PI*2)*3.6;z=Math.cos(e*Math.PI*2)*3.6;y=1.6;ty=.95;sceneTime=.25;break
    case 'whip-pan':tx=Math.sin(e*Math.PI*2)*6;ty=1.15;break
    case 'step-print':{const q=Math.floor(t*9)/9;x=Math.sin(q*1.7)*2;z=6-q*2;subjectZ=-q;sceneTime=q;break}
    case 'rack-focus':fov=40;focus=6+Math.sin(t*Math.PI)**2*12;break
    case 'robot-arm':x=Math.sin(e*Math.PI)*2.8;z=6-e*3.5;y=2.8-Math.sin(e*Math.PI)*1.8;break
  }
  return {x,y,z,fov,roll,tx,ty,tz,subjectZ,focus,sceneTime}
}
