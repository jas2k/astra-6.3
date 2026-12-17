import * as T from 'three'
import { materials, lights, flood, pipeline } from './render.js'
import { world } from './world.js'
import { game } from './game.js'

const el=id=>document.getElementById(id)
async function init(){
  const renderer=new T.WebGLRenderer({canvas:el('view'),powerPreference:'high-performance',antialias:false})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,innerWidth/innerHeight,.08,200)
  const {mats,sky}=await materials(v=>el('meter').firstElementChild.style.width=(v*66)+'%')
  const {sun,noise}=lights(scene,renderer,sky)
  const water=flood(scene,noise,mats)
  const map=world(scene,mats,noise)
  const fx=pipeline(renderer,camera,scene,noise)
  const run=game({scene,camera,renderer,mats,map,water,fx,el,sun})
  el('meter').firstElementChild.style.width='87%'
  el('status').textContent='Зажигаем огонь'
  const resize=()=>{fx.resize(run.quality);if(run.paused)run.redraw()}
  resize()
  window.addEventListener('resize',resize)
  let last=0,frame=0
  function loop(now){
    const dt=Math.min(.07,Math.max(0,(now-last)/1000))
    last=now
    if(!run.paused||frame<2) run.tick(dt)
    if(frame===0)el('meter').firstElementChild.style.width='100%'
    if(frame===1){
      document.body.classList.add('ready')
      el('loader').style.opacity=0
      setTimeout(()=>el('loader').hidden=true,620)
    }
    frame++
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}
init().catch(error=>{
  console.error(error)
  el('status').textContent='Ошибка запуска. '+error.message
})
