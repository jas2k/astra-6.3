import * as T from 'three'
import {createKnight} from './knight.js'
import {createSound} from './sound.js'
import {altar, gate, height, relics, shadow} from './world.js'
import {clamp} from './render.js'
import {ui} from './ui.js'
import {combatFx} from './combat-fx.js'

const V=T.Vector3,pi=Math.PI
const {sin,cos,hypot,min,max,abs,atan2}=Math
const dist=(a,b)=>hypot(a.x-b.x,a.z-b.z)
const dir=(a,b)=>atan2(a.x-b.x,a.z-b.z)
const diff=a=>atan2(sin(a),cos(a))
const follow=(a,b,reaction,dt)=>a+diff(b-a)*(1-Math.exp(-reaction*dt))
const key='vesper.courtyard.1'
function read(id,defaults){
  try{return Object.assign(defaults,JSON.parse(localStorage.getItem(id))||{})}catch{return defaults}
}
function write(id,value){
  try{localStorage.setItem(id,JSON.stringify(value));return true}catch{return false}
}
const fresh=()=>({ash:0,levels:[0,0,0],found:[],seals:[],boss:false,drop:null,deaths:0,end:0,cycle:0})
export function game({scene,camera,renderer,mats,map,water,fx,el,sun}){
  const settings=read(key+'.settings',{sensitivity:1,quality:1,volume:.55,shake:true})
  const p=read(key,fresh())
  const save=()=>write(key,p)
  const stats={
    get level(){return 1+p.levels.reduce((a,b)=>a+b,0)},
    get maxHp(){return 120+24*p.levels[1]},
    get damage(){return 29+p.levels[0]*6+(p.found.includes(2)?8:0)},
    get magic(){return 51+12*p.levels[2]},
    get maxSp(){return 108+15*p.levels[2]},
    get maxFlasks(){return p.found.includes(0)?4:3},
    get costMp(){return p.found.includes(3)?30:45},
    get cost(){return 110+(this.level-1)*35}
  }
  const sound=createSound()
  sound.setVolume(settings.volume)
  const view=renderer.domElement
  const keys=new Set()
  let yaw=0,pitch=.073,lock=null,distCam=4.2,clock=0,shake=0,injury=0
  let input=null,lastAttack=-2,blockTime=-2,lastAction=0
  let mouseLeft=false,mouseRight=false,wasLocked=false,deathTime=0,engaged=false
  const point=new V(),movement=new V(),camTarget=new V(),up=new V(0,1,0)
  function make(kind,x,z,size,health,id){
    const model=createKnight(kind,mats)
    const player=kind==='hero',boss=kind==='boss'
    const a=Object.assign(model,{player,boss,size,id,baseHp:health,spawn:new V(x,height(x,z),z),r:size*.36,shade:shadow(scene,size*2.35,size*1.9)})
    a.pos=a.root.position
    a.root.scale.setScalar(size)
    scene.add(a.root)
    return a
  }
  const hero=make('hero',0,17,1,120,-1)
  const foes=[
    make('enemy',.35,1.3,1.13,126,0),
    make('enemy',5.9,-6.8,1.2,160,1),
    make('enemy',-3.8,-14.5,1.24,182,2),
    make('enemy',-11.4,8.35,1,78,3),
    make('enemy',10.8,13.2,1,78,4),
    make('boss',0,-22.3,1.79,576,5)
  ]
  const all=[hero,...foes], boss=foes.at(-1),combat=combatFx(scene,all)
  const hud=ui(el,camera,{p,stats,hero,foes,settings,sound,unfocus,resume,choice,levelUp,save,
    settingsChanged(resize=false){if(resize){fx.resize(settings.quality);fx.draw(clock,injury)}sound.setVolume(settings.volume);write(key+'.settings',settings)}
  })
  function resetFoe(a){
    const maxHp=Math.round(a.baseHp*(1+p.cycle*.35))
    Object.assign(a,{action:null,active:a.boss?p.seals.length===3&&!p.boss:!p.seals.includes(a.id),
      hp:maxHp,max:maxHp,hurt:0,stagger:0,alert:false,cd:.5,swings:0,speed:0,
      dead:0,enraged:false,step:0,combo:0,block:false})
    a.pos.copy(a.spawn)
    a.root.visible=a.shade.visible=a.active
    a.root.rotation.y=pi
  }
  function recover(){
    Object.assign(hero,{hp:stats.maxHp,mp:100,sp:stats.maxSp,flasks:stats.maxFlasks,hurt:0,stagger:0,dead:0,step:0,
      action:null,active:true,block:false,invuln:0,regen:0,combo:0,speed:0})
    for(const a of foes)resetFoe(a)
    lock=null
    injury=shake=deathTime=0
    input=null
    sound.setBattle(0)
  }
  function spawn(){
    recover()
    hero.pos.copy(hero.spawn)
    hero.root.rotation.set(0,0,0)
    pitch=.073;yaw=0;distCam=4.2
  }
  spawn()
  function choice(cmd){
    if(cmd==='reset'||cmd==='cycle'){
      const next=fresh()
      if(cmd==='cycle')Object.assign(next,{levels:[...p.levels],cycle:p.cycle+1,ash:p.ash})
      Object.assign(p,next)
      save()
      spawn()
      resume(true)
    }else if(cmd==='revive'){
      spawn();resume(true)
    }else{
      p.end=cmd==='ring'?1:2
      sound.play('victory')
      save()
      hud.show('end')
    }
  }
  function levelUp(n){
    if(p.ash<stats.cost||n<0||n>2)return
    p.ash-=stats.cost
    p.levels[n]++
    hero.hp=stats.maxHp;hero.sp=stats.maxSp
    sound.play('level')
    save()
  }
  const live=a=>a.active&&a.hp>0
  const distance=a=>dist(hero.pos,a.pos)
  function nearest(limit,frontal=false){
    let target=null,score=Infinity
    for(const a of foes){
      if(!live(a))continue
      const d=distance(a),ang=abs(diff(dir(hero.pos,a.pos)-yaw))
      const priority=d+ang*(limit>7?6:1.55)
      if(d<limit&&(!frontal||ang<1.35||d<2.1)&&priority<score){
        target=a;score=priority
      }
    }
    return target
  }
  function interaction(){
    if(!live(hero))return null
    if(p.drop&&dist(hero.pos,p.drop)<2)return {name:'Вернуть пепел',id:'drop'}
    const item=relics.find(o=>!p.found.includes(o.id)&&dist(o,hero.pos)<2.05)
    if(item)return {name:'Поднять реликвию',id:'relic',item}
    if(dist(hero.pos,altar)<2.45)return {name:'Отдохнуть у огня',id:'rest'}
    if(dist(hero.pos,gate)<3.15)return {name:p.end?'Вспомнить клятву':'Коснуться врат',id:'gate'}
    return null
  }
  function use(){
    if(hero.action)return
    const action=interaction()
    if(!action)return
    if(action.id==='drop'){
      p.ash+=p.drop.amount
      hud.notify('Пепел возвращён  +'+p.drop.amount)
      p.drop=null
      sound.play('loot')
    }else if(action.id==='relic'){
      const {id}=action.item
      p.found.push(id)
      if(id===0)hero.flasks++
      if(id===4)p.ash+=180
      sound.play('loot')
      hud.show('loot',id)
    }else if(action.id==='rest'){
      if(foes.some(a=>live(a)&&a.alert&&distance(a)<9)){hud.notify('Сначала завершите бой');return}
      sound.play('rest')
      recover()
      hud.show('camp')
    }else if(p.boss)hud.show(p.end?'end':'ending')
    else hud.notify(p.seals.length<3?'Стражи удерживают печать':'Звонарь преграждает путь')
    save()
  }
  function requestMouse(){
    if(!document.pointerLockElement) {
      try{view.requestPointerLock?.()?.catch(()=>{})}catch{}
    }
  }
  function unfocus(){
    keys.clear()
    input=null
    mouseLeft=mouseRight=false
    if(document.pointerLockElement===view)document.exitPointerLock()
  }
  function resume(capture=false){
    hud.show('')
    if(capture)requestMouse()
  }
  function pause(){
    if(hero.hp<=0)return
    if(hud.panel)resume()
    else hud.show('pause')
  }
  function focus(){
    if(lock){lock=null;return}
    lock=nearest(20,true)||nearest(12)
    if(lock)sound.play('select')
    else hud.notify('Нет цели рядом',false,1)
  }
  const queue=type=>input={type,until:clock+.34}
  const pressed=code=>keys.has(code)
  function blockDown(){
    blockTime=clock
    lastAction=clock
  }
  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.altKey||e.ctrlKey)return
    if(!hud.panel&&['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(e.code))e.preventDefault()
    if(e.repeat)return
    sound.start()
    engaged=true
    const k=e.code
    if(hud.panel==='death'){
      if(k==='Enter'||k==='KeyE')choice('revive')
      return
    }
    if(!live(hero))return
    if(k==='Escape'||k==='KeyP'){pause();return}
    if(k==='KeyI'){if(hud.panel==='sheet')resume();else hud.show('sheet');return}
    if(hud.panel){
      if(k==='KeyE'||(k==='Enter'&&!document.activeElement?.matches('button,summary,input')))resume()
      return
    }
    keys.add(k)
    if(k==='KeyE')use()
    if(k==='KeyK')blockDown()
    if(k==='KeyF'||k==='Tab')focus()
    if(k==='KeyJ')queue(e.shiftKey?'heavy':'attack')
    if(k==='KeyH')queue('heavy')
    if(k==='Space')queue('roll')
    if(k==='KeyQ')queue('magic')
    if(k==='KeyR')queue('heal')
  })
  window.addEventListener('keyup',e=>keys.delete(e.code))
  view.addEventListener('contextmenu',e=>e.preventDefault())
  view.addEventListener('mousedown',e=>{
    if(hud.panel||!live(hero))return
    e.preventDefault()
    sound.start()
    engaged=true
    if(e.button===1){focus();return}
    requestMouse()
    if(e.button===0){mouseLeft=true;queue(e.shiftKey?'heavy':'attack')}
    if(e.button===2){mouseRight=true;blockDown()}
  })
  window.addEventListener('mouseup',e=>{
    if(e.button===0)mouseLeft=false
    if(e.button===2)mouseRight=false
  })
  document.addEventListener('mousemove',e=>{
    if(hud.panel||lock||(!document.pointerLockElement&&!e.buttons))return
    yaw-=e.movementX*.00235*settings.sensitivity
    pitch=clamp(pitch-e.movementY*.00206*settings.sensitivity,-.88,1.06)
  })
  document.addEventListener('pointerlockchange',()=>{
    const active=document.pointerLockElement===view
    if(wasLocked&&!active&&!hud.panel&&live(hero))hud.show('pause')
    wasLocked=active
  })
  window.addEventListener('blur',()=>{
    if(!hud.panel&&engaged&&live(hero))hud.show('pause')
    unfocus()
  })
  window.addEventListener('pagehide',save)
  function clear(a){
    a.action=null
    a.speed=0
    a.block=false
  }
  function die(a){
    clear(a)
    a.hp=0;a.dead=.001
    if(a.player){
      lock=null
      unfocus()
      p.deaths++
      const amount=Math.ceil(p.ash*.5)
      p.ash-=amount
      p.drop=amount?{x:a.pos.x,y:a.pos.y,z:a.pos.z,amount}:null
      sound.play('death')
      sound.setBattle(0)
    }else{
      if(lock===a)lock=null
      const reward=Math.round((a.boss?650:a.id<3?155:56)*(1+p.cycle*.24))
      p.ash+=reward
      if(a.boss){
        p.boss=true
        hud.notify('Звонарь повержен',true,3.8)
        sound.play('victory')
      }else if(a.id<3){
        p.seals.push(a.id)
        sound.play('loot')
        if(p.seals.length===3){
          resetFoe(boss)
          map.burst(boss.pos,'spark',110)
          sound.play('boss')
          hud.notify('Звонарь пробудился',true,3.4)
        }else hud.notify('Печать разрушена',true,1.8)
      }
      hud.notify('Пепел  +'+reward)
      map.burst(a.pos,'heal',62)
    }
    save()
  }
  function move(a,dx,dz){
    const v=a.pos,r=a.r
    v.x+=dx;v.z+=dz
    const avoid=(b,radius)=>{
      const x=v.x-b.x,z=v.z-b.z,d=hypot(x,z)
      if(d<radius){
        v.x+=d>.0001?x*(radius/d-1):radius
        if(d>.0001)v.z+=z*(radius/d-1)
      }
    }
    for(const o of map.obstacles)avoid(o,r+o.r)
    for(const other of all)if(a!==other&&live(other))avoid(other.pos,r+other.r)
    v.x=clamp(v.x,-15.58+r,15.58-r)
    v.z=clamp(v.z,-33.16+r,28.22-r)
    if(v.z<-25){
      if(abs(v.x)>9.7)v.z=max(-30.8,v.z)
      else v.x=clamp(v.x,-7.87+r,7.87-r)
    }
    v.y=height(v.x,v.z)+.037
  }
  function spend(amount){
    hero.sp=max(0,hero.sp-amount)
    hero.regen=.68
  }
  function begin(type){
    const h=hero
    if(type==='heal'){
      if(!h.flasks||h.hp>=stats.maxHp){hud.notify(!h.flasks?'Фляга пуста':'Здоровье восполнено',false,1.35);return}
      h.action={type,t:0,len:1.04}
    }else if(type==='roll'){
      if(h.sp<25)return
      spend(25)
      const direction=movement.lengthSq()?atan2(-movement.x,-movement.z):h.root.rotation.y
      h.root.rotation.y=direction
      h.action={type,t:0,len:.6,direction}
      sound.play('roll')
    }else if(type==='magic'){
      if(h.mp<stats.costMp){hud.notify('Недостаточно духа',false,1.25);return}
      h.mp-=stats.costMp
      h.action={type,t:0,len:.78}
      sound.play('magic')
    }else{
      const heavy=type==='heavy'
      if(h.sp<(heavy?32:17))return
      spend(heavy?32:17)
      const target=lock||nearest(3.9,true)
      if(target)h.root.rotation.y=dir(h.pos,target.pos)
      else if(movement.lengthSq())h.root.rotation.y=atan2(-movement.x,-movement.z)
      else h.root.rotation.y=yaw
      h.combo=clock-lastAttack<.94&&!heavy?(h.combo+1)%3:0
      lastAttack=clock
      h.action={type:'attack',t:0,len:heavy?.89:.51,heavy}
    }
    h.block=false
    lastAction=clock
  }
  function harm(a,amount,impact,magic=false){
    if(!live(a))return
    a.hp-=amount
    a.hurt=1
    a.alert=true
    hero.mp=min(100,hero.mp+(magic?0:6))
    hud.damage(a,amount)
    map.burst(point.copy(a.pos).addScaledVector(up,a.size*.91),magic?'magic':'spark',impact?39:19)
    shake=impact?.088:.043
    sound.play('hit')
    if(a.hp<=0){die(a);return}
    if(!a.boss&&(impact||!a.action||hero.combo===2)){
      clear(a)
      a.stagger=impact?.53:.19
    }
    const angle=dir(hero.pos,a.pos), force=a.boss?.035:impact?.43:.14
    move(a,-sin(angle)*force,-cos(angle)*force)
    if(a.boss&&!a.enraged&&a.hp<=a.max*.5){
      a.enraged=true
      sound.play('boss')
      hud.notify('Звонарь объят пламенем',true,2.1)
      map.burst(a.pos,'spark',108)
    }
  }
  function strike(a,hit){
    const h=hero
    if(!live(h)||h.invuln>0)return
    const d=distance(a), relative=dir(a.pos,h.pos)
    if(hit.quake){
      if(d>5.1)return
    }else if(d>a.size*1.96+.36 || abs(diff(relative-a.root.rotation.y))>1.17)return
    const defend=h.block&&abs(diff(dir(h.pos,a.pos)-h.root.rotation.y))<1.64
    if(defend&&!hit.quake){
      if(clock-blockTime<=.24){
        sound.play('block')
        clear(a)
        a.stagger=a.boss?.86:1.29
        a.hurt=1
        h.sp=min(stats.maxSp,h.sp+18)
        h.mp=min(100,h.mp+24)
        map.burst(point.copy(h.pos).add(up),'spark',52)
        hud.notify('Парирование',false,.82)
        shake=.05
        return
      }
      const cost=a.boss?38:22
      if(h.sp>=cost){
        sound.play('block')
        spend(cost)
        map.burst(point.copy(h.pos).add(up),'spark',16)
        shake=.04
        return
      }
      spend(h.sp)
    }
    const damage=Math.round((a.boss?(hit.quake?44:a.enraged?36:31):a.id<3?21:15)*(hit.heavy&&!hit.quake?1.27:1)*(p.found.includes(1)?.85:1)*(1+p.cycle*.16))
    h.hp-=damage
    shake=.146;injury=1;h.hurt=1;h.invuln=.5
    h.stagger=hit.heavy?.39:.18
    clear(h)
    map.burst(point.copy(h.pos).add(up),'hit',29)
    sound.play('hurt')
    move(h,-sin(relative)*.48,-cos(relative)*.48)
    if(h.hp<=0)die(h)
  }
  function advance(a,dt){
    const act=a.action
    if(!act)return
    act.t+=dt
    const f=act.t/act.len
    if(act.type==='roll'){
      const d=(3.56+.9*sin(pi*f))*dt/.6
      move(a,-sin(act.direction)*d,-cos(act.direction)*d)
      if(f<.73)a.invuln=.074
      if(a.pos.y<.14&&f<.53)map.burst(a.pos,'water',2)
    }
    if(act.type==='attack'){
      const start=act.heavy?.39:.27
      if(f>start&&f<start+.22&&!act.quake){
        const d=(act.heavy?.88:.51)*dt/(act.len*.22)
        move(a,-sin(a.root.rotation.y)*d,-cos(a.root.rotation.y)*d)
      }
      if(!act.swish&&f>=start){act.swish=true;sound.play(act.heavy?'heavy':'swing')}
    }
    if(!act.hit && f>=(act.heavy?.57:.48)){
      act.hit=true
      if(act.type==='attack'){
        if(a.player){
          for(const enemy of foes){
            if(!live(enemy))continue
            const d=distance(enemy)
            const facing=abs(diff(dir(a.pos,enemy.pos)-a.root.rotation.y))
            if(d<=2.03+enemy.r+(act.heavy?.18:0)&&facing<(act.heavy?1.12:1.43)){
              const amount=Math.round(stats.damage*(act.heavy?1.87:a.combo===2?1.31:1))
              harm(enemy,amount,act.heavy)
            }
          }
        }else{
          if(act.quake){
            combat.wave(a.pos,5,true)
            sound.play('boss')
            water.ripple(a.pos.x,a.pos.z,clock,1.56)
            shake=.13
          }
          strike(a,act)
        }
      }else if(act.type==='heal'){
        a.hp=min(stats.maxHp,Math.ceil(a.hp+stats.maxHp*.58))
        a.flasks--
        sound.play('heal')
        map.burst(a.pos,'heal',82)
      }else if(act.type==='magic'){
        combat.wave(a.pos)
        map.burst(a.pos,'magic',85)
        water.ripple(a.pos.x,a.pos.z,clock,1.45)
        for(const target of foes)if(live(target)&&distance(target)<7.28)harm(target,stats.magic,true,true)
        shake=.09
      }
    }
    if(act.t>=act.len)a.action=null
  }

  function controller(dt){
    if(lock&&(!live(lock)||distance(lock)>23))lock=null
    if(!lock){
      yaw+=((+pressed('ArrowLeft'))-(+pressed('ArrowRight')))*dt*2.35
      pitch=clamp(pitch+((+pressed('ArrowUp'))-(+pressed('ArrowDown')))*dt*1.41,-.88,1.06)
    }else{
      yaw=follow(yaw,dir(hero.pos,lock.pos),9,dt)
      pitch=follow(pitch,-.21+.068*(lock.size-1),5,dt)
    }
    const sprint=pressed('ShiftLeft')||pressed('ShiftRight')
    const ahead=+pressed('KeyW')-pressed('KeyS'),side=+pressed('KeyD')-pressed('KeyA')
    movement.set(side*cos(yaw)-ahead*sin(yaw),0,-ahead*cos(yaw)-side*sin(yaw)).normalize()
    const h=hero
    h.speed=0
    h.walkDir=1
    h.invuln-=dt;h.regen-=dt
    if(input&&input.until<clock)input=null
    h.block=(mouseRight||pressed('KeyK'))&&!h.action&&h.sp>1&&h.stagger<=0
    if(!h.action&&h.stagger<=0){
      if(input){begin(input.type);input=null}
      else if(mouseLeft||pressed('KeyJ')||pressed('KeyH'))begin(sprint||pressed('KeyH')?'heavy':'attack')
    }
    const dash=!h.action&&sprint&&movement.lengthSq()&&!h.block&&h.sp>1
    if(dash)spend(dt*12)
    if(h.regen<=0)h.sp=min(stats.maxSp,h.sp+dt*(h.block?12:33))
    if(clock-lastAction>1.36)h.mp=min(100,h.mp+dt*4.8)
    if(!h.action&&h.stagger<=0){
      const moving=movement.lengthSq()>.1
      if(lock||h.block||moving){
        const face=lock?dir(h.pos,lock.pos):h.block?yaw:atan2(-movement.x,-movement.z)
        h.root.rotation.y=follow(h.root.rotation.y,face,19,dt)
      }
      if(moving){
        const speed=h.block?2.16:dash?6.65:3.85
        h.speed=speed/6.65
        h.walkDir=lock&&ahead<0?-1:1
        move(h,movement.x*speed*dt,movement.z*speed*dt)
        if(!lock&&!pressed('ArrowUp')&&!pressed('ArrowDown')&&pitch>-.13 && pitch<.109)
          pitch=follow(pitch,-.132,1.06,dt)
      }
    }
    advance(h,dt)
  }
  function think(a,dt){
    a.cd-=dt
    a.speed=0
    a.walkDir=1
    let d=distance(a)
    if(!a.alert&&d<(a.boss?16:a.id>=3?5.4:8.5)){
      a.alert=true
      a.cd=.46
      if(a.boss)sound.play('boss')
    }
    if(!a.alert||!live(hero)){
      if(!a.alert)a.root.rotation.y=pi+.26*sin(clock*.65+a.id)
      return
    }
    if(d>(a.boss?27:16)&&!a.action){
      resetFoe(a)
      return
    }
    if(a.stagger>0)return
    const desired=dir(a.pos,hero.pos)
    if(!a.action||a.action.t/a.action.len<.25)a.root.rotation.y=follow(a.root.rotation.y,desired,10,dt)
    if(a.action){advance(a,dt);return}
    const reach=1.55*a.size+.18
    const quake=a.boss&&a.swings%3===2
    if(d<=(quake?4.7:reach+.34)&&a.cd<=0&&abs(diff(desired-a.root.rotation.y))<.46){
      a.combo=a.swings++%3
      const heavy=quake||a.combo===1
      const len=(quake?2.29:heavy?1.55:1.18)*(a.enraged?.78:1)
      a.action={type:'attack',t:0,len,heavy,quake}
      a.cd=len+(a.enraged?.35:a.boss?.72:.87)
      sound.play('warn')
      return
    }
    const speed=(a.boss?(a.enraged?4.12:2.81):a.id>=3?2.65:2.28)
    let heading=desired,pace=speed
    if(d<reach+.1){
      heading+=a.id%2===0?1.57:-1.57
      pace=.67
      if(d<reach-.39){heading=desired+pi;pace=1.23;a.walkDir=-1}
    }else{
      // Steer around column bases before the capsule reaches their surface.
      let nearestObstacle=2.7
      for(const o of map.obstacles){
        const x=o.x-a.pos.x,z=o.z-a.pos.z
        const along=-x*sin(desired)-z*cos(desired),across=x*cos(desired)-z*sin(desired)
        const r=o.r+a.r+.09
        if(along>0&&along<min(d,nearestObstacle+r)&&abs(across)<r){
          nearestObstacle=along-r
          heading=desired+(across>0?1:-1)*Math.asin(min(.995,r/hypot(x,z)))
        }
      }
    }
    a.speed=min(1,pace/4.5)
    move(a,-sin(heading)*pace*dt,-cos(heading)*pace*dt)
  }
  function animate(a,dt){
    if(!a.active)return
    if(a.hp<=0){
      a.dead=min(1,a.dead+dt*.88)
      if(!a.player&&a.dead===1){
        a.root.visible=a.shade.visible=a.active=false
        return
      }
    }
    const action=a.action, f=action?action.t/action.len:-1
    a.update(clock+a.id*.62,dt,{
      speed:a.speed,walkDir:a.walkDir,
      attack:action?.type==='attack'?f:-1,heavy:action?.heavy,combo:a.combo,
      roll:action?.type==='roll'?f:-1,hurt:a.hurt,dead:a.dead,block:a.block,
      heal:action?.type==='heal'||action?.type==='magic'?f:-1
    })
    a.hurt=max(0,a.hurt-dt*3.48)
    a.stagger=max(0,a.stagger-dt)
    a.shade.position.copy(a.pos)
    a.shade.position.y=max(.017,a.pos.y-.014)
    if(a.speed>.1){
      a.step-=dt
      if(a.step<=0){
        a.step=.44-a.speed*.193
        if(a.player)sound.play('walk')
        if(a.pos.y<.13&&(a.player||distance(a)<13)){
          water.ripple(a.pos.x,a.pos.z,clock,a.player?1:.74)
          map.burst(a.pos,'water',a.player?7:4)
        }
      }
    }
  }
  function orbit(dt){
    let targetDist=lock?4.76:4.2
    const shoulder=lock?.38:.66
    const h=hero.pos
    const y=1.76
    // Sweep the camera arm against the circular footprint of arch piers and trees.
    const pitchArm=min(.32,pitch-.073)
    const vx=sin(yaw)*cos(pitchArm),vz=cos(yaw)*cos(pitchArm)
    const x=h.x+shoulder*cos(yaw),z=h.z-shoulder*sin(yaw)
    for(const o of map.obstacles){
      const dx=o.x-x,dz=o.z-z
      const r=o.r+.17
      const def=vx*vx+vz*vz
      const along=(dx*vx+dz*vz)/def
      if(along<=0||along>targetDist+r+1)continue
      const side=dx*dx+dz*dz-along*along*def
      if(side<r*r)targetDist=min(targetDist,max(.98,along-Math.sqrt((r*r-side)/def)))
    }
    distCam=targetDist<distCam?targetDist:T.MathUtils.damp(distCam,targetDist,7,dt)
    const k=clamp((distCam-1)/2.3,0,1)
    camTarget.set(
      clamp(x+vx*distCam,-15.86,15.86),
      h.y+y-sin(pitchArm)*distCam+.28*(1-k),
      clamp(z+vz*distCam,-33.5,28.28)
    )
    camTarget.y=max(height(camTarget.x,camTarget.z)+.48,camTarget.y)
    camera.position.copy(camTarget)
    camera.rotation.set(pitch-(1-k)*.41,yaw,0,'YXZ')
    if(settings.shake&&shake>.001){
      camera.position.x+=(Math.random()-.5)*shake
      camera.position.y+=(Math.random()-.5)*shake
    }
    shake*=Math.exp(-dt*12)
    injury=max(0,injury-1.6*dt)
    camera.updateMatrixWorld()
  }
  function goal(){
    if(p.end)return null
    if(p.boss)return gate
    if(boss.active)return boss.pos
    const target=foes.slice(0,3).filter(live).sort((a,b)=>distance(a)-distance(b))[0]
    return target?.pos
  }
  function tick(dt){
    clock+=dt
    if(live(hero)){
      controller(dt)
      for(const a of foes)if(live(a))think(a,dt)
      const battle=foes.some(a=>live(a)&&a.alert)
      sound.setBattle(battle?boss.alert?1:.52:0)
    }else{
      deathTime+=dt
      if(deathTime>1.67&&!hud.panel)hud.show('death')
    }
    for(const actor of all)animate(actor,dt)
    sun.intensity=p.end===1?5.1:3.8
    orbit(dt)
    combat.update(dt,p.drop)
    map.update(clock,dt,p.found,hero.pos)
    water.update(clock,settings.quality)
    hud.refresh(dt,yaw,goal(),lock,interaction())
    fx.draw(clock,max(injury,!live(hero)?.74:hero.hp<stats.maxHp*.27?.27:0))
  }
  return {tick,redraw(){fx.draw(clock,injury)},get paused(){return !!hud.panel},get quality(){return settings.quality}}
}
