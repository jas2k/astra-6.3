import * as THREE from 'three'

// A pointed opening is the intersection of two offset circular arcs. Reuse
// that construction at every scale, from the stone cloister to the tracery.
const PI = Math.PI
const offset = 0.63
const arc = Math.acos(offset / (1 + offset))
const circle = (a, r) => [Math.cos(a) * r, Math.sin(a) * r]

// Kiln-coloured diamond panes and narrow lead cames. Mipmaps preserve the
// average light of each lancet at a distance and avoid subpixel flicker.
function leadedGlass() {
  const size=256, pixels=new Uint8Array(size*size*4)
  for (let j=0;j<size;j++) for (let i=0;i<size;i++) {
    const u=i*7/size, v=j*5/size
    const a=20+u+v,b=20+u-v
    const fx=Math.abs(a%1-.5), fy=Math.abs(b%1-.5)
    const rim=Math.max(fx,fy)
    const paneX=(Math.floor(a)+Math.floor(b))%14
    const paneY=(Math.floor(a)-Math.floor(b)+10)%10
    const salt=((paneX*19+paneY*37)**2 % 71)/71
    const bright=rim>.463 ? .056 : rim>.411 ? .41 : .27+.73*salt
    const n=(j*size+i)*4
    pixels[n]=bright*255
    pixels[n+1]=bright*(126+salt*116)
    pixels[n+2]=bright*(99+salt*132)
    pixels[n+3]=255
  }
  const t=new THREE.DataTexture(pixels,size,size)
  t.wrapS=t.wrapT=THREE.RepeatWrapping
  t.minFilter=THREE.LinearMipmapLinearFilter
  t.magFilter=THREE.LinearFilter
  t.generateMipmaps=true
  t.needsUpdate=true
  return t
}

function gateMaterial() {
  const material = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy - vec2(0.,2.25);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      uniform float t;
      varying vec2 p;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      float layers(vec2 p){
        return noise(p)*.54 + noise(p*2.03)*.26 + noise(p*4.11)*.13 + noise(p*8.15)*.07;
      }
      void main(){
        vec2 q = p*vec2(1.9,.45) - vec2(0.,t*.38);
        float drift = layers(q*.61+vec2(.07*t,0.))-.5;
        float veil = layers(q+vec2(drift*2.6,.02*t));
        float strands = layers(q*vec2(4.,1.)+drift*4.);
        float edge = 4.3-length(vec2(abs(p.x)+1.66,max(p.y-4.9,0.)));
        float haze = pow(max(.0,veil+strands*.55-.28),2.6);
        float light = haze*(1.9+3.1*exp(-p.y*.84)) + 1.15*exp(-max(edge,0.)*4.);
        vec3 col = vec3(.09,.043,.018)+vec3(2.6,1.14,.28)*light;
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  })
  material.onBeforeRender = () => { material.uniforms.t.value = performance.now() * .001 }
  return material
}

