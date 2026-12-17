import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomSeed, clamp } from './render.js'
import { createKnight } from './knight.js'
import { buildCathedral } from './cathedral.js'
import { paving, ravens } from './detail.js'
import { buildWilds } from './wilds.js'

const V=T.Vector3, pi=Math.PI
export const altar = new V(-2.8,0,14)
export const gate = new V(0,2.25,-32.8)
export const relics=[
  {id:0,x:5.7,z:7.3,name:'Осколок рассвета',description:'Сосуд фляги расширен. Теперь у вас на один глоток больше.',icon:0},
  {id:1,x:-9.8,z:-2.7,name:'Знак паломника',description:'Когда хранители отреклись от света, паломники вплавь добрались до звонницы. Последний из них оставил этот знак. Защита в бою повышена на 15%.',icon:2},
  {id:2,x:8.4,z:-15.6,name:'Клинок сумерек',description:'Кромка клинка потемнела от пепла, но сохранила остроту. Урон меча увеличен на 8.',icon:1},
  {id:3,x:-8.5,z:-15.7,name:'Язык колокола',description:'В тишине камня зародился новый звук. Расход духа на погребальный звон снижен до 30.',icon:5},
  {id:4,x:8,z:21.5,name:'Прах странника',description:'В складках ветхого плаща ещё тлеют золотые искры. Вы получили 180 пепла.',icon:3}
]
export function height(x,z){
  return Math.abs(x)<9 && z<-25 ? clamp((-z-25)*.25+.04,0,2.25) : 0
}

function stamp(){
  const cn=document.createElement('canvas')
  cn.width=cn.height=128
  const ctx=cn.getContext('2d')
  const grad=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [x,a] of [[0,1],[.08,.82],[.19,.47],[.39,.18],[.68,.041],[1,0]])grad.addColorStop(x,'rgba(255,255,255,'+a+')')
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128)
  return new T.CanvasTexture(cn)
}
const soft=stamp()
export function glow(parent,x,y,z,color,size,opacity=1){
  const sprite=new T.Sprite(new T.SpriteMaterial({map:soft,color,opacity,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false}))
  sprite.scale.setScalar(size)
  sprite.position.set(x,y,z)
  parent.add(sprite)
  return sprite
}
export function shadow(parent,w=2,h=2){
  const obj=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:soft,color:0x040505,transparent:true,depthWrite:false,opacity:.9}))
  obj.position.y=.018
  obj.rotation.x=-pi/2
  parent.add(obj)
  return obj
}

