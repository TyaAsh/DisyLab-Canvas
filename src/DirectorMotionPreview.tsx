import { useEffect, useRef } from 'react'
import { directorMotionPose } from './directorMotion'
import type { Mesh } from 'three'

export default function DirectorMotionPreview({motionId}:{motionId:string}) {
  const hostRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const host=hostRef.current
    if(!host)return
    let disposed=false,frame=0,release=()=>{}
    void import('three').then(async THREE=>{
      const modules=motionId==='rack-focus'?await Promise.all([import('three/addons/postprocessing/EffectComposer.js'),import('three/addons/postprocessing/RenderPass.js'),import('three/addons/postprocessing/BokehPass.js')]):undefined
      if(disposed)return
      const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'})
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.setClearColor('#d2d9d1');host.append(renderer.domElement)
      const scene=new THREE.Scene();scene.fog=new THREE.Fog('#d2d9d1',10,29)
      const camera=new THREE.PerspectiveCamera(42,1,.1,60)
      scene.add(new THREE.HemisphereLight('#fff8e7','#526456',2.8))
      const sun=new THREE.DirectionalLight('#fff4dc',3);sun.position.set(4,8,6);scene.add(sun)
      const material=(color:string)=>new THREE.MeshStandardMaterial({color,roughness:.82})
      const ground=new THREE.Mesh(new THREE.PlaneGeometry(60,60),material('#8d9d82'));ground.rotation.x=-Math.PI/2;ground.position.y=-.02;scene.add(ground)
      const path=new THREE.Mesh(new THREE.PlaneGeometry(2.4,50),material('#c4beac'));path.rotation.x=-Math.PI/2;scene.add(path)
      for(let i=0;i<20;i++){
        const tree=new THREE.Group(),trunk=new THREE.Mesh(new THREE.CylinderGeometry(.09,.13,1.3,6),material('#6c6050')),leaves=new THREE.Mesh(new THREE.ConeGeometry(.8,2.6,7),material(i%3?'#617c62':'#85966c'))
        trunk.position.y=.65;leaves.position.y=2;tree.add(trunk,leaves);tree.position.set((i%2?1:-1)*(3+(i%3)*1.15),0,6-Math.floor(i/2)*3);scene.add(tree)
      }
      for(let i=0;i<4;i++){
        const arch=new THREE.Group(),stone=material('#c5c9b8')
        for(const x of [-1.9,1.9]){const pillar=new THREE.Mesh(new THREE.BoxGeometry(.45,3.5,.5),stone);pillar.position.set(x,1.75,0);arch.add(pillar)}
        const lintel=new THREE.Mesh(new THREE.BoxGeometry(4.25,.45,.5),stone);lintel.position.y=3.5;arch.add(lintel);arch.position.z=-5-i*5;scene.add(arch)
      }
      const subject=new THREE.Group(),coat=material('#a25c47'),skin=material('#d5b896'),dark=material('#303c36')
      const torso=new THREE.Mesh(new THREE.CylinderGeometry(.24,.34,.8,9),coat);torso.position.y=1.05
      const head=new THREE.Mesh(new THREE.SphereGeometry(.2,12,8),skin);head.position.y=1.68;subject.add(torso,head)
      const legs:Mesh[]=[]
      for(const x of [-.14,.14]){const leg=new THREE.Mesh(new THREE.BoxGeometry(.17,.64,.2),dark);leg.position.set(x,.32,0);subject.add(leg);legs.push(leg)}
      if(motionId==='bullet-time'){
        // Freeze a visibly moving pose and airborne particles; only the camera orbits.
        torso.rotation.z=-.22;head.position.x=.13;legs[0].rotation.x=.85;legs[1].rotation.x=-.65
        for(const side of [-1,1]){const arm=new THREE.Mesh(new THREE.CylinderGeometry(.07,.08,.68,7),coat);arm.position.set(side*.42,1.2,side*.15);arm.rotation.z=side*.95;subject.add(arm)}
        for(let i=0;i<14;i++){const particle=new THREE.Mesh(new THREE.IcosahedronGeometry(.055+(i%3)*.015,0),material(i%2?'#d0b875':'#e0dfc5'));const angle=i*2.4;particle.position.set(Math.sin(angle)*(1+(i%3)*.2),.45+(i%5)*.3,Math.cos(angle)*(1+(i%3)*.2));scene.add(particle)}
      }
      scene.add(subject)
      const composer=modules?new modules[0].EffectComposer(renderer):undefined
      const bokeh=modules?new modules[2].BokehPass(scene,camera,{focus:6,aperture:.0003,maxblur:.025}):undefined
      if(modules&&composer&&bokeh){composer.addPass(new modules[1].RenderPass(scene,camera));composer.addPass(bokeh)}
      const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;renderer.setSize(host.clientWidth,host.clientHeight,false);composer?.setSize(host.clientWidth,host.clientHeight);camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix()}
      const observer=new ResizeObserver(()=>{resize();if(reduced.matches)draw(performance.now())});observer.observe(host);resize()
      const reduced=matchMedia('(prefers-reduced-motion: reduce)'),started=performance.now()
      const draw=(time:number)=>{
        if(disposed)return
        const phase=reduced.matches ? .22 : ((time-started)%4500)/4500,pose=directorMotionPose(motionId,phase)
        subject.position.z=pose.subjectZ
        if(['front-follow','side-follow','pov','step-print'].includes(motionId)){legs[0].rotation.x=Math.sin(pose.sceneTime*Math.PI*6)*.35;legs[1].rotation.x=-legs[0].rotation.x}
        camera.position.set(pose.x,pose.y,pose.z);camera.fov=pose.fov;camera.updateProjectionMatrix();camera.lookAt(pose.tx,pose.ty,pose.tz);camera.rotateZ(pose.roll)
        if(bokeh)(bokeh.uniforms as Record<string,{value:number}>).focus.value=pose.focus
        if(composer)composer.render();else renderer.render(scene,camera)
        if(!reduced.matches)frame=requestAnimationFrame(draw)
      }
      release=()=>{cancelAnimationFrame(frame);observer.disconnect();bokeh?.dispose();composer?.dispose();scene.traverse(object=>{if(object instanceof THREE.Mesh){object.geometry.dispose();for(const item of Array.isArray(object.material)?object.material:[object.material])item.dispose()}});renderer.dispose();renderer.domElement.remove()}
      draw(performance.now())
    }).catch(()=>{release()})
    return()=>{disposed=true;release()}
  },[motionId])
  return <div ref={hostRef} className="director-motion-live" aria-hidden="true"/>
}
