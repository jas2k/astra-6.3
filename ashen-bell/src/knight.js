import * as THREE from 'three'

const PI = Math.PI
const TAU = 2 * PI
const { sin, cos, abs, max, min, pow, sqrt } = Math
const V = (x=0, y=0, z=0) => new THREE.Vector3(x, y, z)
const clamp = x => max(0, min(1, x))
const smooth = (a,b,t) => { const x=clamp((t-a)/(b-a)); return x*x*(3-2*x) }
const mix = (a,b,t) => a+(b-a)*t

function joint(parent, name, x=0, y=0, z=0) {
  const part = new THREE.Group()
  part.name = name
  part.position.set(x,y,z)
  parent.add(part)
  return part
}

// Each joint is a rigid assembly. Loft, engraving and rivet primitives write
// straight into a single indexed buffer per finish, no mesh per ornament.
function forge(parent, quality) {
  const batches = new Map()
  function batch(material) {
    if (!batches.has(material)) batches.set(material,{p:[],uv:[],c:[],i:[],seams:[]})
    return batches.get(material)
  }
  function vertex(b,p,u,v,shade) {
    const id = b.p.length/3
    b.p.push(p.x,p.y,p.z)
    b.uv.push(u,v)
    b.c.push(shade,shade,shade)
    return id
  }
  function join(b,start,n,reverse=false) {
    for(let i=0;i<n;++i) {
      const a=start+i, c=a+n+1
      if(reverse) b.i.push(a,a+1,c,c,a+1,c+1)
      else b.i.push(a,c,a+1,c,c+1,a+1)
    }
  }

  // Profile goes from foot to crown. Radius, depth, centre and patina can
  // vary at each station. Angular cuts make the lames overlap like scales.
  function loft(material, rows, segments=14, form, from=-PI, to=PI, caps=true) {
    const b=batch(material), n=max(5,Math.round(segments*quality))
    const closed=to-from>TAU-0.00001
    const width=rows.reduce((m,r)=>max(m,r[1],r[2]),0)*(to-from)
    const first=b.p.length/3
    let offset=0
    rows.forEach(([y,rx,rz,z=0,x=0,tone=1],j)=>{
      const start=b.p.length/3
      if(j) offset+=Math.hypot(y-rows[j-1][0],rx-rows[j-1][1],rz-rows[j-1][2])
      for(let k=0;k<=n;k++){
        const a=mix(from,to,k/n)
        const p=V(x+rx*sin(a),y,z-rz*cos(a))
        if(form) form(p,a,j)
        vertex(b,p,k/n*width*1.45,offset*1.45,tone*(.983+.017*cos(11*a+3*j)))
      }
      if(closed) b.seams.push([start,start+n])
      if(j>0) join(b,start-n-1,n)
    })
    if(caps) {
      for(const row of [0,rows.length-1]){
        const [y,,,z=0,x=0,tone=1]=rows[row]
        const start=first+row*(n+1)
        const c=vertex(b,V(x,y,z),0,0,tone*.62)
        for(let k=0;k<n;k++){
          if(!row)b.i.push(c,start+k,start+k+1)
          else b.i.push(c,start+k+1,start+k)
        }
      }
    }
  }
  function tube(material, points, radius, sides=6) {
    const b=batch(material), n=max(4,Math.round(sides*quality))
    const positions=points.map(p=>V(...p))
    let right, length=0
    positions.forEach((p,j)=>{
      const direction=positions[min(j+1,positions.length-1)].clone().sub(positions[max(0,j-1)]).normalize()
      if(j) length+=p.distanceTo(positions[j-1])
      if(!right) right=abs(direction.z)>.94 ? V(1,0,0) : V(0,0,1)
      right.addScaledVector(direction,-right.dot(direction)).normalize()
      const up=V().crossVectors(direction,right)
      const r=Array.isArray(radius)?radius[j]:radius
      const start=b.p.length/3
      for(let k=0;k<=n;k++){
        const a=TAU*k/n
        vertex(b,p.clone().addScaledVector(right,cos(a)*r).addScaledVector(up,sin(a)*r),k/n*r*TAU,length*1.45,.95)
      }
      b.seams.push([start,start+n])
      if(j)join(b,start-n-1,n,true)
    })
  }
  function stud(material,x,y,z,r,depth=r,height=r,n=7) {
    loft(material,[[y-height,r*.23,depth*.23,z,x,.48],[y,r,depth,z,x],[y+height*.8,r*.62,depth*.62,z,x],[y+height,r*.1,depth*.1,z,x]],n,null,-PI,PI,false)
  }
  function finish() {
    for(const [material,b] of batches) {
      const g=new THREE.BufferGeometry()
      g.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3))
      g.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2))
      g.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3))
      g.setIndex(b.i)
      g.computeVertexNormals()
      const normal=g.attributes.normal
      for(const [l,r] of b.seams) {
        const n=V().fromBufferAttribute(normal,l).add(V().fromBufferAttribute(normal,r)).normalize()
        normal.setXYZ(l,n.x,n.y,n.z)
        normal.setXYZ(r,n.x,n.y,n.z)
      }
      const mesh=new THREE.Mesh(g,material)
      mesh.castShadow=mesh.receiveShadow=true
      parent.add(mesh)
    }
  }
  return {loft,tube,stud,finish}
}

