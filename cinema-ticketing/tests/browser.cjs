const {build,instant}=require('../src/backend/server.cjs'),{chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const pass=require('node:crypto').randomBytes(8).toString('hex')
const ctx=build(':memory:',()=>instant('2026-12-20T19:30'),pass,'2026-12-21')
const server=ctx.app.listen(0,'127.0.0.1',async()=>{
let b
try{
const fs=require('node:fs'),screensDir=path.join(__dirname,'screens');fs.mkdirSync(screensDir,{recursive:true})
b=await chromium.launch({channel:'chrome',headless:true})
const p=await b.newPage({viewport:{width:1140,height:710},deviceScaleFactor:2})
console.log('Chrome',b.version())
p.setDefaultTimeout(4500)
let errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept())
const click=s=>p.locator(s).first().click(),see=s=>p.getByText(s,{exact:false}).first().waitFor(),shot=async i=>{await p.screenshot({path:path.join(screensDir,i+'.png'),fullPage:true});console.log('截图',i)}
const chip=async(k,v)=>{const s='[data-filter="'+k+'"][data-value="'+v+'"]';await click(s);await p.waitForSelector(s+'.is-active')}
await p.goto('http://127.0.0.1:'+server.address().port)
await see('霓虹回声');await shot(1)
await click('#headerAction [data-act=login]');await p.fill('[name=name]','六分街观众');await p.fill('[name=password]',pass);await click('[value=register]')
await see('六分街观众');await chip('genre','悬疑');await chip('date','2026-12-21');await chip('hall','2');await chip('price','5000,8000')
await p.waitForFunction(()=>document.querySelectorAll('#movieGrid .movie-card').length===1)
await click('#movieGrid [data-show="1"]');await see('余票 60 / 70')
await click('[aria-label=C06]');await click('[aria-label=C07]');await see('¥118');await shot(2)
await click('[data-act=buy]');await see('待支付');await click('[data-pay]');await see('已支付');await see('有效票')
await click('#siteNav [data-nav=movies]');await click('#movieGrid [data-show="1"]');await see('余票 58 / 70')
await click('#siteNav [data-nav=orders]');await click('[data-refund]');await see('已原额退回');await shot(3)
await click('#siteNav [data-nav=movies]');await click('#movieGrid [data-show="1"]');await see('余票 60 / 70')
console.log('PASS 顾客注册、四条件检索、选座、支付、退票、余票 60→58→60')
await click('#headerAction [data-act=logout]');await click('#headerAction [data-act=login]');await p.fill('[name=name]','店长');await p.fill('[name=password]',pass);await click('[value=login]')
await click('#siteNav [data-nav=admin]');await see('本影院排片与场次统计');await shot(4)
assert.equal(await p.locator('#scheduleTbody tr').count(),20)
await p.selectOption('#schedule [name=hall]','2');await p.selectOption('#schedule [name=date]','2026-12-21');await p.selectOption('#schedule [name=time]','21:30');await p.fill('#schedule [name=price]','59');await click('#schedule button[type=submit]');await see('时段冲突')
console.log('PASS 店长查看 20 场统计，21:30 冲突排片被拒')
assert.deepEqual(errors,[]);console.log('PASS 无未处理的页面异常')
}catch(e){console.error(e);process.exitCode=1}finally{if(b)await b.close();server.close();ctx.close()}
})