export function buildCathedral(scene, mats, obstacles) {
  let seed = 0x141be
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const stone = 'stone', dark = 'darkStone', trim = 'trim', brick = 'brick'
  const gold = 'gold', roof = 'roof', glass = 'glass', fire = 'fire'
  const materials = { gate: gateMaterial() }
  for (const id of [stone, dark, trim, brick, gold, roof]) {
    const m = materials[id] = mats[id].clone()
    m.vertexColors = true
  }
  materials.glass = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.82,1.24,.36), vertexColors: true, map: leadedGlass()
  })
  materials.fire = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.1,2.1,.45), vertexColors: true })
  const group = new THREE.Group()
  group.name = 'Собор Безмолвия'
  scene.add(group)

  // Each facade uses a local XY drawing plane. Flush by sector for culling.
  let tx = 0, tz = 0, co = 1, si = 0
  function frame(x = 0, z = 0, angle = 0) {
    tx = x; tz = z; co = Math.cos(angle); si = Math.sin(angle)
  }
  let batches = {}
  function flush(part) {
    for (const [id, b] of Object.entries(batches)) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3))
      geometry.setAttribute('normal', new THREE.Int16BufferAttribute(b.n, 3, true))
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      geometry.setAttribute('color', new THREE.Uint8BufferAttribute(b.rgb, 3, true))
      geometry.setIndex(b.i)
      geometry.computeBoundingSphere()
      const mesh = new THREE.Mesh(geometry, materials[id])
      mesh.name = part + ' · ' + id
      mesh.receiveShadow = mesh.castShadow = id !== glass && id !== fire && id !== 'gate'
      group.add(mesh)
    }
    batches = {}
  }

  // Flat stone faces, with UVs projected in metres and occlusion at the foot.
  function face(id, shade, a, b, c, d) {
    const u = b[0]-a[0], v = b[1]-a[1], w = b[2]-a[2]
    const f = c[0]-a[0], g = c[1]-a[1], h = c[2]-a[2]
    const nx = v*h-w*g, ny = w*f-u*h, nz = u*g-v*f
    const l = Math.sqrt(nx*nx + ny*ny + nz*nz)
    if (l < 1e-8) return
    const batch = batches[id] ||= {p: [], n: [], uv: [], rgb: [], i: []}
    const start = batch.p.length / 3
    const ax = Math.round((nx*co+nz*si) * 32767 / l)
    const ay = Math.round(ny * 32767 / l)
    const az = Math.round((nz*co-nx*si) * 32767 / l)
    const uh = Math.abs(nx) > Math.abs(nz) ? 2 : 0
    const vh = Math.abs(ny) > l*.75 ? 2-uh : 1
    const luminous = id === glass || id === fire
    const rgb = 255 * shade * (luminous ? 1 : .9+.1*rand()) * (ny < -l*.45 ? .53 : 1)
    for (let k=0; k < (d ? 4 : 3); k++) {
      const p = k===0 ? a : k===1 ? b : k===2 ? c : d
      batch.p.push(p[0]*co+p[2]*si+tx, p[1], p[2]*co-p[0]*si+tz)
      batch.n.push(ax,ay,az)
      batch.uv.push(p[uh]/3,p[vh]/3)
      const foot = luminous ? 1 : Math.min(1,.38 + Math.max(0,p[1])*.32)
      const br = Math.min(255,rgb*foot)
      batch.rgb.push(br*(.89+.11*foot),br,br*(.93+.07*foot))
    }
    batch.i.push(start,start+1,start+2)
    if (d) batch.i.push(start,start+2,start+3)
  }

  // Both outlines are clockwise in XZ viewed from above, starting at front left.
  function drum(id, shade, lower, upper) {
    const n = lower.length
    for (let k=0; k<n; k++) {
      const j = (k+1)%n
      face(id,shade,lower[k],lower[j],upper[j],upper[k])
    }
    for (let k=1; k<n-1; k++) {
      face(id,shade,lower[0],lower[k+1],lower[k])
      face(id,shade,upper[0],upper[k],upper[k+1])
    }
  }
  function block(x,y,z,w,h,d,id=stone,shade=1,cap=1,cut=0,lean=0) {
    const outline = (y,s,z) => {
      const a = w*s/2, b = d*s/2, c = cut*s
      return cut ? [
        [x-a+c,y,z+b],[x+a-c,y,z+b],[x+a,y,z+b-c],[x+a,y,z-b+c],
        [x+a-c,y,z-b],[x-a+c,y,z-b],[x-a,y,z-b+c],[x-a,y,z+b-c]
      ] : [[x-a,y,z+b],[x+a,y,z+b],[x+a,y,z-b],[x-a,y,z-b]]
    }
    drum(id,shade,outline(y,1,z),outline(y+h,cap,z+lean))
  }
  function shaft(x,y,z,r,h,id=trim,shade=1,cap=1,n=8,dx=0,dz=0) {
    const a=[], b=[]
    for (let k=0;k<n;k++) {
      const [u,v] = circle((.5-k)*2*PI/n,r)
      a.push([x+u,y,z+v])
      b.push([x+u*cap+dx,y+h,z+v*cap+dz])
    }
    drum(id,shade,a,b)
  }
  function plane(x,y,z,w,h,id,shade) {
    face(id,shade,[x-w/2,y,z],[x+w/2,y,z],[x+w/2,y+h,z],[x-w/2,y+h,z])
  }

  // Inner and outer edges of a raised moulding follow the same angular samples.
  function strip(inner,outer,z,d,id,shade,back=false) {
    const at = (p,depth) => [p[0],p[1],depth]
    for (let k=1; k<inner.length; k++) {
      const a=at(inner[k-1],z), b=at(inner[k],z), c=at(outer[k],z), e=at(outer[k-1],z)
      face(id,shade,a,b,c,e)
      if (!d) continue
      const A=at(a,z-d), B=at(b,z-d), C=at(c,z-d), E=at(e,z-d)
      face(id,shade*.82,a,A,B,b)
      face(id,shade,e,c,C,E)
      if (back) face(id,shade,A,E,C,B)
      if (k===1) face(id,shade,a,e,E,A)
      if (k===inner.length-1) face(id,shade,b,B,C,c)
    }
  }
  function bow(x,y,r,n=6) {
    const path = []
    for (let k=-n;k<=n;k++) {
      const a = (1-Math.abs(k)/n)*arc
      const u = r*((1+offset)*Math.cos(a)-offset)
      path.push([x+(k<0?-u:u), y+r*(1+offset)*Math.sin(a)])
    }
    return path
  }
  function arch(x,y,z,r,w,d,id=trim,shade=1,n=6,cut=0,back=false) {
    const lo=bow(x,y,r,n), hi=bow(x,y,r+w,n)
    if (cut) {
      lo.splice(...(cut>0 ? [cut] : [0,lo.length+cut]))
      hi.splice(...(cut>0 ? [cut] : [0,hi.length+cut]))
    }
    strip(lo,hi,z,d,id,shade,back)
  }
  function band(x,y,z,r,w,d,id=trim,shade=1,n=32) {
    const ring = R => Array.from({length:n+1},(_,k)=>{
      const [u,v]=circle(-2*PI*k/n,R)
      return [x+u,y+v]
    })
    strip(ring(r),ring(r+w),z,d,id,shade)
  }
  function ray(x,y,x1,y1,z,w,d,id=trim,shade=1,back=false) {
    const u=x1-x, v=y1-y, k=.5*w/Math.sqrt(u*u+v*v)
    strip([[x+v*k,y-u*k],[x1+v*k,y1-u*k]],[[x-v*k,y+u*k],[x1-v*k,y1+u*k]],z,d,id,shade,back)
  }
  function opening(x,y,z,r,h,id,shade,n=8) {
    plane(x,y,z,2*r,h,id,shade)
    const arc = bow(x,y+h,r,n)
    for (let k=1;k<arc.length;k++) {
      face(id,shade,[x,y+h,z],[...arc[k],z],[...arc[k-1],z])
    }
  }
  function lancet(x,y,z,r,h,light=.38,divisions=2) {
    opening(x,y,z,r,h,dark,.08)
    const inset = z+.045, R=r*.84
    opening(x,y+.096,inset,R,h-.096,glass,light)
    const m = r*.135
    arch(x,y+h,z+m,r,m,m+.03,trim,.84)
    arch(x,y+h,z+m*.6,r+m,m*.65,m,dark,.8)
    for (const s of [-1,1]) {
      block(x+s*(r+m*.5),y,z+m*.36,m,h,m*1.35,trim,.83)
    }
    block(x,y-.22,z,2.54*r,.23,m*3,trim,.9,.98)
    if (!divisions) return
    const g = z+.108, l = R/divisions
    for (let i=0;i<divisions;i++) {
      const c = x-R+l+2*l*i
      arch(c,y+h,g,l*.89,l*.19,.095,dark,.83,4)
      if (i) block(c-l,y,g-.05,l*.22,h,.121,trim,.73)
    }
    const tracery = r*(divisions>2?.32:.235)
    band(x,y+h+R*(divisions>2?.78:.945),g,tracery,tracery*.27,.12,trim,.74,12)
    const bars = Math.floor(h/.83)
    for (let i=1;i<=bars;i++) plane(x,y+h*i/(bars+1),g-.02,R*2,.047,dark,.28)
  }

  function edging(x,y,z,w,d,s=1) {
    block(x,y-.22*s,z,w-.3*s,.18*s,d-.3*s,dark,.72,1.016)
    block(x,y-.04*s,z,w,.16*s,d,trim,.99)
    block(x,y+.12*s,z,w-.06*s,.18*s,d-.06*s,stone,.95,.951)
  }
  function pinnacle(x,y,z,r,h,detail=true) {
    const n=detail?8:5
    shaft(x,y,z,r,h*.28,brick,.84,.83,n)
    shaft(x,y+h*.255,z,r*1.04,h*.036,trim,1,.97,n)
    shaft(x,y+h*.29,z,r*.91,h*.65,stone,.91,.032,n)
    if (!detail) return
    for (let i=0;i<4;i++) {
      const t = .34+i*.124
      shaft(x,y+h*t,z,r*(1.17-i*.18),.03*h,trim,.82,.59,n)
    }
    shaft(x,y+h*.88,z,r*.28,h*.036,trim,1,1.28,n)
    shaft(x,y+h*.915,z,r*.39,h*.085,trim,.98,.08,n)
  }
  function gable(x,y,z,w,h,detail=true) {
    for (const s of [-1,1]) {
      const joints=detail && s<0 ? [[0,.452],[.865,1]] : [[0,1]]
      for (const [a,b] of joints) {
        const path=[x+s*w*(1-a),y+h*a,x+s*w*(1-b),y+h*b]
        ray(...path,z-.13,.53,.42,stone,.79,true)
        ray(...path,z,.23,.44,trim,1,true)
      }
      if (!detail) continue
      const n = Math.round(Math.sqrt(w*w+h*h)/.65)
      for (let i=1;i<n;i++) {
        const k=i/n, a=x+s*(w*(1-k)+.24)
        if (s<0 && k>.45 && k<.87) continue
        shaft(a,y+h*k,z-.22,.16,.29,trim,.92,.4,5,.06*s)
      }
    }
    pinnacle(x,y+h-.2,z-.18,.26,1.96,false)
  }
  function nicheRow(x,y,z,w,count,riseHeight,inscribed=true) {
    const t=w/count, r=.37*t
    for (let i=0;i<count;i++) {
      const c=x-w/2+t*(i+.5)
      if (inscribed) opening(c,y,z,r,riseHeight,dark,.22,4)
      arch(c,y+riseHeight,z+.125,r,t*.13,.33,trim,.9,4,0,!inscribed)
      block(c-t*.5,y,z-.05,t*.24,riseHeight,.34,stone,.93)
    }
    block(x+w/2,y,z-.05,t*.24,riseHeight,.34,stone,.96)
  }

  function rose(x,y,z,r,petals=12) {
    const at = (a,m) => [x+r*m*Math.cos(a),y+r*m*Math.sin(a)]
    // Individual panes surround a gold oculus. Vary their transmission so
    // collapsed sections read as missing glass, even at courtyard distance.
    for (let i=0;i<petals*4;i++) {
      const a=i*PI/(2*petals), b=(i+1)*PI/(2*petals)
      for (let j=0;j<4;j++) {
        const k = .25*j
        const pane = [...at(a,k),z]
        const broken = (i>=16 && i<=21 && j>1) || (i===19 && j===1) || (i===22 && j===3)
        const l = (.023+Math.pow(rand(),3)*.65)*(broken?.036:1)
        if (j===0) face(glass,l,pane,[...at(a,k+.25),z],[...at(b,k+.25),z])
        else face(glass,l,pane,[...at(a,k+.25),z],[...at(b,k+.25),z],[...at(b,k),z])
      }
    }
    const s = r/5.56
    band(x,y,z+.09,r*.12,r*.028,.01,dark,.08,32)
    band(x,y,z+.21,r*.145,r*.028,.17,gold,.82,32)
    band(x,y,z+.24,r*.111,r*.018,.14,fire,.48,32)
    band(x,y,z+.51,r*1.011,.052,.09,gold,.95,64)
    band(x,y,z+.53,r*1.044,.059,.11,gold,.96,64)
    band(x,y,z+.18,r*.47,r*.022,.18,dark,1,48)
    band(x,y,z+.17,r*.96,r*.072,.17,dark,.85,64)
    band(x,y,z+.44,r*1.01,r*.049,.36,trim,1,64)
    band(x,y,z+.28,r*1.05,r*.069,.32,stone,.84,64)
    band(x,y,z+.41,r*1.105,r*.032,.41,trim,.94,64)
    for (let i=0;i<petals;i++) {
      const a = i*2*PI/petals, b=a+PI/petals
      const mid = at(a,.713), tip = at(b,.866)
      ray(...at(a,.023),...at(a,i%2?.089:.122),z+.22,.053,.12,gold,.98)
      ray(...at(b,.16),...at(b,.986),z+.29,.158*s,.265,trim,.79)
      ray(...at(a,.16),...at(a,.552),z+.16,.093*s,.159,trim,.84)
      band(...mid,z+.27,r*.153,.176*s,.23,trim,.89,18)
      band(...tip,z+.31,r*.099,.086*s,.26,stone,.95,10)
      for (let k=0;k<4 && i!==5;k++) {
        const [u,v]=circle(a+k*PI/2,r*.082)
        band(mid[0]+u,mid[1]+v,z+.15,r*.068,.055*s,.138,gold,.97,9)
      }
      band(...at(a,.338),z+.266,.055*r,.08*s,.23,trim,.9,10)
      ray(...at(b,.99),...at(b,1.144),z+.56,.266*s,.39,stone,.91)
      // Carved rosettes fixed to the iron retaining ring.
      const [u,v]=at(b,1.073)
      band(u,v,z+.67,.132,.068,.135,gold,.98,9)
      ray(...at(b,1.055),...at(b,1.09),z+.65,.104,.09,fire,.26)
      for (const dir of [-1,1]) {
        ray(...at(a,1.15),...at(a+dir*.083,1.054),z+.454,.099,.23,trim,.97)
      }
    }
  }

  function westFront() {
    block(0,-.7,-45.5,17.8,29.3,23,brick,.79)
    for (const s of [-1,1]) {
      block(s*6.37,-.34,-33.95,4.78,3.54,1.12,dark,.74)
      block(s*6.37,3.11,-33.73,4.64,.34,1.46,trim,.97,.94)
      lancet(s*6.35,3.62,-33.95,1.19,6.03,s===1?.069:.185)
      // The inner shafts carry the gallery. The massive outer buttresses
      // return at right angles and link the nave with the bell towers.
      for (const [a,r] of [[4.84,.182],[7.98,.25],[8.46,.29]]) {
        shaft(s*a,.14,-33.69,.36,3.17,dark,.84)
        shaft(s*a,3.2,-33.69,r,10.18,trim,.93)
        shaft(s*a,13.16,-33.69,r,.5,stone,1,1.67)
      }
      block(s*7.61,14.01,-33.71,1.14,14.19,.79,stone,.83)
      for (const a of [7.18,7.6,8.05]) shaft(s*a,14.1,-33.22,.19,13.86,trim,.95)
      for (const k of [14.55,24.14]) {
        nicheRow(s*5.83,k,-33.925,2.1,3,2.45)
      }
      pinnacle(s*7.66,28.27,-33.56,.68,s===1?7.2:5.18)
    }
    edging(0,13.87,-33.72,16.9,1.5)
    edging(0,27.88,-33.74,17.3,1.46)
    rose(0,21.03,-33.91,5.67,14)
    // The collapse of the left bell tower sheared off the north roof slope.
    const crest=[[-8.9,28.52],[-5.03,32.13],[-4.73,31.38],[-4.14,31.21],
      [-3.88,30.54],[-3.13,30.58],[-2.92,29.89],[-2.05,29.96],[-1.85,31.97],
      [-1.57,32.14],[-1.41,34.8],[-1.09,35.88],[0,36.74],[8.9,28.52]]
    for (let i=1;i<crest.length;i++) {
      const [a,b]=crest[i-1],[u,v]=crest[i]
      face(brick,.87,[a,28.51,-34],[u,28.51,-34],[u,v,-34],[a,b,-34])
      face(dark,.74,[a,b,-34],[u,v,-34],[u,v,-35.26],[a,b,-35.26])
      if (i===1 || i===crest.length-1) {
        face(roof,.9,[a,b,-35.26],[u,v,-35.26],[u,v,-57],[a,b,-57])
      } else {
        block(u,v-.12,-34.17,.23,.24+(i%3)*.131,.69,stone,.94,.79)
      }
    }
    for (const s of [-1,1]) {
      for (let i=(s>0?0:1); i<5; i++) {
        const a=i*1.33
        if (s<0 && i===2) continue
        const h=s>0 ? 5.55-a*.94 : [5.55,3.98,0,1.02,.52][i]
        lancet(a*s,28.64,-33.96,.435,h,s<0?.008:.07,0)
      }
    }
    gable(0,28.15,-33.56,9.3,8.89)
    nicheRow(0,28.2,-32.95,16.45,17,.83,false)
    block(0,29.7,-33.04,16.91,.158,.48,trim,.99)
    // Deep recessed portal with nested archivolts and clustered jambs.
    opening(0,2.24,-33.945,2.64,4.9,'gate',1,20)
    const ribs = [
      [2.64,.14,-33.71,trim,.95],[2.78,.11,-33.56,gold,.86],
      [2.89,.38,-33.49,dark,.82],[3.27,.14,-33.14,trim,1],
      [3.41,.44,-33.06,brick,.83],[3.85,.29,-32.74,stone,.94],
      [4.14,.11,-32.55,trim,1],[4.25,.25,-32.84,dark,.93]
    ]
    for (const [r,w,z,id,shade] of ribs) {
      arch(0,7.14,z,r,w,z+34.07,id,shade,16)
      for (const s of [-1,1]) {
        const x=(r+w*.5)*s
        block(x,1.72,(z-34.07)*.5,w,5.42,z+34.07,id,shade)
        if (id!==dark && id!==brick) shaft(x,2.33,z,w*.51,4.81,id,shade,1,10)
        block(x,1.66,z-.14,w*1.04,.74,.7,stone,.89,1.02)
        block(x,6.91,z-.15,w,.23,.53,trim,.97)
      }
    }
    // Individual carved bosses break up the outer two bands of the arch.
    for (const [r,z,R] of [[3.055,-33.416,.124],[3.606,-32.98,.158]]) {
      const points=bow(0,7.14,r,18)
      for (let i=1;i<points.length;i++) {
        if (rand()<.096) continue
        shaft(points[i][0],points[i][1]-.14,z,R,.27,trim,.93,.59,6)
      }
      for (const s of [-1,1]) for (let i=0;i<11;i++) {
        shaft(s*r,2.58+.39*i,z,R,.29,trim,.88,.57,6)
      }
    }
    for (const s of [-1,1]) {
      block(s*4.44,1.66,-32.77,.85,5.55,1.02,stone,.91,.93,.14)
      edging(s*4.44,7.06,-32.77,1.14,1.21,.84)
      pinnacle(s*4.44,7.22,-32.74,.44,4.25)
      // A fine outer gable projects beyond the deep arch mouldings.
      ray(s*4.37,8.52,0,13.89,-32.51,.27,.39,stone,.94,true)
      ray(s*4.37,8.53,0,13.91,-32.39,.093,.21,gold,.95)
      for (let k=1;k<11;k++) {
        const q=k/11
        shaft(s*(4.37*(1-q)+.13),8.52+5.37*q,-32.66,.111,.275,trim,.97,.49,5,.06*s)
      }
      // A row of paired medieval niches with shell-shaped hoods.
      for (let k=0;k<4;k++) {
        const x=s*(4.94+k*.94), y=11.96
        opening(x,y,-33.16,.306,.83,dark,.15,4)
        arch(x,y+.83,-32.95,.302,.13,1.14,trim,.91,4)
        for (const side of [-1,1]) shaft(x+.363*side,y,-33.01,.082,.858,trim,.94,1,6)
        block(x,y-.15,-33.46,.939,.173,1.23,stone,1,.97)
      }
    }
    band(0,12.67,-32.19,.516,.144,.51,stone,.96,24)
    band(0,12.67,-32.13,.418,.083,.46,gold,.95,24)
    for (let i=0;i<8;i++) {
      const [x,y]=circle(i*PI/4,.43)
      ray(0,12.67,x,12.67+y,-32.14,.085,.38,gold,.97)
    }
    pinnacle(0,13.61,-32.59,.23,1.49)
  }

  function buttress(x,z,top,ruined) {
    const tiers = [[-.54,2.4,2.53,3.55],[2.4,6.9,2.08,2.83],[6.9,12.1,1.73,2.49],
      [12.1,21.3,1.48,2.28],[21.3,top,1.14,1.77]]
    for (const [y,end,w,d] of tiers) {
      const h=end-y, center=z-d/2
      block(x,y,center,w,h,d,y<3?dark:brick,.94,.988,.18)
      block(x,end-.32,center,w+.08,.27,d+.13,stone,.95,1.04,.21)
      block(x,end-.05,center,w+.3,.18,d+.36,trim,1,.95,.18)
      block(x,end+.13,center,w+.19,.42,d+.27,stone,.96,.81,.19,-.16)
      if (y>0) {
        for (const s of [-1,1]) {
          shaft(x+s*w*.345,y+.16,z-.076,.132,h-.48,trim,.9)
          shaft(x+s*w*.345,y+.2,z-.076,.17,.43,stone,.95,.88)
          shaft(x+s*w*.345,end-.58,z-.076,.19,.25,trim,.98,1.26)
        }
        if (h>4) lancet(x,y+.91,z+.015,w*.18,h-2.48,.006,0)
      }
      z -= .38
    }
    pinnacle(x,top+.08,z-.32,.91,ruined?3.7:8.36)
    for (const s of [-1,1]) pinnacle(x+.61*s,top-.11,z+.18,.245,ruined?1.79:4.15,false)
  }

  function spire(x,y,z,r,h) {
    shaft(x,y,z,r,h*.18,stone,.85,.96,8)
    shaft(x,y+h*.161,z,r*1.04,h*.03,trim,.96,1.08)
    shaft(x,y+h*.19,z,r*1.17,h*.076,roof,.97,.72)
    shaft(x,y+h*.265,z,r*.864,h*.705,roof,.92,.013)
    for (let i=0;i<8;i++) {
      const [a,b]=circle((i+.5)*PI/4,r*.864)
      shaft(x+a,y+h*.262,z+b,r*.039,h*.699,trim,.76,.32,4,-a,-b)
      pinnacle(x+1.14*a,y+h*.138,z+1.14*b,r*.136,h*.366,false)
    }
    shaft(x,y+h*.924,z,.17,h*.143,gold,.99,.1)
    shaft(x,y+h*.96,z,.22,.21,gold,.95,1.16)
  }
  function belfry(s) {
    const x=13*s, z=-36.74, front=-32.02, broken=s<0
    block(x,-.45,z,8.35,21.94,9.42,brick,.78)
    edging(x,2.29,z,8.72,10.05,1.12)
    edging(x,12.1,z,8.86,10.68,1.18)
    edging(x,21.3,z,8.79,10.68,1.35)
    lancet(x,2.92,front,2.24,4.55,.058,3)
    lancet(x,12.88,front,2.22,4.14,broken?.04:.238,3)
    for (const dir of [-1,1]) {
      const a=x+dir*2.99
      shaft(a,.2,front-.025,.33,21.1,stone,.91)
      for (const v of [3.3,12.42,21.22])
        shaft(a,v,front-.025,.47,.53,trim,.93,.8)
      for (const v of [2.4,12.23]) {
        shaft(a+.36,v,front,.159,8.68,trim,.89)
        shaft(a-.36,v,front,.159,8.68,trim,.89)
      }
    }
    nicheRow(x,10.32,front+.16,5.47,6,.83)
    for (const a of [8.98,17.1]) buttress(a*s,-29.85,broken?23.47+rand()*4:27.62,a===8.98&&broken)
    // An open, partly collapsed bell stage with much of its rear wall exposed.
    if (!broken) block(x,21.46,z,7.44,9.26,7.52,dark,.58)
    for (const dir of [-1,1]) {
      for (const depth of [-1,1]) {
        const a=x+3.33*dir, b=z+3.39*depth
        const h=broken ? (dir===1 ? 7.65+rand()*3 : 2.37+rand()*3) : 9.05
        block(a,21.47,b,1.43,h,1.51,brick,.93,1,.23)
        shaft(a,21.51,b+.72,.27,h-.23,trim,.93)
        if (!broken || h>8) {
          edging(a,21.48+h,b,1.77,1.91,.86)
          pinnacle(a,21.5+h,b,.786,5.7+rand()*2)
        } else {
          for (let i=0;i<7;i++) {
            block(a+rand()-.5,21.47+h,b+rand()-.5,.44,.03+rand()*.84,.51,stone,.89,.73)
          }
        }
      }
      const a=x+dir*1.356
      const spring=26.76
      if (!broken || dir===1) {
        arch(a,spring,front+.018,1.12,.33,.79,stone,1,7,0,true)
        arch(a,spring,front+.14,1.09,.088,.89,trim,.96,7,0,true)
        if (!broken) lancet(a,21.81,front-.923,1.038,4.94,.026)
        else arch(a,spring,front-6.12,1.08,.32,1.09,stone,.81,6,-5,true)
      } else {
        arch(a,spring,front+.018,1.12,.33,.79,stone,1,7,-6,true)
      }
    }
    shaft(x,21.48,front-.28,.349,5.28,stone,.88)
    shaft(x,21.48,front+.01,.13,5.28,trim,.98)
    if (!broken) {
      block(x,28.64,z,7.67,1.82,8.61,brick,.81)
      nicheRow(x,28.77,front,.1+5.52,7,.54)
      edging(x,30.19,z,8.93,9.58,1.12)
      spire(x,30.41,z,3.28,16.02)
    } else {
      // Split voussoirs carried by the surviving side wall.
      for (let i=0;i<7;i++) {
        const top=[4.81,3.54,2.52,1.48,1.37,1.05,.72][i]
        const a=x-3.66+i*.43
        block(a,21.46,front-1.11,.436,top,1.37,brick,.87,.96)
        block(a,21.41+top,front-1.11,.45,.36,1.29,stone,.86,.54,.04,-.11)
        block(x+3.7-i*.35,21.48,front-3.45,.34,4.13+top,1.14,brick,.9,.98)
      }
      shaft(x,21.53,front-.32,.38,6.52,brick,.9,.83)
      shaft(x,27.78,front-.36,.49,.28,stone,.97,.77)
      arch(x+1.356,26.76,front-.64,1.51,.66,1.59,brick,.91,10,-16,true)
      arch(x+1.356,26.76,front-.56,1.52,.17,1.71,trim,.98,10,-16,true)
      arch(x-1.356,26.76,front-.43,1.44,.39,1.57,brick,.95,7,-4,true)
      for (let k=0;k<8;k++) {
        const h=rand()*2.96
        block(x+3.3,21.39,z-3.98+k,1.08,h,.987,brick,.87,.934)
        block(x+3.3,21.39+h,z-3.98+k,.9,.42+rand(),.945,stone,.81,.7)
      }
      for (let i=0;i<11;i++) {
        const a=x-3.78+i*.49, h=(10-i)*.208*(.69+.45*Math.sin(i*1.7))
        block(a,21.44,front-.69,.484,h+.129,1.085,brick,.91,.94)
        block(a,21.54+h,front-.71,.52,.163,.98,stone,.82,.83,.09,-.19)
      }
    }
  }

  function choir(s) {
    for (let j=0;j<3;j++) {
      const x=s*(21.28+7.86*j), f=-36.6-3.44*j, h=16.95-j*2.3
      block(x,-.59,f-4.9,8.43,h+1.25,10,brick,.76)
      edging(x,2.36,f-4.87,8.76,10.56,1.26)
      edging(x,h,f-4.87,8.76,10.56,1.26)
      lancet(x,3.39,f+.121,2.26,h-8.31,rand()*.19,3)
      gable(x,h-.16,f+.38,4.2,4.71,false)
      face(brick,.76,[x-4.12,h,f],[x+4.12,h,f],[x,h+4.54,f])
      for (const dir of [-1,1]) {
        const a=x+3.71*dir
        block(a,0,f,1.47,h+1.91,2.36,brick,.97,.68,.26)
        shaft(a,2.56,f+.845,.29,h-2.62,trim,.87)
        pinnacle(a,h+.79,f,.881,5.21+rand()*4.1)
      }
    }
    for (const depth of [-33.41,-40.2]) {
      arch(s*20.8,13.43,depth,3.6,.81,1.46,stone,.89,9,0,true)
      arch(s*20.8,13.43,depth+.13,3.56,.228,1.67,trim,.93,9,0,true)
      ray(s*17.27,22.64,s*25.39,14.91,depth,1.17,1.43,brick,.91,true)
      ray(s*17.27,23.51,s*25.39,15.78,depth+.089,.34,1.67,trim,.96,true)
      block(s*25.16,0,depth-.61,1.91,16.57,2.05,stone,.89,.76,.31)
      pinnacle(s*25.16,16.39,depth-.61,.932,8.13)
    }
  }

  function stairs() {
    // Landing height matches the player collision function (1:4 slope).
    for (let step=0;step<18;step++) {
      const y=.125*step, z=-25-.5*step
      for (let i=0;i<9;i++) {
        const ends=i===0||i===8
        const gap = !ends && Math.abs(i-4)>2 && rand()<.14
        const w=2-(gap?.35:.015), d=gap?.287:.565
        block(2*(i-4),y-.113,z-.52+d/2,w,.235,d,stone,.74+rand()*.26)
      }
    }
    for (const s of [-1,1]) {
      for (let i=0;i<6;i++) {
        const y=.375*i, z=-25.68-1.5*i, x=8.91*s
        block(x,-.16,z,1.28,y+1.137,1.56,brick,.91)
        block(x,y+.93,z,1.44,.22,1.487,trim,.96,.89,.07)
      }
      for (let i=0;i<3;i++) {
        const x=8.91*s, z=-25.43-2.71*i, y=i*.677
        block(x,y,z,1.68,1.3,1.68,stone,.95,.91,.26)
        shaft(x,y+1.19,z,.985,.31,trim,.91,.93)
        shaft(x,y+1.5,z,.87,.36,stone,.95,.68)
        shaft(x,y+1.81,z,.685,.21,dark,.96,1.16)
        shaft(x,y+2.01,z,.465,.928,fire,.73,1)
        for(let k=0;k<8;k++) {
          const [a,b]=circle(PI/4*k,.53)
          shaft(x+a,y+1.99,z+b,.069,1.1,gold,.92,.96,5)
        }
        shaft(x,y+2.95,z,.745,.234,dark,.92,.76)
        pinnacle(x,y+3.14,z,.44,1.81,false)
        obstacles.push({x,z,r:1.04})
        if (i<2) obstacles.push({x,z:z-1.355,r:.75})
      }
    }
  }

  function arcadePier(x,ruin) {
    block(x,-.61,0,2.52,1.96,2.71,brick,.91,.94,.29)
    block(x,.26,0,2.59,.18,2.85,trim,.89,.96,.29)
    block(x,1.24,0,2.58,.27,2.83,stone,.95,1.063,.31)
    block(x,1.51,0,2.71,.26,2.94,trim,.95,.81,.32)
    block(x,1.72,0,1.82,3.83,1.89,brick,.87,.96,.32)
    for (let k=0;k<8;k++) {
      const [u,v]=circle(PI/4*k,.88)
      shaft(x+u,1.72,v,.255,.34,stone,.93,.8)
      shaft(x+u,2,v,.198,3.26,trim,.91,1,7)
      shaft(x+u,5.19,v,.209,.28,trim,.89,1.65)
    }
    block(x,5.4,0,2.29,.21,2.29,stone,.81,1.07,.33)
    block(x,5.6,0,2.5,.24,2.49,trim,.94,.96,.24)
    block(x,5.84,0,2.23,.16,2.19,stone,.92,.94,.18)
    const h = ruin ? rand()*1.92 : 4.77+rand()*2.68
    block(x,5.99,0,1.32,h,1.69,brick,.88,.86,.179)
    shaft(x,5.83,.646,.211,h+.096,trim,.94,.72)
    if (!ruin) {
      edging(x,5.99+h,0,1.76,1.88)
      pinnacle(x,6.1+h,0,.62,3.1+rand()*2.78)
    } else {
      for(let k=0;k<6;k++) block(x+rand()-.5,5.96+h,rand()-.46,.38,.16+rand()*.65,.47,stone,.82,.59)
    }
  }
  function arcadeSpan(x,ruin) {
    const n=10
    for (let i=0;i<5;i++) {
      const w=1.5, h=rand()*(ruin?.92:.44)+.76
      const a=x-3+i*w
      block(a,-.42,-.45,w-.021,h,1.18,dark,.91)
      if (rand()<.8) block(a,h-.46,-.45,w-.037,.25,1.35,trim,.91,.94,.052)
    }
    // Interlocking inner and outer orders. Missing voussoirs follow a common
    // fracture line across all the orders of one side of the arch.
    const cuts=ruin?[Math.floor(3+rand()*6),-Math.floor(2+rand()*7)]:[0]
    for (const cut of cuts) {
      arch(x,5.99,.64,2.84,.87,1.36,stone,.94,n,cut,true)
      arch(x,5.99,.76,2.72,.24,1.64,trim,.94,n,cut,true)
      arch(x,5.99,.74,3.52,.244,1.63,trim,.87,n,cut,true)
      const lo=bow(x,5.99,2.97,n), hi=bow(x,5.99,3.51,n)
      for (let i=1;i<=n*2;i++) {
        if ((cut>0 && i>=cut) || (cut<0 && i<=lo.length+cut)) continue
        const dx=(lo[i][0]-lo[i-1][0])*.028, dy=(lo[i][1]-lo[i-1][1])*.028
        strip([[lo[i-1][0]+dx,lo[i-1][1]+dy],lo[i]],
          [[hi[i-1][0]+dx,hi[i-1][1]+dy],hi[i]],.66+rand()*.077,.1,brick,.88+rand()*.12)
      }
    }
    if (!ruin) {
      band(x,10.94,.907,.37,.134,.33,trim,.91,14)
      pinnacle(x,11.44,-.13,.37,1.96,false)
      for (const s of [-1,1]) {
        band(x+2.16*s,10.26,.58,.79,.153,.85,stone,.88,16)
        arch(x+2.02*s,10.54,.52,1.26,.18,.77,stone,.94,6,0,true)
        block(x+3.3*s,8.27,.14,.245,2.28,.78,trim,.84)
      }
    }
  }

  function fallenColumn(x,z,h,r) {
    frame(x,z,rand()*1.54)
    block(0,-.32,0,r*2.7,.87,r*2.7,brick,.95,.97,r*.3)
    block(0,.39,0,r*2.88,.27,r*2.88,trim,.9,.88,r*.31)
    shaft(0,.59,0,1.24*r,r*.69,stone,.91,.79,10)
    shaft(0,.59+.61*r,0,r*1.08,.16,trim,.87,.99,10)
    shaft(0,.63+.61*r,0,r*.91,h,stone,.95,.91,10)
    for (let i=0;i<8;i++) {
      const [u,v]=circle(i*PI/4,.89*r)
      shaft(u,.65+.63*r,v,r*.225,h+.72*rand(),trim,.89,.92,6)
    }
    for (let i=0;i<9;i++) {
      block((rand()-.5)*r,.63+.58*r+h,(rand()-.5)*r,r*.48,.18+rand()*.31,r*.48,stone,.91,.68)
    }
    obstacles.push({x,z,r:r*1.35})
    // Outlying dislocated blocks are small enough to step across.
    for(let i=0;i<13;i++) {
      const [dx,dz]=circle(PI*2*rand(),r*1.24+rand()*1.93)
      frame(x+dx,z+dz,rand()*PI)
      const size=.21+rand()*.53
      block(0,-.18,0,size,.21+size*rand()*.51,size*.84,i%2?stone:brick,.88,.52,size*.12,.17)
    }
  }

  westFront()
  stairs()
  for (const s of [-1,1]) {
    belfry(s)
    choir(s)
    // A solid plinth closes the recess beneath the side portals.
    block(s*13.26,-.46,-32.58,8.05,2.5,1.82,brick,.81)
    obstacles.push({x:s*13,z:-31.89,r:2.51})
    obstacles.push({x:s*4.44,z:-32.84,r:.71},{x:s*3.49,z:-33.43,r:.54})
  }
  flush('Западный фасад')

  for (const side of [-1,1]) {
    frame(side*16.45,0,-side*PI/2)
    for (let j=0;j<=8;j++) {
      const z=-29+7*j
      const ruin=j>2 && j<7 && (j%2 || side===1)
      arcadePier(z*side,ruin)
      if (j<8) arcadeSpan((z+3.5)*side,j===3 || j===4 || j===5 || j===(side<0?1:7))
      obstacles.push({x:side*16.45,z,r:1.415})
    }
    for (let k=0;k<5;k++) {
      // Abbey ruins on the far bank, glimpsed through the broken cloister.
      const z=-26+k*13, x=(33+rand()*15)*side, h=10+rand()*15
      frame(x,z,-side*1.56)
      block(0,-1,0,10.11,h,8.39,brick,.86,.85,.69)
      edging(0,h-1,0,9.21,7.89,1.15)
      edging(0,h*.33-.24,0,10.09,8.54,1.32)
      for (const dir of [-1,1]) {
        lancet(2.06*dir,h*.34,4.14,1.2,h*.66-4.47,.014)
        block(4.09*dir,-.46,3.54,1.18,h,1.61,brick,.95,.77,.17)
        pinnacle(4*dir,h-1,3.48,.93,6.52+rand()*5.13,false)
      }
      if (k%2) spire(0,h-.68,0,4.03,14+rand()*11)
      else {
        for(let i=0;i<6;i++) block(i*1.52-3.78,h-.91,3.02,1.57,rand()*2.91,1.39,brick,.91,.86)
      }
    }
    frame(side*46.1,-.28,-side*PI/2)
    block(0,-1.24,0,81,5.52,4.06,brick,.83)
    for (let j=-4;j<=4;j++) {
      block(j*8.46,4.26,.43,8.51,1.65+rand()*3.24,3.31,dark,.91)
    }
    flush('Клуатр')
  }

  frame(0,29.3,PI)
  for (let k=-2;k<3;k++) {
    arcadePier(k*7,k===-1)
    if (k<2) arcadeSpan(k*7+3.5,k===0||k===-2)
  }
  frame(0,39.6,PI)
  block(0,-.31,0,41,9.77,3.35,brick,.86)
  for(let i=-3;i<=3;i++) {
    const h=7.7+rand()*5.35
    block(i*5.87,0,0,5.92,h,3.67,brick,.84)
    lancet(i*5.87,1.72,1.84,1.38,h-5.31,i%3?.018:.057)
    pinnacle(i*5.87-2.85,h-.12,1.6,.67,4.65,false)
    if (i%2===0) {
      block(i*5.87,0,-2.62,6.04,h+8.27,6.24,brick,.88,.92,.82)
      spire(i*5.87,h+8.27,-2.62,2.68,8.87)
    }
  }
  for(const [x,z,h,r] of [
    [-10.9,14.4,3.2,.9],[9.8,16.9,.8,.69],[-12.6,5.9,1.8,.87],
    [11.1,3.54,4.84,.73],[-9.2,-4.5,4.32,.81],[12.4,-12.1,1.87,.74],
    [-12.9,-17.74,.65,.82],[5.53,22.59,2.97,.72],[-9.97,21.5,1.84,.91]
  ]) fallenColumn(x,z,h,r)
  flush('Разрушенная галерея')
  return group
}
