import * as T from 'three'
import { glow } from './world.js'
const V=T.Vector3
export function combatFx(scene,actors) {
  const effects=[]
  const circle=new T.RingGeometry(.965,1,112)
  const disc=new T.RingGeometry(.017,1,100)
  function ring(color,geo=circle) {
    const m=new T.Mesh(geo,new T.MeshBasicMaterial({color,transparent:true,opacity:.8,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide}))
    m.rotation.x=-Math.PI*.5
    scene.add(m)
    return m
  }
  function wave(pos,size=7,hot=false){
    for(let i=0;i<3;i++){
      const m=ring(hot?0xff6341:0x9fe5ff)
      m.position.copy(pos)
      m.position.y+=.13+i*.11
      effects.push({m,t:-i*.089,size,life:.42+i*.08})
    }
  }
  const boss=actors.find(a=>a.boss)
  const blast=ring(0xff4319),area=ring(0xff3717,disc)
  const tmp=new V()
  for (const actor of actors){
    const geometry=new T.BufferGeometry()
    const n=10, pos=new T.BufferAttribute(new Float32Array(n*6),3)
    const rgb=[],idx=[]
    for(let i=0;i<n;i++){
      const a=i*2,f=(1-i/n)**1.4
      rgb.push(f,f,f,f*.1,f*.1,f*.1)
      if(i)idx.push(a-2,a-1,a,a,a-1,a+1)
    }
    geometry.setAttribute('position',pos)
    geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    geometry.setIndex(idx)
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({color:actor.player?0xffdf9a:0xfe5721,transparent:true,blending:T.AdditiveBlending,opacity:.46,depthWrite:false,vertexColors:true,side:T.DoubleSide}))
    scene.add(mesh)
    mesh.frustumCulled=false
    const gem=glow(actor.grip,0,.26,0,actor.player?0xffd467:0xff5715,1.2)
    actor.trail=()=>{
      const u=actor.action
      const phase=u?.type==='attack'?u.t/u.len:-1
      gem.visible=phase>0&&phase<.67
      gem.material.opacity=.6+phase*1.1
      const visible=actor.root.visible && phase>(u?.heavy?.37:.25)&&phase<.82
      if(visible){
        const arr=pos.array
        arr.copyWithin(6,0)
        actor.tip.getWorldPosition(tmp)
        pos.setXYZ(0,tmp.x,tmp.y,tmp.z)
        actor.grip.getWorldPosition(tmp)
        pos.setXYZ(1,tmp.x,tmp.y,tmp.z)
        if(!mesh.visible)for(let i=1;i<n;i++)arr.copyWithin(i*6,0,6)
        pos.needsUpdate=true
        mesh.material.opacity=.7*Math.max(0,Math.sin((phase-.19)*4.95))
      }
      mesh.visible=visible
    }
  }
  const beacon=glow(scene,0,0,0,0xffbb33,3,1.32)
  const beam=glow(scene,0,0,0,0xffef6a,1.34,2)
  beam.scale.y=3.6
  return {wave,update(dt,drop){
    for(const a of actors)a.trail()
    for(let i=effects.length-1;i>=0;i--){
      const e=effects[i]
      e.t+=dt
      const f=e.t/e.life
      e.m.visible=f>0
      e.m.scale.setScalar(Math.max(.01,e.size*(1-(1-f)**2)))
      e.m.material.opacity=Math.max(0,1-f)
      if(f>=1){e.m.removeFromParent();e.m.material.dispose();effects.splice(i,1)}
    }
    const a=boss.action
    blast.visible=area.visible=!!(a?.quake&&!a.hit&&boss.hp>0)
    if(blast.visible){
      const f=Math.min(1,a.t/(a.len*.57))
      for(const m of [area,blast]){
        m.position.copy(boss.root.position)
        m.position.y+=.16
        m.scale.setScalar(m===blast?5:5*f)
        m.material.opacity=m===blast?.4+f*.55:f*.28
      }
    }
    beacon.visible=beam.visible=!!drop
    if(drop){
      beacon.position.set(drop.x,drop.y+.27,drop.z)
      beam.position.copy(beacon.position)
    }
  }}
}
