import {chromium} from 'playwright'
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']})
try{
const page=await browser.newPage({viewport:{width:1440,height:900}})
page.on('console',m=>{ if(m.type()!=='debug') console.log(m.text().slice(0,4000)) })
page.on('pageerror',e=>console.log(e.stack))
await page.goto('http://127.0.0.1:5186')
await page.locator('.ready').waitFor({timeout:26000}).catch(()=>{})
await page.waitForTimeout(1100)
console.log(await page.evaluate(()=>[document.getElementById('status').textContent,performance.now(),document.body.className]))
await page.screenshot({path:'/tmp/vesper.jpg',quality:94})
const fps=await page.evaluate(async()=>{let t=performance.now();for(let i=0;i<15;i++)await new Promise(r=>requestAnimationFrame(r));return (15000/(performance.now()-t)).toFixed(1)})
console.log('fps',fps)
}finally{await browser.close()}
