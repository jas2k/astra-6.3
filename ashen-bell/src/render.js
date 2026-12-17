import * as T from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

const V = T.Vector3
const sunDir = new V(-.64,.72,-1).normalize()
const pi = Math.PI
export const clamp = T.MathUtils.clamp
export function randomSeed(seed){
  return () => (seed = Math.imul(1664525,seed)+1013904223>>>0) / 4294967296
}

export async function materials(progress) {
  const loader = new T.TextureLoader(), textures = {}
  let count = 0
  const files = ['castle_brick_01','monastery_stone_floor','lichen_rock','old_sandstone_02','mossy_rock','bark_willow','roof_slates_02','stone_brick_wall_001','metal_plate','brown_leather','quatrefoil_jacquard_fabric']
  const load = async (id,url,rgb=true) => {
    const tex = await loader.loadAsync(url)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 4
    if(rgb) tex.colorSpace = T.SRGBColorSpace
    textures[id] = tex
    progress(++count / (1 + files.length*2))
  }
  await Promise.all([load('sky','/art/sky.png'),...files.flatMap((f,i)=>[
    load(i,'/maps/'+f+'_diff.jpg'), load(i+'n','/maps/'+f+'_nor_gl.jpg',false)
  ])])
  const pbr = (file,color,roughness=.85,metalness=0,n=.72) => new T.MeshStandardMaterial({
    map:textures[file], normalMap:textures[file+'n'], normalScale:new T.Vector2(n,n),color,roughness,metalness
  })
  const steel = pbr(8,0xa7b0b8,.33,.79,.22)
  steel.roughnessMap = steel.map
  steel.map = null
  steel.envMapIntensity = 2
  const gold = steel.clone()
  gold.color.set(0xd19851)
  gold.metalness=.73
  const mats = {
    stone:pbr(0,0xacc0da,.83), darkStone:pbr(7,0xb7c9e6),
    trim:pbr(3,0xa9c4fa,.71,0,.49), brick:pbr(7,0xe2e1ee), roof:pbr(6,0x75889b,.56,.14),
    rock:pbr(2,0xe0edf8), moss:pbr(4,0xcacfc6), bark:pbr(5,0xfceee7), floor:pbr(1,0x8795a7,.5),
    steel,gold,leather:pbr(9,0x978e87,.68,0,.47),cloth:pbr(10,0xafa398,.94,0,.4)
  }
  return {mats, sky:textures.sky}
}

