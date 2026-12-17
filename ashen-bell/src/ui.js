import { Vector3 } from 'three'
import { relics } from './world.js'
const pi=Math.PI
const controls=[
  ['W A S D','Движение'],['Shift','Бег'],['Мышь','Поворот камеры'],['F / колёсико','Захват цели'],
  ['ЛКМ / J','Удар мечом'],['Shift + ЛКМ / H','Тяжёлый удар'],['ПКМ / K','Блок и парирование'],['Пробел','Перекат'],
  ['Q','Погребальный звон'],['R','Выпить из фляги'],['E','Взаимодействие'],['I','Герой и реликвии'],
  ['Стрелки','Поворот камеры'],['Esc / P','Пауза и настройки']
]
const strip='<div class="rule"></div>'
const btn=(key,text,ok=true)=>`<button data-action="${key}" ${ok?'':'disabled'}>${text}</button>`
const row=(a,b)=>`<div class="row"><span>${a}</span><span>${b}</span></div>`
const buttons=(...list)=>`<div class="buttons">${list.join('')}</div>`
const art=(num)=>`<div class="icon art i${num}"></div>`
const keymap=`<div class="keymap">${controls.map(([k,a])=>row(a,'<kbd>'+k+'</kbd>')).join('')}</div>`
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a))
const items=[
  {name:'Фляга зари',icon:0,description:'Глоток восстанавливает 58% здоровья. Отдых у огня наполняет флягу.'},
  {name:'Меч паломника',icon:1,description:'Лёгкие удары складываются в серию из трёх атак. Тяжёлый удар медленнее, но может прервать атаку противника.'},
  {name:'Погребальный звон',icon:5,description:'Волна звука ранит всех в радиусе семи шагов. Дух восстанавливается со временем и при удачных ударах мечом.'}
]
export function ui(el,camera,api){
  const {p,stats,hero,foes,settings}=api
  const menu=el('menu')
  const resume=btn('resume','Продолжить'),back=btn('pause','Назад')
  const pins=Array.from({length:48},(_,i)=>{
    const span=document.createElement('span')
    if(i%6===0){
      span.innerText=['С','СВ','В','ЮВ','Ю','ЮЗ','З','СЗ'][i/6]
      span.className='major'
    }
    el('scale').appendChild(span)
    return span
  })
  for(const foe of foes){
    foe.tag=document.createElement('div')
    foe.tag.className='tag'
    foe.tag.appendChild(document.createElement('div'))
    el('targets').appendChild(foe.tag)
  }
  let panel='',active=0,toast=0,legend=0
  function notify(text,big=false,seconds=2.3){
    const tag=el(big?'legend':'toast')
    tag.textContent=text
    tag.hidden=false
    if(big)legend=seconds
    else toast=seconds
  }
  function objective(){
    if(p.end)return 'Клятва исполнена'
    if(p.boss)return 'Подойдите к вратам собора'
    if(p.seals.length===3)return 'Сразите хранителя собора'
    return 'Одолейте стражей <em>'+p.seals.length+' / 3</em>'
  }
  function sheet(i){
    const list=items.concat(p.found.map(id=>relics[id]))
    const item=list[i]||list[0]
    return `<header><h1>Паломник</h1><small>Уровень ${stats.level} · Пепел ${p.ash}</small></header>${strip}
      <div class="columns"><div>${row('Здоровье',Math.ceil(hero.hp)+' / '+stats.maxHp)}
      ${row('Дух',Math.floor(hero.mp)+' / 100') }${row('Выносливость',Math.floor(hero.sp)+' / '+stats.maxSp)}</div>
      <div>${row('Удар мечом',stats.damage)}${row('Защита',p.found.includes(1)?'15%':'0%') }
      ${row('Сила звона',stats.magic)}</div></div>${strip}
      <h2>Снаряжение и реликвии</h2>
      <div class="view">${list.map((it,n)=>btn('inspect'+n,`<div title="${it.name}" class="art i${it.icon}"></div>`)).join('')}</div>
      <p><small>${item.name}</small></p><p>${item.description}</p>
      <small>Найдено реликвий &nbsp; ${p.found.length} / ${relics.length} &nbsp; · &nbsp; Эффекты действуют сразу.</small>
      ${buttons(resume,btn('pause','Меню'))}`
  }
  function show(id,index=0){
    panel=id
    active=index
    el('modal').hidden=!id
    if(!id)return
    api.unfocus()
    const heading=title=>`<header><h1>${title}</h1><small>Пепел &nbsp; ${p.ash}</small></header>${strip}`
    const action=(n,label,desc)=>row(`${label} &nbsp; <small>${desc}</small>`,btn('raise'+n,'+'+1+' &nbsp; · &nbsp; '+stats.cost+' пепла',p.ash>=stats.cost))
    switch(id){
      case 'pause':
        menu.innerHTML=heading('Пепельный звон')+`<h2>Собор Безмолвия</h2>
        <p>${objective()}</p>
        <p>Три стража поклялись молчать, пока вода не скроет собор. Разрушьте их печати и верните голос колоколу.</p>
        <p><small>Золотая метка на компасе указывает путь к цели. У огня можно восстановить силы и потратить пепел.</small></p>
        ${buttons(resume,btn('sheet','Герой'),btn('help','Управление'),btn('options','Настройки'))}
        <details><summary>Сохранение</summary><p>${api.save()?'Достижения и снаряжение сохранены в этом браузере. После загрузки вы вернётесь к огню.':'Браузер заблокировал сохранение. Прогресс действует до закрытия страницы.'}</p>${btn('confirm','Начать заново')}</details>`
        break
      case 'help':
        menu.innerHTML=heading('Управление')+keymap+`<p><small>Щелчок по сцене привязывает камеру к мыши. Первая доля секунды блока парирует удар. Перекат защищает от ударной волны. Удерживайте атаку для серии ударов.</small></p>`+buttons(resume,back)
        break
      case 'options':
        menu.innerHTML=heading('Настройки')+
        row('Громкость',`<input type="range" aria-label="Громкость" id="volume" min="0" max="1" step=".01" value="${settings.volume}">`)+
        row('Чувствительность мыши',`<input type="range" aria-label="Чувствительность мыши" id="sensitivity" min="0.3" max="2.4" step=".05" value="${settings.sensitivity}">`)+
        row('Графика',btn('quality',['Быстрая','Сбалансированная','Высокая'][settings.quality]))+
        row('Встряска камеры',btn('shake',settings.shake?'Вкл.':'Выкл.'))+
        row('Полный экран',btn('full',document.fullscreenElement?'Выйти':'Развернуть'))+
        buttons(resume,back)
        break
      case 'camp':
        menu.innerHTML=heading('Огонь паломника')+`<h2>Уровень ${stats.level}</h2><p>Здоровье, дух и фляга восполнены. Стражи со сломанной печатью больше не восстанут.</p>`+
        action(0,'Сила','Урон меча &nbsp; '+stats.damage+' → '+(stats.damage+6))+
        action(1,'Стойкость','Здоровье &nbsp; '+stats.maxHp+' → '+(stats.maxHp+24))+
        action(2,'Воля','Звон +12 &nbsp; · &nbsp; Выносливость +15')+
        buttons(btn('resume','Отойти от огня'),btn('sheet','Герой'))
        break
      case 'sheet':menu.innerHTML=sheet(index);break
      case 'loot':{
        const r=relics[index]
        menu.innerHTML=heading('Найдена реликвия')+`<div class="description">${art(r.icon)}<h2>${r.name}</h2><p>${r.description}</p></div>`+buttons(resume,btn('sheet','Снаряжение'))
        break
      }
      case 'death':
        menu.innerHTML=`<div class="lost"><h1>Свет угас</h1></div>${strip}<p>Огонь зовёт вас обратно. Сломанные печати, реликвии и уровень останутся с вами.</p>
        <p><small>${p.drop?'На месте гибели можно вернуть пепел до следующей смерти. Оставлено '+p.drop.amount+'.':'Вы не потеряли пепел.'}</small></p>`+buttons(btn('revive','Вернуться к огню'))
        break
      case 'ending':menu.innerHTML=heading('Последний звон')+art(5)+`<p>Врата открылись. За порогом ждут души, чьи имена уже стёрлись с камня. Один удар в колокол отпустит их. Без звона они останутся охранять собор.</p>`+buttons(btn('ring','Ударить в колокол'),btn('keep','Сохранить тишину'),btn('resume','Отойти'))
        break
      case 'end':
        menu.innerHTML=heading(p.end===1?'Голос рассвета':'Обет тишины')+art(4)+`<p>${p.end===1?'Первый за сто лет удар разнёсся над водой. Души поднялись над собором, и заря озарила опустевший двор.':'Вы спрятали язык колокола под каменной плитой и заняли место последнего хранителя. Собор сохранит свои тайны.'}</p>
        <small>Уровень ${stats.level} &nbsp; · &nbsp; Найдено реликвий ${p.found.length} из 5 &nbsp; · &nbsp; Гибелей ${p.deaths}</small>`+buttons(btn('resume','Исследовать двор'),btn('cycle','Новый цикл +'))
        break
      case 'confirm':menu.innerHTML=heading('Начать заново?')+'<p>Снаряжение, пепел и весь прогресс текущей игры будут сброшены.</p>'+buttons(btn('pause','Отмена'),btn('reset','Начать заново'));break
    }
    menu.scrollTop=0
  }
  menu.addEventListener('input',e=>{settings[e.target.id]=+e.target.value; api.settingsChanged()})
  menu.addEventListener('click',e=>{
    const cmd=e.target.closest('button')?.dataset.action
    if(!cmd)return
    api.sound.start()
    api.sound.play('select')
    if(cmd==='resume')api.resume(true)
    else if(cmd.startsWith('inspect'))show('sheet',+cmd.slice(-1))
    else if(cmd.startsWith('raise')){api.levelUp(+cmd.slice(-1));show('camp')}
    else if(cmd==='quality'||cmd==='shake'){
      if(cmd==='quality')settings.quality=(settings.quality+1)%3
      else settings.shake=!settings.shake
      api.settingsChanged(cmd==='quality')
      show('options')
    }else if(cmd==='full'){
      const change=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.()
      change?.then(()=>show('options')).catch(()=>{})
    }
    else if(['reset','cycle','revive','keep','ring'].includes(cmd))api.choice(cmd)
    else show(cmd)
  })
  el('openMenu').onclick=()=>show('pause')
  const point=new Vector3()
  function project(p,dy=0){
    point.copy(p)
    point.y+=dy
    point.project(camera)
    return point.z<1 && point.z>0 && Math.max(Math.abs(point.x),Math.abs(point.y))<1.1
  }
  function position(node){
    node.style.left=(50+point.x*50)+'%'
    node.style.top=(50-point.y*50)+'%'
  }
  function damage(enemy,value){
    if(!project(enemy.root.position,enemy.size*1.78))return
    const node=document.createElement('span')
    node.className='damage'
    node.textContent=value
    position(node)
    el('targets').appendChild(node)
    setTimeout(()=>node.remove(),1100)
  }
  const bar=(id,value)=>el(id).style.transform='scaleX('+Math.max(0,Math.min(1,value))+')'
  let prev='',hint=''
  function refresh(dt,yaw,goal,lock,interaction){
    const text=objective()
    if(prev!==text)el('objective').innerHTML=prev=text
    bar('hp',hero.hp/stats.maxHp)
    el('hp').previousElementSibling.style.transform=el('hp').style.transform
    bar('mp',hero.mp/100)
    bar('sp',hero.sp/stats.maxSp)
    el('vial').firstChild.style.opacity=hero.flasks?1:.31
    el('bell').firstChild.style.opacity=hero.mp>=stats.costMp?1:.33
    el('qty').textContent=hero.flasks
    el('ashes').textContent=p.ash.toLocaleString('ru-RU')
    const unit=50/(pi*.385)
    for(let i=0;i<48;i++){
      const delta=angle(i*pi/24+yaw)
      pins[i].style.left=50+unit*delta+'%'
    }
    el('bearing').hidden=!goal
    if(goal){
      const theta=angle(Math.atan2(goal.x-hero.root.position.x,hero.root.position.z-goal.z)+yaw)
      el('bearing').style.left=Math.min(98,Math.max(2,50+unit*theta))+'%'
    }
    if(interaction?.name!==hint){
      hint=interaction?.name
      el('prompt').hidden=!hint
      if(hint)el('prompt').innerHTML='<kbd>E</kbd> '+hint
    }
    el('bossBox').hidden=true
    for(const enemy of foes){
      const target=enemy.tag
      const chosen=lock===enemy
      const show=enemy.active&&enemy.hp>0 && (chosen||enemy.alert)
      if(enemy.boss&&show){
        el('bossBox').hidden=false
        el('bossName').textContent=enemy.enraged?'Орвен, голос бездны':'Орвен, последний звонарь'
        bar('bossHp',enemy.hp/enemy.max)
      }
      target.hidden=!show || !project(enemy.root.position,enemy.size*2.15)
      if(!target.hidden){
        position(target)
        target.className='tag'+(chosen?' lock':'')+(enemy.action?.type==='attack'&&!enemy.action.hit?' lunge':'')
        target.firstChild.style.width=(enemy.hp/enemy.max*100)+'%'
      }
    }
    if((toast-=dt)<=0)el('toast').hidden=true
    if((legend-=dt)<=0)el('legend').hidden=true
  }
  return {show,refresh,notify,damage,get panel(){return panel},get index(){return active}}
}
