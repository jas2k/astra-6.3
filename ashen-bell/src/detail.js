import * as T from 'three'
import {randomSeed} from './render.js'

// Scabbed slab edges, bevels and weather-darkened sides. Each slab samples a different patch of stone.
export function paving(){
  const rand=randomSeed(1196)
  const slabs=[]
  for(let n=0;n<26;n++){
    const g=new T.BufferGeometry(),pos=[],uv=[],rgb=[],idx=[]
    const u=rand()*.65,v=rand()*.65,brightness=.63+rand()*.48
    const contour=[]
    for(let i=0;i<4;i++){
      const a=i*Math.PI*.5,c=Math.cos(a),s=Math.sin(a)
      const cut=rand()**3*.23+.042
      for(const [x,z] of [[.5-cut,.5],[.5,.5-cut],[.5-rand()*.024,.12],[.5,-.13]]){
        contour.push([x*c+z*s,z*c-x*s])
      }
    }
    const N=contour.length
    for(const [k,h,b] of [[1,-.5,.32],[.992,.34,.53],[.93,.473,.97],[.8,.505,1.03]]){
      for(const [x,z] of contour){
        const r=k+rand()*.02, val=b*brightness*(.84+rand()*.16)
        pos.push(x*r,h+rand()*.065,z*r)
        uv.push(u+x*r*.33+h*.023,v+z*r*.33+h*.012)
        rgb.push(val,val,val)
      }
    }
    for(let j=0;j<3;j++)for(let i=0;i<N;i++){
      const k=i+j*N,l=(i+1)%N+j*N
      idx.push(k,l,l+N,k,l+N,k+N)
    }
    pos.push(0,.52,0);rgb.push(brightness,brightness,brightness);uv.push(u,v)
    for(let i=0;i<N;i++)idx.push(i+3*N,(i+1)%N+3*N,4*N)
    for(const [key,data,size] of [['position',pos,3],['uv',uv,2],['color',rgb,3]])g.setAttribute(key,new T.Float32BufferAttribute(data,size))
    g.setIndex(idx);g.computeVertexNormals()
    slabs.push(g)
  }
  return ()=>slabs[Math.floor(rand()*slabs.length)]
}

export function ravens(scene){
  const rand=randomSeed(68),pi=Math.PI
  const flock=Array.from({length:18},()=>({
    phase:rand()*8, offset:rand()*1.25, height:14+rand()*11, speed:.121+rand()*.031, radius:7+rand()*9, size:.62+rand()*.58
  }))
  const g=new T.BufferGeometry()
  const geo=new T.BufferAttribute(new Float32Array(flock.length*36*3),3)
  g.setAttribute('position',geo)
  const birds=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide,color:0x16171b}))
  birds.frustumCulled=false
  scene.add(birds)
  return function(t){
    let idx=0
    for(const b of flock){
      const theta=t*b.speed+b.offset+pi*1.03
      const x=Math.cos(theta)*b.radius, z=-13+Math.sin(theta)*b.radius*.55
      const y=b.height+Math.cos(b.phase+t*.47)*.98
      const yaw=Math.atan2(-Math.sin(theta),.55*Math.cos(theta))
      const c=Math.cos(yaw)*b.size,s=Math.sin(yaw)*b.size
      function put(dx,dy,dz){geo.setXYZ(idx++,x+dx*c+dz*s,y+dy*b.size,z-dx*s+dz*c)}
      const beat=t*(8.4+b.speed*20)+b.phase
      const flap=Math.sin(beat)*T.MathUtils.smoothstep(Math.sin(t*1.1+b.phase),-.32,.38)
      for(const side of [-1,1]){
        const mid=.164*flap,tip=.37*flap-.08*Math.cos(beat)+.035
        const reach=side*(.56-.078*flap*flap)
        const elbow=side*.265
        put(0,.015,.25);put(.067*side,0,.01);put(0,0,-.209)
        put(0,0,-.09);put(.09*side,.02,-.26);put(0,0,-.27)
        put(0,0,.084);put(elbow,mid,.13);put(0,0,-.12)
        put(elbow,mid,.13);put(elbow,mid,-.075);put(0,0,-.12)
        put(elbow,mid,.13);put(reach,tip,-.07);put(elbow,mid,-.075)
        put(elbow,mid,-.052);put(reach*.93,tip,-.139);put(reach,tip,-.07)
      }
    }
    geo.needsUpdate=true
  }
}