const materialCache=new WeakMap()
function finishes(mats,kind) {
  if(!materialCache.has(mats)) materialCache.set(mats, {})
  const cache=materialCache.get(mats)
  if(cache[kind]) return cache[kind]
  if(kind==='statue') return {iron:mats.stone,brass:mats.trim,hide:mats.darkStone,eye:mats.darkStone,cloth:mats.stone}
  const boss=kind==='boss', undead=kind==='enemy'
  function metal(source,color,roughness,metalness){
    const m=source.clone()
    m.color.set(color)
    m.roughness=roughness
    if(m.roughnessMap) {
      // The metal scan is dark sRGB. Remap its green channel into a worn
      // satin finish while keeping the local mottling at grazing angles.
      m.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float pitting = texture2D( roughnessMap, vRoughnessMapUv * 4.7 + .375 ).g;
           float burnish = smoothstep(.011,.051,texelRoughness.g*.76+.24*pitting);
           float grime = 1.-smoothstep(.006,.022,pitting);
           diffuseColor.rgb *= mix(vec3(.48,.35,.27),vec3(1.),burnish)*(1.-.24*grime);
           roughnessFactor=clamp(.66*roughness+3.1*roughnessFactor+.117*(1.-burnish)+.101*grime, .185, .91);`
        )
      }
    }
    m.metalness=metalness
    m.vertexColors=true
    m.side=THREE.DoubleSide
    if(m.normalScale) m.normalScale.setScalar(.31)
    return m
  }
  const iron=metal(mats.steel,boss?0x655a54:undead?0x93806c:0xaeb4be,undead?.48:.31,.8)
  const brass=metal(mats.gold,boss?0xe99e53:undead?0xa38565:0xefbc73,.34,.78)
  const hide=metal(mats.leather,0x48322a,.85,.04)
  const eye=new THREE.MeshBasicMaterial({color:boss?0xff7c28:undead?0xffae67:0x100d0b,toneMapped:false})
  if(!undead&&!boss)eye.color.set(0x0b0909)
  const cloth=new THREE.MeshStandardMaterial({
    roughness:.92,metalness:.035,side:THREE.DoubleSide,
    vertexColors:true,alphaTest:.49,
    normalMap:mats.cloth?.normalMap||null,normalScale:new THREE.Vector2(.29,.29),
    color:typeof document==='undefined'?0x8e1618:0xffffff,
    map:typeof document==='undefined'?null:weave(kind)
  })
  return cache[kind]={iron,brass,hide,eye,cloth}
}

// Embroidered eclipse, broken pinions and a votive sword. The emblem lives
// in textile coordinates so it deforms naturally with every fold.
function weave(kind) {
  const width=768, height=1024
  const canvas=document.createElement('canvas')
  canvas.width=width; canvas.height=height
  const ctx=canvas.getContext('2d')
  const boss=kind==='boss', undead=kind==='enemy'
  const grad=ctx.createLinearGradient(0,0,0,height)
  grad.addColorStop(0,boss?'#532328':undead?'#474036':'#711728')
  grad.addColorStop(.21,boss?'#79202b':undead?'#665448':'#ac2832')
  grad.addColorStop(.72,boss?'#39171d':undead?'#3a352d':'#731321')
  grad.addColorStop(1,'#271817')
  ctx.fillStyle=grad
  ctx.fillRect(0,0,width,height)
  let seed=127318
  function random(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296 }
  ctx.translate(width/2,0)
  function mark(d,w=3,fill=false,c='#e1b671') {
    const p=new Path2D(d)
    ctx.lineWidth=w
    ctx.strokeStyle=c
    ctx.fillStyle=c
    if(fill)ctx.fill(p)
    else ctx.stroke(p)
  }
  ctx.globalAlpha=undead?.38:.77
  for(let i=0;i<2;++i){
    ctx.save()
    ctx.scale(i?-1:1,1)
    mark('M350 0 L350 994 M325 0 L325 994',4)
    mark('M364 0 L364 980 M317 0 L317 980',2)
    for(let y=0;y<965;y+=46) {
      ctx.save()
      ctx.translate(337,y)
      mark('M0 0 L12 23 L0 46 L-12 23 Z M0 13 L3 23 L0 33 L-3 23Z',2)
      ctx.restore()
    }
    if(!undead){
      mark('M13 294 Q79 320 147 255 L282 131 Q265 239 122 329 Q58 374 13 319 Z',2,true)
      mark('M93 280 Q182 228 229 144 L172 206 Q191 187 198 139 Q118 255 93 258 Z',2,true)
      for(let j=0;j<6;++j) {
        ctx.save()
        ctx.translate(0,j*26)
        ctx.scale(1-j*.087,1)
        mark('M32 343 Q163 362 269 224 Q235 310 133 343 L165 340 Q85 393 32 353 Z',1,true)
        ctx.restore()
      }
      mark('M15 375 Q87 500 205 424 Q121 495 96 458 Q145 507 79 531 L93 496 Q39 475 15 410 Z',2,true)
      mark('M64 367 Q141 416 283 259 Q241 333 212 338 M0 592 Q-117 536 -199 566 Q-126 576 -126 613 Q-97 557 0 607',4)
      mark('M0 594 Q128 557 205 614 Q88 599 28 638 L0 742 L0 700 L9 644 L0 652',2,true)
      mark('M0 717 C180 620 248 520 230 405 C260 530 136 662 0 717',2,true)
      for(let j=0;j<=8;j++){
        ctx.save()
        ctx.translate(231*cos(PI*j/23),432+270*sin(PI*j/23))
        ctx.rotate(j*.12)
        mark('M0 0 Q34 -13 38 -50 Q12 -35 0 0 M-4 -6 Q-9 -43 -21 -52 Q-28 -31 -4 -6',2,true)
        ctx.restore()
      }
    }
    ctx.restore()
  }
  if(!undead){
    ctx.save()
    ctx.translate(0,259)
    ctx.fillStyle=boss?'#441719':'#831822'
    ctx.beginPath();ctx.arc(0,0,76,0,TAU);ctx.fill()
    for(const r of [45,51,68,76]) {
      ctx.strokeStyle='#e5c181'
      ctx.lineWidth=r===68?5:2
      ctx.beginPath();ctx.arc(0,0,r,0,TAU);ctx.stroke()
    }
    for(let i=0;i<32;i++){
      ctx.rotate(TAU/32)
      mark('M-3 -79 L0 -'+(i%4===0?123:i%2===0?105:90)+' L3 -79 Z',1,true)
    }
    mark('M0 -43 L6 -9 L36 0 L6 9 L0 43 L-6 9 L-36 0 L-6 -9 Z',1,true)
    ctx.restore()
    mark('M0 332 L15 401 L9 581 L0 705 L-9 581 L-15 401 Z M0 375 L-4 572 L0 617 L4 572Z',2,true)
    mark('M0 635 Q-75 593 -138 660 Q-66 622 0 731 Q66 622 138 660 Q75 593 0 635Z',3)
    mark('M0 725 L15 754 L0 805 L-15 754 Z',3)
  }
  ctx.globalAlpha=1
  const image=ctx.getImageData(0,0,width,height)
  const pixels=image.data
  for(let y=0;y<height;y++) {
    for(let x=0;x<width;x++) {
      const ix=(y*width+x)*4
      const weave=(x+y)%3===0?.81:1
      const fade=.92+.085*sin(x*.13)+.043*sin(x*.52+y*.028)+.034*sin(x*.036-y*.059)
      const wear=(random()*.41+.765)*fade*weave
      pixels[ix]*=wear;pixels[ix+1]*=wear;pixels[ix+2]*=wear
    }
  }
  ctx.putImageData(image,0,0)
  for(let i=0;i<3000;i++){
    const y=height*sqrt(random())
    ctx.globalAlpha=.05+.29*random()
    ctx.fillStyle=random()>.9?'#b08e5a':'#140e0b'
    ctx.fillRect((random()-.5)*width,y,.6+3*random(),.6+7*random())
  }
  ctx.globalAlpha=1
  ctx.globalCompositeOperation='destination-out'
  for(let i=0;i<95;i++){
    const x=(random()-.5)*width
    const y=height-12-145*pow(random(),3)
    const w=2+random()*11
    ctx.beginPath();ctx.moveTo(x-w,1024);ctx.lineTo(x,y);ctx.lineTo(x+3,y+42)
    ctx.lineTo(x+5,y+25);ctx.lineTo(x+w,1024);ctx.closePath();ctx.fill()
  }
  const tex=new THREE.CanvasTexture(canvas)
  tex.colorSpace=THREE.SRGBColorSpace
  tex.anisotropy=4
  return tex
}

function makeChest(body,m,kind,q) {
  const {iron,brass,hide}=m
  const {loft,tube,stud,finish}=forge(body,q)
  const boss=kind==='boss'
  loft(hide,[[-.075,.169,.119],[.11,.149,.112],[.37,.194,.137],[.511,.23,.112],[.565,.124,.084],[.693,.086,.084]],16)
  const keel=(p,a)=>{ p.z-=.028*pow(max(0,cos(a)),25);p.y-=.036*pow(max(0,cos(a)),6) }
  loft(iron,[[.145,.144,.115],[.193,.153,.127],[.354,.208,.163,-.009],[.428,.217,.151,-.016],[.506,.199,.139],[.56,.155,.112],[.582,.097,.081]],24,keel)
  for(let i=0;i<4;i++){
    const y=.092+i*.048, w=.172-.016*sin(i*.88)
    loft(iron,[[y-.01,w,.139,0,0,.52],[y,w+.006,.145],[y+.01,w,.139],[y+.063,w-.002,.124,0,0,.73]],16,keel)
  }
  loft(brass,[[.265,.184,.146],[.275,.183,.148],[.282,.18,.146]],20,keel)
  loft(hide,[[.007,.182,.145],[.066,.18,.143]],18,(p,a)=>{p.y+=.036*sin(a)})
  for(let side of [-1,1]){
    for(let i=0;i<4;i++){
      const a=i*.49
      stud(brass,side*.182*sin(a),.035+side*.036*sin(a),-.146*cos(a),.007)
    }
    for(let i=0;i<3;i++){
      const x=side*(.04+i*.034)
      tube(i===0?brass:iron,[[x*.44,.247,-.155],[x*.74,.322,-.173+i*.009],[x,.395,-.176+i*.011],[x*1.35,.482,-.151+i*.011],[x*1.39,.517,-.14+i*.017]],[.004,.008,.01,.006,.001])
    }
    // Clasp and chain over the breast.
    stud(brass,side*.154,.491,-.112,.036,.012,.036,10)
    stud(iron,side*.154,.491,-.123,.023,.009,.023)
    tube(brass,[[side*.161,.494,-.128],[side*.113,.452,-.161],[side*.056,.421,-.182],[0,.409,-.2]],.005)
  }
  stud(brass,0,.409,-.203,.024,.011,.036)
  // High stepped gorget rises around the neck and behind the sallet.
  for(let i=0;i<3;i++) {
    const y=.519+i*.049,r=.183-.018*i
    const gorget=(p,a)=>{p.y+=.025*sin(a)**2-.032*cos(a)}
    loft(iron,[[y,r,.152-i*.012,0,0,.63],[y+.012,r+.006,.158-i*.012],[y+.069,r-.026,.117-i*.008]],20,gorget)
    if(i!==1)loft(brass,[[y+.007,r+.007,.16-i*.012],[y+.015,r+.007,.159-i*.012]],20,gorget,-PI,PI,false)
  }
  // The leather yoke sits under the sheet of cloth and seals its collar.
  loft(hide,[[.419,.192,.15,.025],[.481,.205,.168,.02],[.546,.197,.158,.016],[.586,.145,.116,.01]],20,
    (p,a)=>p.y+=.018*cos(a*2),PI*.45,PI*1.55)
  // A pair of braided strands fastens the mantle under the collar.
  for(const s of [-1,1]){
    const strand=[]
    for(let i=0;i<15;i++){
      const u=i/14
      strand.push([s*(.214-.21*u),.568-.107*sin(PI*u*.49)-.014*u,
        .16+.079*sin(PI*u*.46)+.012*sin(u*TAU)])
    }
    tube(brass,strand,.005)
    tube(brass,strand.map(([x,y,z],i)=>[x,y-.012+.004*cos(i*PI),z+.003]),.0035)
    stud(brass,s*.207,.554,.16,.026,.015,.026,10)
    stud(iron,s*.207,.554,.173,.015,.006,.016)
  }
  stud(brass,0,.435,.24,.024,.009,.031,10)
  stud(iron,0,.435,.249,.014,.006,.021)
  if(kind==='hero'){
    // Empty scabbard, suspended by two buckled leather frogs.
    const sheath=[[-.237,.03,-.104],[-.256,-.028,-.076],[-.31,-.183,.019],[-.438,-.506,.198],[-.505,-.687,.292]]
    tube(hide,sheath,[.049,.048,.045,.04,.021],10)
    tube(brass,[sheath[0],[-.244,.006,-.094],sheath[1]],[.053,.052,.049],10)
    tube(brass,[[-.492,-.647,.27],sheath[4],[-.514,-.721,.305]],[.029,.026,.002],10)
    for(let i=0;i<3;i++){
      const u=.139+i*.068
      const x=-.237-.272*u,y=.03-.717*u,z=-.104+.396*u
      tube(brass,[[x,y,z],[x-.003,y-.011,z+.006]],.048,10)
    }
    tube(hide,[[-.137,.034,-.098],[-.236,-.02,-.102],[-.276,-.089,-.046]],[.021,.02,.018])
    tube(hide,[[-.129,.028,.074],[-.206,-.039,.102],[-.31,-.181,.026]],[.022,.02,.018])
  }
  if(boss)for(const s of [-1,1]){
    tube(brass,[[.128*s,.57,.06],[.173*s,.673,.108],[.207*s,.778,.149]],[.034,.022,.001])
  }
  finish()
}

function makeHelm(head,m,kind,q) {
  const {iron,brass,hide,eye}=m
  const {loft,tube,stud,finish}=forge(head,q)
  const boss=kind==='boss', enemy=kind==='enemy'
  const sallet=(p,a,j)=>{
    const plume=pow(max(0,-cos(a)),4)
    if(j<5){p.z+=plume*.065*(1-j/5);p.y-=plume*.05*(1-j/5)}
    p.y+=.004*cos(a*8)
  }
  loft(hide,[[-.028,.076,.065],[.071,.106,.12],[.187,.116,.127],[.245,.085,.103]],18)
  loft(iron,[[.109,.132,.137,.018,0,.55],[.118,.137,.142,.017],[.173,.124,.137,.005],[.207,.117,.13,.004],[.241,.106,.118,.004],[.268,.091,.102],[.292,.063,.078],[.306,.036,.048],[.311,.008,.011]],28,sallet)
  // Distinct fluted neck guard and rolled rim.
  for(let i=0;i<3;i++){
    const y=.076-i*.025, r=.131+i*.006
    loft(iron,[[y,r,.138,.059,0,.54],[y+.007,r+.005,.14,.059],[y+.048,r-.009,.13,.052]],16,(p,a)=>{p.y+=.049*sin(a)**2;p.z+=.013*cos(6*a)},PI*.44,PI*1.56,false)
  }
  loft(brass,[[.11,.136,.14,.018],[.117,.138,.143,.018],[.124,.137,.143,.018]],28,sallet,-PI,PI,false)
  for(const s of [-1,1]){
    for(let i=0;i<3;i++){
      const a=.43+i*.413, x=sin(a)*s, z=cos(a)
      tube(i===0?brass:iron,[[x*.017,.31,z*.025],[x*.064,.291,z*.077],[x*.094,.266,z*.101],[x*.115,.219,z*.132],[x*.126,.172,z*.146],[x*.131,.102,z*.16+.027]],[.001,.005,.006,.008,.007,.002])
    }
    stud(brass,.124*s,.144,.012,.018,.026,.026,10)
    stud(iron,.14*s,.144,.012,.009,.014,.014)
    // Black vent slots punched through a sharply creased visor.
    for(let i=0;i<4;i++){
      const a=.33+i*.17
      const x=.126*sin(a)*s,z=-.164*cos(a)
      tube(hide,[[x*.87,.048,z*.952],[x,.085,z-.003]],[.003,.005],5)
    }
  }
  const visor=(p,a)=>{p.y-=.022*pow(max(0,cos(a)),9);p.z-=.031*pow(max(0,cos(a)),17)}
  loft(iron,[[.005,.081,.099],[.049,.111,.154],[.136,.129,.163],[.142,.131,.161]],18,visor,-1.7,1.7)
  loft(hide,[[.142,.128,.16],[.159,.126,.159]],18,visor,-1.45,1.45)
  loft(iron,[[.158,.131,.164],[.171,.134,.167],[.212,.118,.136]],20,visor,-1.65,1.65)
  loft(brass,[[.158,.132,.166],[.164,.136,.168]],20,visor,-1.65,1.65,false)
  if(enemy||boss)for(let s of [-1,1]) {
    const a=s*.34
    loft(eye,[[.148,.13,.162],[.155,.131,.163]],6,visor,a-.215,a+.215,false)
  }
  tube(enemy?iron:brass,[[0,.047,-.183],[0,.151,-.201],[0,.214,-.165],[0,.274,-.105],[0,.31,-.047],[0,.318,.025],[0,.294,.092],[0,.246,.138],[0,.177,.169],[0,.062,.229]],[.004,.009,.012,.013,.014,.015,.013,.011,.009,.002],7)
  if(boss){
    // Gilt broken crown and backswept horns.
    loft(brass,[[.19,.137,.148],[.205,.139,.149],[.223,.13,.144]],20)
    for(let i=0;i<11;i++){
      const a=i*TAU/11,x=sin(a),z=-cos(a),h=.32+(i%3)*.035+(!i?.18:0)
      tube(brass,[[.134*x,.181,.149*z],[.151*x,.252,.161*z],[.142*x,h-.065,.166*z+.026],[.163*x,h,.184*z+.042]],[.021,.028,.011,.001])
    }
    for(let s of [-1,1]){
      tube(iron,[[.095*s,.192,.002],[.171*s,.207,.031],[.212*s,.254,.101],[.231*s,.349,.177],[.228*s,.422,.206],[.201*s,.533,.209]],[.042,.059,.046,.032,.019,.0001],9)
    }
  }
  finish()
}

function makeLeg(thigh,shin,foot,m,side,q) {
  const {iron,brass,hide}=m
  let f=forge(thigh,q)
  f.loft(hide,[[-.46,.079,.087],[-.317,.069,.073],[-.21,.082,.086],[.009,.095,.102]],12)
  f.loft(iron,[[-.371,.077,.081],[-.32,.081,.085],[-.166,.096,.105],[-.09,.091,.101]],14)
  // Tassets are shingled, with a low point over the outer hip.
  const skirt=(p,a)=>{p.y-=.047*side*sin(a)+.022*cos(a*3)}
  for(let i=0;i<4;i++){
    const y=-.19+i*.046,w=.129-i*.005,d=.147-i*.004
    f.loft(iron,[[y,w,d,-.01,side*.011,.47],[y+.008,w+.004,d+.006,-.01,side*.011],[y+.018,w,d,-.01,side*.011],[y+.082,w-.012,d-.015,-.01,side*.011,.75]],14,skirt,side>0?-1.03:-3.24,side>0?3.24:1.03,false)
    if(i===0)f.loft(brass,[[y+.003,w+.006,d+.006,-.01,side*.011],[y+.012,w+.005,d+.007,-.01,side*.011]],14,skirt,side>0?-1.03:-3.24,side>0?3.24:1.03,false)
    f.stud(brass,side*(w+.014),y-.027,-.031,.006)
  }
  f.finish()
  f=forge(shin,q)
  f.loft(hide,[[-.44,.05,.058],[-.252,.053,.054],[-.159,.066,.071],[.064,.079,.081]],13)
  const ridge=(p,a)=>{p.z-=.017*pow(max(0,cos(a)),18)}
  f.loft(iron,[[-.414,.066,.074],[-.394,.067,.071],[-.342,.057,.063],[-.24,.071,.074,.006],[-.166,.081,.088,.009],[-.107,.082,.084,.007],[-.055,.073,.079,.006]],16,ridge)
  f.loft(brass,[[-.393,.068,.074],[-.384,.067,.073]],14,ridge,-PI,PI,false)
  for(let i=-1;i<=1;i++){
    const y=i*.059
    f.loft(iron,[[y-.052,.083,.086,-.006,0,.54],[y-.035,.095,.104,-.007],[y,.099,.111,-.009],[y+.057,.083,.086]],12,(p,a)=>{p.y-=.021*cos(a)**6;p.x+=side*.025*pow(max(0,side*sin(a)),7)},-1.92,1.92,false)
  }
  f.stud(brass,side*.1,0,0,.015,.024,.026)
  f.tube(brass,[[0,-.394,-.09],[0,-.236,-.088],[0,-.118,-.098]],[.002,.005,.003])
  f.finish()
  f=forge(foot,q)
  f.loft(hide,[[-.085,.08,.173,-.075],[-.058,.084,.177,-.075],[-.01,.081,.154,-.053],[.035,.069,.096]],14)
  f.loft(iron,[[-.059,.083,.181,-.08],[-.027,.084,.179,-.08],[-.007,.073,.167,-.077],[.04,.071,.072,-.025]],16,(p,a)=>{p.y-=.013*cos(a);p.z-=.035*pow(max(0,cos(a)),18)})
  for(let i=0;i<4;i++){
    const z=-.083-.036*i, y=.04-i*.014
    f.tube(iron,[[-.077,-.046,z+.007],[-.069,y-.018,z],[0,y,z-.013],[.069,y-.018,z],[.077,-.046,z+.007]],[.006,.012,.013,.012,.006],5)
  }
  f.finish()
}

function makeArm(upper,lower,hand,m,kind,side,q) {
  const {iron,brass,hide}=m
  const boss=kind==='boss'
  let f=forge(upper,q)
  f.loft(hide,[[-.359,.063,.064],[-.201,.062,.066],[.005,.086,.091]],12)
  f.loft(iron,[[-.281,.073,.077],[-.257,.076,.078],[-.076,.086,.09]],12)
  const pauldron=(p,a,j)=>{
    const s=sin(a)*side
    p.y+=.025*cos(a*4)-.041*s
    p.x+=.016*side
    p.z*=1+.044*cos(8*a)
  }
  for(let i=0;i<3;i++){
    const w=.103+i*.011, d=.111+i*.011, y=-.165+i*.048
    f.loft(iron,[[y,w,d,0,0,.45],[y+.007,w+.005,d+.006],[y+.017,w,d],[y+.079,w-.008,d-.006,0,0,.72]],18,pauldron)
    if(!i)f.loft(brass,[[y+.005,w+.006,d+.006],[y+.013,w+.004,d+.005]],18,pauldron,-PI,PI,false)
  }
  const fluting=(p,a,j)=>{
    const k=j/7, radius=1-k
    p.y+=radius*(.016*cos(a*4)-.032*side*sin(a))
    p.z*=1+.035*cos(a*8)
    p.x+=side*(.016-.051*k)
  }
  f.loft(iron,[[-.059,.15,.149,0,0,.4],[-.051,.157,.157],[-.039,.154,.155],[.013,.148,.154],[.059,.126,.137],[.089,.094,.116],[.105,.068,.084],[.12,.025,.034]],28,fluting)
  f.loft(brass,[[-.052,.161,.161],[-.044,.159,.16]],28,fluting,-PI,PI,false)
  for(let i=-2;i<=2;i++){
    const a=i*.58
    const x=side*cos(a),z=sin(a)
    f.tube(i===0?brass:iron,[[x*.159+side*.012,-.051-.032*cos(a)+.016*cos(a*4),z*.164],[x*.15+.005*side,.022-.018*cos(a),z*.156],[x*.129-.012*side,.061-.012*cos(a),z*.141],[x*.094-.02*side,.091,z*.119],[x*.034-.036*side,.12,z*.042]],[.003,.008,.009,.007,.001])
    f.stud(brass,x*.156+side*.012,-.03-.026*cos(a)+.012*cos(a*4),z*.156,.0075)
  }
  if(boss)for(let i=-1;i<=1;i++){
    f.tube(brass,[[.09*side,.046,i*.077],[.138*side,.124,i*.096+.025],[.18*side,.193+.066*(1-abs(i)),i*.108+.05]],[.032,.023,.001])
  }
  f.finish()
  f=forge(lower,q)
  f.loft(hide,[[-.29,.047,.046],[-.126,.053,.055],[.04,.062,.064]],12)
  f.loft(iron,[[-.263,.055,.056],[-.249,.055,.056],[-.155,.069,.067],[-.079,.077,.072],[-.036,.067,.066]],14,(p,a)=>{p.x+=.013*side*cos(6*a)*sin(a)**4})
  f.loft(iron,[[-.065,.073,.075],[-.044,.092,.084],[.011,.089,.092],[.047,.063,.069]],14,(p,a,j)=>{if(j>0&&j<3)p.z+=.034*pow(max(0,-cos(a)),6)})
  f.stud(brass,side*.091,-.016,.005,.014,.025,.023)
  f.loft(brass,[[-.246,.061,.061],[-.233,.062,.062]],14)
  for(let i=0;i<3;i++){
    const y=-.312+i*.024
    f.loft(iron,[[y,.055,.056,0,0,.5],[y+.015,.061,.062],[y+.035,.058,.056]],12)
  }
  f.finish()
  f=forge(hand,q)
  f.loft(hide,[[-.056,.043,.039],[-.041,.051,.041],[.048,.052,.044],[.069,.037,.036]],11)
  for(let i=0;i<4;i++){
    const y=-.037+i*.025
    f.loft(iron,[[y-.012,.048,.045,0,0,.48],[y-.006,.054,.05,0,0,.88],[y+.01,.055,.051],[y+.013,.044,.043]],10,(p,a)=>{p.y+=.007*cos(a)})
  }
  f.tube(iron,[[side*.046,.044,-.018],[side*.027,.059,.022],[-side*.015,.039,.043],[-side*.029,.017,.041]],[.021,.022,.02,.014])
  f.finish()
}

function makeSword(grip,m,kind,q) {
  const boss=kind==='boss'
  const {iron,brass,hide,eye}=m
  const {loft,tube,stud,finish}=forge(grip,q)
  const length=boss?1.39:kind==='enemy'?1.06:1.168
  const w=boss?.085:.047
  loft(hide,[[-.209,.018,.018],[-.16,.019,.019],[.077,.018,.018],[.114,.024,.024]],10)
  for(let i=0;i<9;i++){
    const y=-.188+.024*i
    loft(brass,[[y,.019,.019],[y+.004,.019,.019]],8,(p,a)=>p.y+=.007*sin(a),-PI,PI,false)
  }
  loft(brass,[[-.29,.002,.003],[-.266,.019,.016],[-.236,.038,.03],[-.207,.034,.027],[-.181,.019,.019]],10)
  for(const s of [-1,1]){
    stud(iron,0,-.232,.026*s,.019,.008,.021)
    tube(brass,[[0,.121,0],[.056*s,.108,0],[.106*s,.122,0],[.159*s,.16,0],[.195*s,.164,0],[.225*s,.145,0]],[.036,.022,.014,.017,.02,.001],8)
    tube(iron,[[0,.149,0],[.039*s,.158,0],[.071*s,.153,0],[.118*s,.162,0],[.18*s,.204,0]],[.022,.019,.012,.01,.001])
    tube(brass,[[.019*s,.132,.003],[.059*s,.188,0],[.055*s,.255,0],[.024*s,.311,0]],[.029,.015,.009,.001])
    stud(brass,0,.132,.031*s,.042,.021,.051)
    stud(iron,0,.132,.049*s,.021,.01,.036)
  }
  // Faceted central spine and honed edges.
  loft(iron,[[.14,w,.013],[.227,w*1.07,.014],[.27,w*.91,.013],[.32,w*.97,.013],[length-.19,w*.68,.009],[length-.096,w*.45,.007],[length,.0001,.0001]],12/q,(p,a)=>{
    if(abs(cos(a))<.96)p.z*=.47
    if(abs(sin(a))>.8)p.x*=1.13
  })
  for(const s of [-1,1]){
    tube(brass,[[0,.157,s*.012],[0,.21,s*.013],[0,.282,s*.013],[0,.372,s*.012],[0,.469,s*.012]],[.009,.012,.004,.004,.0001])
    if(kind!=='statue'){
      for(let i=0;i<7;i++){
        const y=.32+.042*i
        tube(boss?eye:brass,[[-.009,y,s*.012],[.009,y+.009,s*.012],[-.003,y+.024,s*.012]],[.001,.002,.001],4)
      }
    }
  }
  finish()
  return joint(grip,'Point',0,length,0)
}

function makeMantle(body,mat,kind) {
  const statue=kind==='statue', boss=kind==='boss', enemy=kind==='enemy'
  const cols=statue?34:enemy?24:48, rows=statue?20:enemy?16:32
  const geo=new THREE.PlaneGeometry(1,1,cols,rows)
  const pos=geo.attributes.position, tones=[]
  const ends=[], flute=[]
  for(let i=0;i<=cols;i++){
    const u=i/cols, x=u*2-1
    ends.push(1-.12*x*x+.039*cos(19*u)+.022*sin(57*u)-.114*pow(abs(sin(i*7.7)),16)-.078*pow(abs(cos(i*2.7)),41))
    flute.push(.032*cos(28*u)+.014*cos(67*u+1.6)+.009*sin(13*u+.75))
  }
  for(let j=0;j<=rows;j++){
    const v=j/rows
    for(let i=0;i<=cols;i++){
      const s=(.76+flute[i]*5.1)*(.51+.49*smooth(.018,.19,v))*(1-.46*smooth(.65,1,v))
      tones.push(s,s,s)
    }
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(tones,3))
  const mesh=new THREE.Mesh(geo,mat)
  mesh.castShadow=mesh.receiveShadow=true
  mesh.name='Mantle'
  body.add(mesh)
  function drape(t,speed,crouch,turn,fall){
    const len=enemy?1.025:boss?1.456:1.387
    const lift=speed*.25+.36*crouch+.48*fall
    const breeze=statue?0:1
    for(let j=0;j<=rows;j++) {
      const v=j/rows, tip=v**2
      const curl=sin(v*9.3-3.5*t)
      const spread=.155+.139*smooth(0,.15,v)+(.142+.08*speed+.08*boss)*v
      for(let i=0;i<=cols;i++){
        const x=i/cols*2-1, edge=x*x
        const wave=sin(v*11-3.4*t+x*2.7)*breeze
        const drag=sin(v*5.7-1.6*t+.7)*breeze
        const echo=sin(v*7-4.1*t+x*4)*breeze
        const w=spread*(1+(wave*.076+.07*curl*breeze)*v)
        const y=.602-.052*edge*(1-v)-v*len+smooth(.52,1,v)*len*(1-ends[i])
        const back=.099+.096*smooth(.018,.111,v)+(.114+speed*.22)*v
        pos.setXYZ(j*(cols+1)+i,
          x*w+tip*(.081*drag-.084*breeze-.144*turn)+.021*v*wave,
          y+tip*(lift+.046*echo)-.018*wave*v,
          back-.092*edge*(1-v)+flute[i]*(.045+1.16*smooth(.024,.18,v))+
          tip*(.092*curl*breeze+.11*wave+.34*speed+.32*crouch)-.408*fall*v)
      }
    }
    pos.needsUpdate=true
    geo.computeVertexNormals()
  }
  drape(0,0,0,0,0)
  geo.boundingSphere=new THREE.Sphere(V(0,-.07,.231),1.48)
  return drape
}

// Two-bone analytical IK. Holding the target in chest space keeps the
// sword hilt joined to both gauntlets during a winding two-handed strike.
const down=V(0,-1,0)
function poseArm(arm,target,axis,overhead=0) {
  const {upper,lower,hand,side}=arm
  const to=target.clone().sub(upper.position)
  const dist=max(.065,min(.662,to.length()))
  to.normalize()
  const pole=V(side*(.76+overhead*.9),-.4-overhead*.39,.95-overhead*.7)
  pole.addScaledVector(to,-pole.dot(to)).normalize()
  const along=(dist*dist+.321*.321-.345*.345)/(2*dist)
  const elbow=to.clone().multiplyScalar(along).addScaledVector(pole,sqrt(max(0,.321*.321-along*along)))
  const fore=to.multiplyScalar(dist).sub(elbow)
  upper.quaternion.setFromUnitVectors(down,elbow.normalize())
  const lowerRot=new THREE.Quaternion().setFromUnitVectors(down,fore.normalize())
  lower.quaternion.copy(upper.quaternion).invert().multiply(lowerRot)
  const aim=axis.clone().normalize()
  const face=V(.07,.01,1)
  const across=V().crossVectors(aim,face).normalize()
  face.crossVectors(across,aim)
  const rot=new THREE.Matrix4().makeBasis(across,aim,face)
  hand.quaternion.setFromRotationMatrix(rot).premultiply(lowerRot.invert())
}

// Weathering is evaluated in figure space to keep mineral streaks aligned
// across skirt, joint and blade seams when the effigy is baked into the ruins.
function erodeStone(root) {
  root.updateMatrixWorld(true)
  const p=V(), n=V()
  root.traverse(mesh=>{
    if(!mesh.isMesh) return
    const {position,normal,color}=mesh.geometry.attributes
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
      n.fromBufferAttribute(normal,i).transformDirection(mesh.matrixWorld)
      const grain=sin(72*p.x+35*p.y)*sin(89*p.z+55*p.y)
      const drip=sin(39*p.x+16*p.z+.54*sin(6*p.y))+sin(96*p.x+59*p.z)
      const lichen=clamp(.24+.27*drip+.28*grain+.31*n.y)
      const stain=(.779+.205*n.y+.118*grain+.056*drip)*(.51+.49*smooth(.0,.32,p.y))
      const tint=color.getX(i)*stain
      color.setXYZ(i,tint*(.94+.07*lichen),tint*(.92+.19*lichen),tint*(.91-.28*lichen))
      const pit=.0036*grain-.0047*max(0,drip-1.11)
      position.setXYZ(i,position.getX(i)+normal.getX(i)*pit,position.getY(i)+normal.getY(i)*pit,position.getZ(i)+normal.getZ(i)*pit)
    }
    mesh.geometry.computeVertexNormals()
  })
}

export function createKnight(kind, mats) {
  const boss=kind==='boss', statue=kind==='statue', enemy=kind==='enemy'
  const m=finishes(mats,kind), q=enemy?.67:statue?.79:boss?1:1.28
  const root=new THREE.Group()
  root.name=kind
  const hips=joint(root,'Hips',0,.949,0)
  const body=joint(hips,'Breast')
  const head=joint(body,'Sallet',0,.625,-.015)
  makeChest(body,m,kind,q)
  makeHelm(head,m,kind,q)
  const drape=makeMantle(body,m.cloth,kind)
  const limbs=[-1,1].map(side=>{
    const thigh=joint(hips,'Thigh',.102*side)
    const shin=joint(thigh,'Knee',0,-.425)
    const foot=joint(shin,'Ankle',0,-.437)
    const upper=joint(body,'Shoulder',side*.235,.508)
    const lower=joint(upper,'Elbow',0,-.321)
    const hand=joint(lower,'Gauntlet',0,-.345)
    makeLeg(thigh,shin,foot,m,side,q)
    makeArm(upper,lower,hand,m,kind,side,q)
    return {side,thigh,shin,foot,upper,lower,hand}
  })
  const grip=limbs[1].hand
  const tip=makeSword(grip,m,kind,q)
  const left=limbs[0].hand
  let phase=0,run=0,guard=0,twist=0

  function update(t=0,dt=0,state={}) {
    const {speed=0,attack=-1,heavy=false,combo=0,roll=-1,hurt=0,dead=0,block=false,heal=-1,walkDir=1}=state
    const active=attack>=0, reverse=combo%2===1, sign=reverse?-1:1
    const fall=smooth(.03,.81,dead)
    const tuck=roll<0?0:smooth(0,.24,roll)*(1-smooth(.71,1,roll))
    const rollAngle=roll<0?0:-TAU*smooth(.065,.918,roll)
    const flinch=clamp(hurt)*(1-fall)
    const potion=heal<0?0:smooth(0,.36,heal)*(1-smooth(.64,1,heal))
    const ready=active?smooth(0,heavy?.36:.249,attack):0
    const strike=active?smooth(heavy?.394:.27,heavy?.728:.678,attack):0
    const swing=ready*(1-smooth(heavy?.778:.697,1,attack))
    run=mix(run,clamp(speed),1-Math.exp(-dt*13))
    guard=mix(guard,block?1:0,1-Math.exp(-dt*17))
    const pace=run*(1-tuck)*(1-fall)*(1-.31*swing)
    phase+=dt*(6.1+run*5.9)*walkDir
    const stride=sin(phase)*pace, sway=cos(phase)*pace
    const breath=statue?0:sin(t*2.21)
    const yaw=heavy?mix(-.44,.45,strike):sign*mix(-.73,.79,strike)
    twist=mix(twist,yaw*swing,1-Math.exp(-31*dt))
    const lean=-.055+.009*breath-.179*pace-.12*guard-.138*potion+.25*flinch-.176*strike*swing-.54*tuck
    const bob=(.031*cos(phase*2)-.037)*pace+.003*breath
    const crouch=.041*guard+.062*swing+.101*flinch+.032*potion+.429*tuck
    const rollRise=.442*tuck*sin(.5*rollAngle)**2+.135*sin(PI*tuck)
    const hipHeight=.941+bob-crouch+rollRise
    hips.position.y=mix(.145,hipHeight,cos(fall*PI*.5))
    hips.rotation.set(rollAngle+fall*1.59,0,fall*.05)
    body.rotation.set(lean*(1-fall),.11*stride+twist-.16*guard,.025*sway-.06*swing*sign,'YXZ')
    head.rotation.set(.02+.006*breath+.171*pace-.23*flinch+.181*potion-.61*tuck,
      -.074*stride-.63*twist+.098*guard+.044*sin(t*.71),-.02*sway)
    for(const {side,thigh,shin,foot} of limbs) {
      // Stance foot stays flat while the passing foot folds under the thigh.
      const passing=max(0,side*cos(phase))*pace
      const spread=.066+side*stride*.021+.047*guard+.063*swing
      const reach=side*(.087*(1-pace)+.064*swing-.412*stride)
      const drop=(hipHeight-.085-passing*(.169+.059*pace))/cos(spread)
      const distance2=reach*reach+drop*drop
      const knee=Math.acos(THREE.MathUtils.clamp((distance2-.425**2-.437**2)/(.85*.437),-.9,.998))
      const pitch=Math.atan2(-reach,drop)+Math.atan2(.437*sin(knee),.425+.437*cos(knee))
      thigh.rotation.set(mix(mix(pitch,1.79+.149*side,tuck),side*.054+.105,fall),-.102*side,side*spread,'ZXY')
      shin.rotation.x=-mix(mix(knee,2.39,tuck),.178,fall)
      foot.rotation.set((knee-pitch-.56*passing)*(1-tuck)-.56*tuck-.48*fall,-.072*side,-side*spread)
    }
    const rightTarget=V(.395+.042*pace,-.061+.144*pace+.009*breath,-.255+.24*stride-.11*pace)
    const leftTarget=V(-.365,-.081+.104*pace,-.179-.37*stride-.053*pace)
    const blade=V(.829-.09*pace,-.488+.21*pace+.021*breath,-.382-.12*stride)
    const fist=V(.07,.93,-.33)
    rightTarget.lerp(V(.284,.26,-.379),guard)
    leftTarget.lerp(V(-.175,.372,-.418),guard)
    blade.lerp(V(-.688,.71,-.15),guard)
    leftTarget.lerp(V(-.071,.687,-.26),potion)
    fist.lerp(V(.24,1,.04),potion)
    if(swing>0) {
      if(heavy){
        const a=mix(.84,-.197,strike)*PI
        const high=V(.187,.62+.39*cos(a-PI/2),-.147-.407*cos(a))
        high.y-=strike*.375
        const direction=V(.205-.5*strike,sin(a),-cos(a))
        rightTarget.lerp(high,swing)
        blade.lerp(direction,swing)
        leftTarget.lerp(high.clone().addScaledVector(direction,-.131),swing)
        fist.lerp(direction,swing)
      } else {
        const angle=sign*mix(1.16,-1.24,strike)
        const cut=combo%3===2
        rightTarget.lerp(V(.193+.427*sin(angle),.532-.334*strike,-.127-.49*cos(angle)),swing)
        blade.lerp(V(sin(angle),cut?.91*strike-.47:.39-.64*strike,-cos(angle)),swing)
        leftTarget.lerp(V(-.476,.217-.102* strike,-.217+.33*strike),swing)
      }
    }
    rightTarget.lerp(V(.32,.27,-.223),tuck)
    leftTarget.lerp(V(-.301,.32,-.24),tuck)
    blade.lerp(V(.969,.043,.208),tuck)
    rightTarget.lerp(V(.591,.089,-.025),fall)
    leftTarget.lerp(V(-.513,.051,-.052),fall)
    blade.lerp(V(.817,-.511,0),fall)
    if(statue) {
      hips.position.y=.95
      body.rotation.set(-.03,0,0)
      head.rotation.set(-.21,0,0)
      rightTarget.set(.006,.22,-.354)
      leftTarget.set(-.006,.348,-.354)
      blade.set(0,-1,0)
      fist.set(0,-1,0)
    }
    poseArm(limbs[1],rightTarget,blade,heavy?swing:0)
    poseArm(limbs[0],leftTarget,fist,heavy?swing:0)
    drape(t,pace,tuck,twist,fall)
  }
  update()
  if(statue)erodeStone(root)
  return {root,update,tip,grip,left}
}