function ruins(scene,mats,obstacles){
  const seed=randomSeed(785), box=new T.BoxGeometry(), groups=new Map()
  function bake(geometry,material,matrix){
    const g=geometry.clone().applyMatrix4(matrix)
    if(!groups.has(material))groups.set(material,[])
    if(!g.attributes.color) g.setAttribute('color',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(1),3))
    groups.get(material).push(g)
  }
  function place(geom,mat,x,y,z,w,h,d,ry=0,rz=0,rx=0){
    bake(geom,mat,new T.Matrix4().compose(new V(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),new V(w,h,d)))
  }
  const slab=paving()
  // Eroded paving ranges from almost submerged to small walkable islets.
  for(let i=0;i<590;i++){
    let x=(seed()-.5)*31,z=seed()*54-25
    if(Math.abs(x)<3.3 && seed()<.91)continue
    let size=.15+seed()**2*1.35
    if(Math.abs(x)<2)size*=.47
    place(slab(),seed()>.36?mats.rock:mats.darkStone,x,-.099+seed()*.07,z,size,.15,size*(.4+seed()*.6),seed()*1.7,(seed()-.5)*.24,(seed()-.5)*.13)
  }
  for(const [x,z,r] of [[.1,17,1.66],[-2.8,14,1.7],[5.7,7.3,.73],[-5.7,7.3,.77],[0,-25,2]]){
    const n=Math.floor(r/.44)
    for(let i=-n;i<=n;i++)for(let j=-n;j<=n;j++){
      if(Math.hypot(i,j)*.53>r*(.8+seed()*.47))continue
      place(slab(),mats.floor,x+i*.6,-.059+seed()*.044,z+j*.54,.57,.122,.52,seed()*.22-.11,seed()*.094-.047,seed()*.126-.063)
    }
  }
  const marble=mats.moss.clone()
  marble.color.set(0xd0d5d9)
  marble.normalScale.setScalar(.52)
  const trim=mats.trim.clone()
  trim.color.set(0xa6c0ed)
  const stat=createKnight('statue',{stone:marble,trim,darkStone:mats.rock})
  const oct = new T.CylinderGeometry(1,1,1,8)
  for(const [x,z,k] of [[-6,5,1],[6,5,1],[-9,-18,1.17],[9,-18,1.17]]){
    const s=Math.sign(x), h=k*1.94
    obstacles.push({x,z,r:1.75*k})
    const core=shadow(scene,12,12)
    core.position.set(x,.023,z)
    for(const [y,w,d,m] of [[0,2,.29,'darkStone'],[.28,1.86,.24,'trim'],[.51,1.72,.14,'stone'],[.65,1.53,.81,'brick'],[1.46,1.56,.075,'gold'],[1.53,1.71,.19,'trim'],[1.72,1.8,.22,'stone']]){
      place(oct,mats[m],x,(y+d/2)*k,z,w*k,d*k,w*k,pi/8)
    }
    for(let a=0;a<8;a++){
      const angle=a*pi/4
      for(const f of [-1,1])place(box,mats.trim,x+k*(1.412*Math.sin(angle)+f*.47*Math.cos(angle)),1.02*k,z+k*(1.412*Math.cos(angle)-f*.47*Math.sin(angle)),.126*k,.75*k,.14*k,angle)
      place(box,mats.trim,x+1.414*k*Math.sin(angle),1.04*k,z+1.414*k*Math.cos(angle),.34*k,.34*k,.08*k,angle,pi/4)
    }
    stat.root.scale.setScalar(4.3*k)
    stat.root.position.set(x,h,z)
    stat.root.rotation.y=s*(pi-.49)
    stat.root.updateMatrixWorld(true)
    stat.root.traverse(o=>{if(o.isMesh)bake(o.geometry,o.material,o.matrixWorld)})
    // Flickering votive tapers left at each pedestal.
    for(let i=0;i<22;i++){
      const angle=seed()*2.9-1.42, r=k*(1.48+seed()*.24)
      const px=x+r*Math.sin(angle),pz=z+r*Math.cos(angle), y=.517*k,len=.11+.35*seed()
      place(oct,mats.trim,px,y+len/2,pz,.042,len,.042)
      place(oct,ember,px,y+len+.048,pz,.018,.091,.018)
      if(i%4===0)glow(scene,px,y+len+.055,pz,0xff8423,.67,.67)
    }
    glow(scene,x,.81,z+1.6*k,0xff7016,3,.44)
  }
  for(const [mat,geos] of groups){
    const material=mat.clone()
    material.vertexColors=true
    const mesh=new T.Mesh(mergeGeometries(geos),material)
    mesh.castShadow=mesh.receiveShadow=true
    scene.add(mesh)
    for(const g of geos)g.dispose()
  }
}
const ember=new T.MeshBasicMaterial({color:new T.Color(3.2,1.18,.18)})
function anchor(scene,mats,obstacles,noise){
  const fire=new T.Group()
  fire.position.copy(altar)
  obstacles.push({x:altar.x,z:altar.z,r:.57})
  scene.add(fire)
  function base(y,b,t,h,mat){
    const disk=new T.Mesh(new T.CylinderGeometry(t,b,h,14),mat)
    disk.position.y=y
    disk.castShadow=true;disk.receiveShadow=true
    fire.add(disk)
  }
  base(.11,.69,.66,.2,mats.rock)
  base(.24,.56,.4,.11,mats.darkStone)
  base(.41,.37,.295,.25,mats.stone)
  base(.54,.42,.44,.05,mats.gold)
  base(.67,.4,.66,.23,mats.darkStone)
  base(.799,.68,.68,.042,mats.gold)
  base(.824,.53,.52,.025,ember)
  const flame=new T.Mesh(new T.PlaneGeometry(1.7,2.13),new T.ShaderMaterial({
    transparent:true,depthWrite:false, blending:T.AdditiveBlending,
    uniforms:{time:{value:0},noise:{value:noise}},
    vertexShader:`
    varying vec2 v;
    void main(){
      v=uv;
      vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
      p.xy+=position.xy;
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`
    varying vec2 v;
    uniform sampler2D noise;
    uniform float time;
    void main(){
      vec2 uv=vec2(v.x,v.y*.72-time*.63);
      float n=texture2D(noise,uv).b*.67+texture2D(noise,uv*2.85-time*.29).b*.33;
      float s=abs(v.x-.5+(n-.5)*.24-v.y*.083);
      float heat=1.-s*2.57-v.y*1.22+(n-.5)*1.58;
      float a=smoothstep(.04,.31,heat)*smoothstep(0.,.1,v.y)*(1.-smoothstep(.66,1.,v.y));
      gl_FragColor=vec4(vec3(2.,.09,.005)+vec3(3.,1.34,.16)*smoothstep(.18,.75,heat),a);
    }`
  }))
  flame.position.y=1.73
  fire.add(flame)
  const light=new T.PointLight(0xff7717,11,7)
  light.position.y=1.33
  fire.add(light)
  const halo=glow(fire,0,1.22,0,0xff7812,4.2,.9)
  const flicker=new T.PointLight(0xffb161,2.7,4.5)
  scene.add(flicker)
  const caches=relics.map(({x,z})=>{
    const g=new T.Group()
    g.position.set(x,.13,z)
    scene.add(g)
    const core=glow(g,0,.33,0,0xffe6a3,1.33,1.36)
    core.scale.x=.56
    glow(g,0,.21,0,0xffae38,1.87,.64)
    const stone=new T.Mesh(new T.OctahedronGeometry(.098),ember)
    g.add(stone)
    stone.scale.set(.65,1.95,.65)
    return {g,stone}
  })
  return (time,collected,hero)=>{
    light.intensity=13+Math.sin(time*16)+Math.sin(time*24)*1.3
    halo.material.opacity=light.intensity*.068
    flame.material.uniforms.time.value=time
    flicker.position.copy(hero).add(new V(-.45,1.67,.66))
    caches.forEach(({g,stone},i)=>{
      g.visible=!collected.includes(i)
      stone.rotation.y=time*2
      stone.position.y=.31+Math.sin(time*2.6+i)*.075
    })
  }
}

// Shared transient particle buffer for embers, steel sparks, ash and healing.
function particles(scene){
  const N=1350, pos=new Float32Array(N*3), colors=new Float32Array(N*3), sizes=new Float32Array(N)
  const list=[], rand=randomSeed(87)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(pos,3))
  geo.setAttribute('color',new T.BufferAttribute(colors,3))
  geo.setAttribute('size',new T.BufferAttribute(sizes,1))
  const mesh=new T.Points(geo,new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader:`
    attribute float size;
    attribute vec3 color;
    varying vec3 tint;
    void main(){
      tint=color;
      vec4 p=modelViewMatrix*vec4(position,1.);
      gl_PointSize=clamp(size*680./max(.1,-p.z),1.,46.);
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`
    varying vec3 tint;
    void main(){
      float f=clamp(1.-2.*length(gl_PointCoord-.5),0.,1.);
      gl_FragColor=vec4(tint,f*f);
    }`
  }))
  mesh.frustumCulled=false
  scene.add(mesh)
  function put(i,x,y,z,r,g,b,s){
    pos[3*i]=x; pos[3*i+1]=y;pos[3*i+2]=z
    colors[i*3]=r;colors[i*3+1]=g;colors[i*3+2]=b
    sizes[i]=s
  }
  const ambient=Array.from({length:880},()=>[rand()*34-17,rand()*12,rand()*60-32,rand()])
  function burst(point,kind='spark',count=32){
    const c=({hit:[2,.096,.008],spark:[4,1.63,.37],magic:[.39,1.69,3.8],heal:[3,1.8,.4],water:[.42,.61,.82]})[kind]
    const slow=kind==='heal'||kind==='magic'
    for(let i=0;i<count && list.length<N-1000;i++){
      const v=new V(rand()-.5,rand()*.83,rand()-.5).multiplyScalar(slow?2.45:kind==='water'?2.4:7)
      const p=point.clone()
      if(slow)p.y+=rand()*1.04
      list.push({p,v,c,s:.029+rand()*.082,life:slow?1.13:rand()*.49+.2,gravity:slow?-.35:10})
    }
  }
  return {burst,update(t,dt){
    let idx=0
    for(const [x,y,z,s] of ambient){
      const f=.28+.64*Math.sin(t*s+y*26)**2
      put(idx++,x+Math.sin(t*.2+s*37)*1.8,(y+t*.19*s)%12,z+Math.cos(t*.17+s*29),1.65*f,.96*f,.34*f,.027+.072*s)
    }
    for(let i=0;i<76;i++){
      const a=i*13.72,f=(t*.48+i*.137)%1
      put(idx++,altar.x+.37*Math.cos(a)+f*.55+Math.sin(a+f*7)*.14,1+f*2.48,altar.z+.36*Math.sin(a),3*(1-f),.82*(1-f),.044,.045*(1-f))
    }
    for(let i=list.length-1;i>=0;i--){
      const e=list[i]
      e.life-=dt
      e.v.y-=e.gravity*dt
      e.p.addScaledVector(e.v,dt)
      if(e.life<=0 || e.p.y<0){list.splice(i,1);continue}
      put(idx++,e.p.x,e.p.y,e.p.z,...e.c,e.s*Math.min(e.life*6,1))
    }
    for(const a of Object.values(geo.attributes))a.needsUpdate=true
    geo.setDrawRange(0,idx)
  }}
}
export function world(scene,mats,noise){
  const obstacles=[]
  const structure=buildCathedral(scene,mats,obstacles)
  const birds=ravens(scene)
  const trees=buildWilds(scene,mats,obstacles)
  ruins(scene,mats,obstacles)
  const altarFx=anchor(scene,mats,obstacles,noise)
  const dust=particles(scene)
  return {obstacles,burst:dust.burst,update(time,dt,found,hero){
    if(typeof structure==='function') structure(time)
    else structure?.update?.(time)
    birds(time)
    trees(time)
    altarFx(time,found,hero)
    dust.update(time,dt)
  }}
}