// Periodic fractal noise: the red/green channels are gradients of a wind-stretched water surface.
function fields(){
  const s=256, data = new Uint8Array(s*s*4), rand=randomSeed(51)
  const noise = Float32Array.from({length:s*s},rand)
  function sample(x,y,n){
    let u=x*n, v=y*n
    let a=Math.floor(u), b=Math.floor(v)
    u-=a; v-=b; u*=u*(3-2*u); v*=v*(3-2*v)
    const at = (i,j)=>noise[(i&(n-1))+(j&(n-1))*s]
    return (at(a,b)*(1-u)+at(a+1,b)*u)*(1-v)+(at(a,b+1)*(1-u)+at(a+1,b+1)*u)*v
  }
  function wave(u,v){
    return sample(u,v*4,4)+.48*sample(u,v*2,16)+.165*sample(u,v,64)+.054*sample(u,v,128)
  }
  for(let y=0;y<s;y++) for(let x=0;x<s;x++){
    let idx=(y*s+x)*4, u=x/s,v=y/s
    data[idx]=clamp(128+1180*(wave(u+.004,v)-wave(u-.004,v)),0,255)
    data[idx+1]=clamp(128+720*(wave(u,v+.004)-wave(u,v-.004)),0,255)
    data[idx+2]=255*(.48*sample(u,v,4)+.26*sample(u,v,8)+.15*sample(u,v,16)+.08*sample(u,v,32)+.03*sample(u,v,64))
    data[idx+3]=255*rand()
  }
  const map=new T.DataTexture(data,s,s)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipMapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

export function lights(scene,renderer,sky){
  scene.fog=new T.FogExp2(0x8c9dad,.009)
  const sun=new T.DirectionalLight(0xffdfae,3.8)
  sun.target.position.set(0,1,-1)
  sun.position.copy(sunDir).multiplyScalar(68).add(sun.target.position)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-31,right:31,top:32,bottom:-30,near:1,far:123})
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.027
  sun.shadow.bias=-.00015
  sun.shadow.radius=2
  scene.add(sun,sun.target,new T.HemisphereLight(0xc0d6ed,0x837363,1.3))
  const edge=new T.DirectionalLight(0xcde3ff,.67)
  edge.position.set(5,4,0)
  scene.add(edge)
  const door=new T.PointLight(0xff942f,47,14)
  door.position.set(0,4.2,-32.4)
  scene.add(door)
  sky.wrapT=T.ClampToEdgeWrapping
  sky.wrapS=T.MirroredRepeatWrapping
  const clouds=new T.Mesh(new T.SphereGeometry(160,50,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false, uniforms:{panorama:{value:sky}},
    vertexShader:`
      varying vec3 v;
      void main(){
        v=position;
        gl_Position=projectionMatrix * vec4(mat3(viewMatrix)*position,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader:`
      uniform sampler2D panorama;
      varying vec3 v;
      void main(){
        vec3 ray=normalize(v);
        float az=atan(ray.x,-ray.z);
        vec2 st=vec2(az*.31831+.475,asin(ray.y)*.71+.077);
        vec3 c=texture2D(panorama,st).rgb;
        float falloff=smoothstep(.15,.80,abs(az));
        c *= vec3(1.,1.02,1.07)*1.6;
        c += vec3(2.7,1.68,.74)*pow(max(0.,dot(ray,normalize(vec3(-.64,.72,-1.)))),48.);
        c=mix(vec3(.47,.52,.57),c,smoothstep(-.07,.145,ray.y));
        c=mix(c,vec3(.047,.079,.119),smoothstep(.88,1.,ray.y));
        c=mix(vec3(.036,.04,.05),c,smoothstep(-.34,-.03,ray.y));
        gl_FragColor=vec4(c,1.);
      }`
  }))
  clouds.frustumCulled=false
  const env = new T.Scene()
  env.add(clouds)
  const gen = new T.PMREMGenerator(renderer)
  scene.environment=gen.fromScene(env,0,.1,250,{size:128}).texture
  scene.environmentIntensity=.58
  gen.dispose()
  scene.add(clouds)
  return {sun,noise:fields()}
}

export function flood(scene,noise,mats){
  const water=new Water(new T.PlaneGeometry(90,95),{
    textureWidth:1024,textureHeight:640,waterNormals:noise,sunDirection:sunDir,
    sunColor:0xffe6be,waterColor:0x274448, fog:false
  })
  water.rotation.x=-pi/2
  water.position.z=-1
  const m=water.material
  const rings=Array.from({length:10},()=>new T.Vector4(0,0,-10,0))
  Object.assign(m.uniforms,{rings:{value:rings},floorTex:{value:mats.floor.map}})
  m.fragmentShader=m.fragmentShader.replace('void main() {',`
    uniform vec4 rings[10];
    uniform sampler2D floorTex;
    void main() {`).replace(/vec4 noise = getNoise[^]*?#include <tonemapping_fragment>/,`
    vec2 p=worldPosition.xz;
    vec2 wind=vec2(-.031,.016)*time;
    vec2 n=(texture2D(normalSampler,p*.19+wind).rg +
            texture2D(normalSampler,p*.41-wind*.76).rg*.45+
            texture2D(normalSampler,p.yx*.97+wind*1.53).gr*.22)-.835;
    n *= vec2(.021,.028);
    float foam=0.;
    for(int i=0;i<10;i++){
      vec2 d=p-rings[i].xy;
      float age=time-rings[i].z;
      float r=length(d);
      float wave=r-age*1.43;
      float f=clamp(1.-age*.67,0.,1.)*max(0.,1.-abs(wave+.075)*3.)*rings[i].w;
      n+=.105*d/(.06+r)*cos(32.*wave)*f;
      foam+=pow(f,3.)*.14;
    }
    vec3 surface=normalize(vec3(n.x,1.,n.y));
    vec3 v=eye-worldPosition.xyz;
    vec3 e=normalize(v);
    vec2 offset=n*vec2(.55,1.2)/(1.+.085*length(v));
    vec2 st=mirrorCoord.xy/mirrorCoord.w+offset;
    vec3 reflection=texture2D(mirrorSampler,clamp(st,.002,.998)).rgb;
    float facing=clamp(dot(e,surface),0.,1.);
    float fresnel=.165+.76*pow(1.-facing,3.35);
    vec3 bed=texture2D(floorTex,p*.27+n*.25).rgb;
    vec3 shade=vec3(.009,.025,.031)+bed*vec3(.21,.42,.55)*(.42+.51*getShadowMask());
    float spec=pow(max(0.,dot(normalize(e+sunDirection),surface)),550.)*2.;
    vec3 color=mix(shade,reflection*vec3(.78,.89,.95),fresnel)+spec*sunColor+foam;
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>`)
  scene.add(water)
  let next=0,frame=0,last=new V(90,90,90),dir=new T.Quaternion(),rate=1
  const renderMirror=water.onBeforeRender
  water.onBeforeRender=function(r,s,cam){
    const changed = last.distanceToSquared(cam.position)>.0001 || dir.angleTo(cam.quaternion)>.001
    if(frame++ % (changed?rate:4) && !changed) return
    if(rate>1 && frame%rate===0 && changed && last.x<80)return
    last.copy(cam.position);dir.copy(cam.quaternion)
    renderMirror.call(this,r,s,cam)
  }
  return {
    ripple(x,z,t,strength=1){rings[next++%rings.length].set(x,z,t,strength)},
    update(t,quality){m.uniforms.time.value=t; rate=quality===0?2:1}
  }
}

const vertexShader=`
varying vec2 vUv;
void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`

// Integrate drifting banks of low fog along camera rays up to the nearest visible surface.
// The reduced-resolution atmospheric pass also gathers light scattered from the sky.
const haze=`
varying vec2 vUv;
uniform sampler2D depthTex, colorTex, noiseTex;
uniform mat4 worldFromClip;
uniform vec3 eye;
uniform vec2 solar;
uniform float time;
uniform vec2 pixel;
void main(){
  float depth=texture2D(depthTex,vUv).x;
  vec4 v=worldFromClip*vec4(vUv*2.-1.,depth*2.-1.,1.);
  vec3 ray=v.xyz/v.w-eye;
  float travel=min(63.,length(ray));
  vec3 dir=normalize(ray);
  float jit=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float mist=0.;
  for(int i=0;i<12;i++){
    float s=(float(i)+jit)/12.;
    vec3 q=eye+dir*(travel*s);
    vec2 uv=q.xz*.023+q.y*vec2(.015,.007)+vec2(-.0043,.0009)*time;
    float dens=texture2D(noiseTex,uv).b*.7+texture2D(noiseTex,uv*2.7+time*.004).b*.3;
    mist+=smoothstep(.32,.68,dens)*exp(-max(0.,q.y)*.64)*smoothstep(1.,10.,travel*s);
  }
  mist=1.-exp(-mist*travel*.0058);
  vec2 stepUv=(solar-vUv)*.036;
  float shafts=0.;
  for(int i=0;i<24;i++){
    vec2 at=vUv+stepUv*(float(i)+jit);
    shafts+=step(.99998,texture2D(depthTex,at).x)*(1.-float(i)*.035);
  }
  shafts*=max(0.,1.-length(solar-vUv)*1.1)*.018*smoothstep(1.,18.,travel);
  vec3 glow=vec3(0.);
  for(int i=0;i<12;i++){
    float a=2.4*float(i)+jit*.7;
    vec3 c=texture2D(colorTex,vUv+pixel*vec2(cos(a),sin(a))*(1.+1.45*float(i))).rgb;
    glow+=max(vec3(0.),min(c,vec3(6.))-.58);
  }
  gl_FragColor=vec4(glow*.022+vec3(1.,.75,.41)*shafts,mist);
}`
const finish=`
uniform sampler2D colorTex, depthTex, hazeTex;
uniform vec2 pixel;
uniform float injury;
varying vec2 vUv;
float depth(vec2 p){return .08/(1.0004-texture2D(depthTex,p).r);}
void main(){
  vec2 v=vUv-.5;
  float dist=depth(vUv);
  vec3 c=texture2D(colorTex,vUv).rgb;
  float ao=0.;
  float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  // Paired samples cancel first-order slopes on the terrain.
  for(int i=0;i<5;i++){
    float a=(float(i)+seed)*2.39996;
    vec2 off=pixel*vec2(cos(a),sin(a))*(2.+float(i)*2.4);
    vec2 d=vec2(dist-depth(vUv+off),dist-depth(vUv-off));
    ao+=clamp(dot(clamp(d/(.011*dist),vec2(-1.),vec2(1.))*(1.-smoothstep(.3,1.8,abs(d))),vec2(1.))-.24,0.,1.);
  }
  c*=1.-ao*.085;
  vec4 atm=texture2D(hazeTex,vUv)*.44;
  atm+=texture2D(hazeTex,vUv+pixel*vec2(3.,1.))*.14;
  atm+=texture2D(hazeTex,vUv-pixel*vec2(3.,1.))*.14;
  atm+=texture2D(hazeTex,vUv+pixel*vec2(-1.,3.))*.14;
  atm+=texture2D(hazeTex,vUv-pixel*vec2(-1.,3.))*.14;
  c=mix(c,vec3(.36,.44,.49),atm.a*.66)+atm.rgb;
  float fall=dot(v,v);
  c*=1.-smoothstep(.065,.61,fall)*.53;
  c+=vec3(.47,.012,.005)*injury*smoothstep(.065,.49,fall);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 res=gl_FragColor.rgb;
  float l=dot(res,vec3(.27,.63,.1));
  res=mix(vec3(l),res,.91);
  res=(res-.4)*1.06+.4+vec3(.0,.011,.019)*(1.-l);
  gl_FragColor.rgb=res+(seed-.5)*.026;
}`

export function pipeline(renderer,camera,scene,noise){
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.98
  const depthTex=new T.DepthTexture(1,1,T.UnsignedIntType)
  const beauty=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:depthTex})
  const fog=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false})
  const uniforms={}
  for(const [k,value] of Object.entries({depthTex,colorTex:beauty.texture,noiseTex:noise,hazeTex:fog.texture,
    eye:camera.position, time:0, injury:0, solar:new T.Vector2(),worldFromClip:new T.Matrix4(),pixel:new T.Vector2()}))uniforms[k]={value}
  const pass = fragmentShader=>new FullScreenQuad(new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false}))
  const integrate=pass(haze), final=pass(finish)
  const sunPos=new V()
  function resize(quality=1){
    const w=innerWidth,h=innerHeight
    const ratio=Math.min(devicePixelRatio,Math.sqrt([760000,1740000,3300000][quality]/(w*h)),[.9,1.35,2][quality])
    const W=Math.round(w*ratio),H=Math.round(h*ratio)
    renderer.setSize(W,H,false)
    beauty.samples=quality===0?0:4
    beauty.setSize(W,H)
    fog.setSize(Math.ceil(W/3),Math.ceil(H/3))
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    uniforms.pixel.value.set(1/W,1/H)
  }
  return {resize, draw(t,hit){
    renderer.setRenderTarget(beauty)
    renderer.render(scene,camera)
    uniforms.worldFromClip.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse)
    const pos=sunPos.copy(sunDir).multiplyScalar(96).add(camera.position).project(camera)
    uniforms.solar.value.set(pos.z>1?10:pos.x*.5+.5,pos.y*.5+.5)
    uniforms.time.value=t
    uniforms.injury.value=hit
    renderer.setRenderTarget(fog)
    integrate.render(renderer)
    renderer.setRenderTarget(null)
    final.render(renderer)
  }}
}
