import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1366,height:768}})
const errors=[]
page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack)})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
// The test runner instruments its own responses, leaving no developer console cheats in the published game.
await page.route(/\/src\/game\.js(\?.*)?$/,async route=>{
  const response=await route.fetch()
  let body=await response.text()
  body=body.replace('return {tick,redraw(){fx.draw(clock,injury)},get paused()',`
    window.test={ hero, foes, p, hud, stats, get clock(){return clock}, get lock(){return lock}, get distCam(){return distCam}, interaction, camera, map, move, use, fx, begin, tick, save, water, controller,
      frames(n){for(let i=0;i<n&&!hud.panel;i++)tick(1/60)},
      place(x,z){hero.pos.set(x,height(x,z)+.037,z)},
      free(){yaw=0;pitch=-.1;lock=null}
    }
    return {tick(dt){if(!window.test.manual)tick(dt)},get paused()`)
    .replace('fx.draw(clock,max','if(!window.test?.manual)fx.draw(clock,max')
  await route.fulfill({response,body})
})
const run=(fn,arg)=>page.evaluate(fn,arg)
const step=n=>run(n=>window.test.frames(n),n)
const key=k=>page.keyboard.press(k)
const hold=async(k,frames)=>{await page.keyboard.down(k);await step(frames);await page.keyboard.up(k)}
const ss=async name=>{await run(()=>{test.fx.draw(test.clock,0)});await page.screenshot({path:'/tmp/vesper-'+name+'.jpg',quality:92})}
const state=()=>run(()=>{const {hero:h,p,hud,foes,clock,distCam,lock}=test;return {time:Math.round(clock*10)/10,pos:h.pos.toArray().map(a=>Math.round(a*10)/10),hp:h.hp,mp:h.mp,sp:h.sp,flasks:h.flasks,p,panel:hud.panel,lock:lock?.id,cam:distCam,foes:foes.map(f=>f.active?f.hp:'-')}})
const goto=async()=>{
  await page.goto('http://127.0.0.1:5186')
  await page.waitForSelector('body.ready',{timeout:14000})
  await page.waitForTimeout(760)
  await run(()=>test.manual=true)
}
try{
  await goto()
  await ss('start')
  await key('i')
  assert.equal((await state()).panel,'sheet')
  await key('Escape')
  await key('p')
  await page.click('[data-action="help"]')
  await ss('help')
  await key('Escape')
  await key('f')
  assert.equal((await state()).lock,0)
  await hold('w',123)
  await ss('walk')
  await hold('w',44)
  await hold('j',45)
  await ss('fight')
  await hold('j',140)
  console.log('first guardian',await state())
  assert.equal((await state()).p.seals[0],0)
  await step(55)
  await run(()=>test.place(-2.2,15))
  await step(2)
  await key('e')
  assert.equal((await state()).panel,'camp')
  await page.click('[data-action="raise0"]')
  assert.equal((await state()).p.levels[0],1)
  await ss('camp')
  await key('e')
  await run(()=>test.place(5.7,7.3))
  await key('e')
  assert.equal((await state()).panel,'loot')
  await key('e')
  await step(12)
  await goto()
  assert.equal((await state()).p.found[0],0)
  assert.equal((await state()).flasks,4)
  assert.equal((await state()).p.levels[0],1)
  assert.equal((await state()).foes[0],'-')
  console.log('save restored')
  await run(()=>test.place(5.7,-4.7))
  await step(108)
  assert.ok((await state()).hp<120)
  await step(25)
  await key('r')
  await step(71)
  assert.equal((await state()).flasks,3)
  await step(1700)
  assert.equal((await state()).panel,'death')
  const s=await state()
  console.log('death',s)
  await key('Enter')
  await run(()=>{let {x,z}=test.p.drop; test.place(x,z)})
  await key('e')
  assert.equal((await state()).p.drop,null)
  await key('f')
  await hold('h',194)
  console.log('second guardian',await state())
  await step(80)
  await run(()=>{test.free();test.place(-3.8,-11.95)})
  await key('f')
  await key('q')
  await step(55)
  await hold('h',180)
  await step(30)
  console.log('third guardian',await state())
  assert.equal((await state()).p.seals.length,3)
  await ss('boss')
  await run(()=>test.place(0,-20))
  await key('f')
  await step(51)
  await ss('boss2')
  await hold('k',68)
  await key('Space')
  await step(44)
  assert.ok((await state()).sp<108)
  // Finish the boss only through regular combat actions, with no HP overrides.
  const result=await run(()=>{
    const {hero:h,foes,p,hud,frames}=test,b=foes[5]
    const press=code=>window.dispatchEvent(new KeyboardEvent('keydown',{code}))
    const release=code=>window.dispatchEvent(new KeyboardEvent('keyup',{code}))
    const tap=code=>{press(code);release(code)}
    let phase=false,guards=0
    for(let i=0;i<600&&!p.boss&&h.hp>0;i++){
      if(!test.lock)tap('KeyF')
      const d=h.pos.distanceTo(b.pos)
      if(b.enraged)phase=true
      if(!h.action&&h.stagger<=0){
        const a=b.action
        const imminent=a&&!a.hit&&a.t/a.len>(a.heavy?.57:.48)-.22/a.len
        if(imminent){
          if(a.quake)tap('Space')
          else {press('KeyK');guards++}
        }else if(h.hp<67&&h.flasks)tap('KeyR')
        else if(h.mp>=45&&d<6.8)tap('KeyQ')
        else if(d>2.65)press('KeyW')
        else if(h.sp>34)tap('KeyH')
      }
      frames(6)
      release('KeyW')
      release('KeyK')
    }
    return {phase,guards,remainingHP:h.hp,bossHP:b.hp,panel:hud.panel}
  })
  console.log('boss battle',result)
  assert.ok(result.phase)
  assert.equal((await state()).p.boss,true)
  await step(85)
  await run(()=>test.place(0,-32.1))
  await step(10)
  await key('e')
  assert.equal((await state()).panel,'ending')
  await page.click('[data-action="ring"]')
  assert.equal((await state()).p.end,1)
  await page.click('[data-action="cycle"]')
  const cycle=(await state()).p
  assert.equal(cycle.cycle,1)
  assert.equal(cycle.levels[0],1)
  assert.equal(cycle.seals.length,0)
  assert.deepEqual(errors,[])
  console.log('all checks passed')
}catch(e){
  console.log('failure state',await state().catch(()=>null))
  throw e
}finally{await browser.close()}
