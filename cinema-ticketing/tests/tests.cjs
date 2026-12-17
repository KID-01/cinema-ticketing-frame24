const assert=require('node:assert/strict')
const {build,day,instant,deadline,canRefund,overlap,seatsOK}=require('../src/backend/server.cjs')
const start=instant('2026-12-21T19:30')
let t=start-86400000,n=0
function ok(v,title){assert.ok(v,title);console.log('PASS',++n,title)}
ok(day(start)==='2026-12-21'&&day(instant('2026-12-21T00:00')-1)==='2026-12-20','日期跨日')
ok(deadline(t,start)===t+300000&&deadline(start-60000,start)===start,'常规与临场支付期限')
ok(canRefund(start-1800000,start)&&!canRefund(start-1799000,start),'退票边界')
ok(overlap(0,143,142,200)&&!overlap(0,143,143,200),'排片相邻与重叠')
ok(seatsOK([1])&&seatsOK([1,2,3,4,5,6])&&!seatsOK([])&&!seatsOK([1,1])&&!seatsOK([1,2,3,4,5,6,7]),'限购及重复座号')
const pass=require('node:crypto').randomBytes(8).toString('hex')
// 使用确定的默认演示环境，独立覆盖环境变量分支。
const demoPassword='Zenless Zone Zero'
delete process.env.MANAGER_PASSWORD
const ctx=build(':memory:',()=>t)

const server=ctx.app.listen(0,'127.0.0.1',async()=>{
 try{
 const api=async(a,b={},token='',status=200)=>{
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+a,{method:'POST',headers:{'Content-Type':'application/json','X-Session':token},body:JSON.stringify(b)})
 const v=await r.json();if(status)assert.equal(r.status,status,a+JSON.stringify(v));return Array.isArray(v) ? v : {...v,code:r.status}
 }
 const viewer=await api('register',{name:'甲',password:pass,role:'观众'})
 const fallback=await api('register',{name:'乙',password:pass})
 const A=viewer.token,B=fallback.token
 ok(viewer.role==='观众'&&fallback.role==='观众'&&(await api('list',{},A)).user.role==='观众','显式与默认观众注册，返回已登录会话')
 const newAdmin=await api('register',{name:'放映员',password:pass,role:'管理员'})
 ok(newAdmin.role==='管理员'&&(await api('stats',{},newAdmin.token)).length===12,'管理员注册并直接查询 12 个场次')
 await api('logout',{},newAdmin.token)
 const signed=await api('login',{name:'放映员',password:pass,role:'管理员'})
 ok(signed.role==='管理员'&&(await api('list',{},signed.token)).user.role==='管理员','新管理员重新登录，角色持久化')
 const sessionCount=()=>ctx.db.prepare('SELECT COUNT(*) n FROM sessions').get().n
 const before=sessionCount()
 for(const role of ['店长','',null,false,[]]){
  await api('register',{name:'未创建',password:pass,role},'',400)
  await api('login',{name:'甲',password:pass,role},'',400)
 }
 ok(!ctx.db.prepare("SELECT id FROM users WHERE name='未创建'").get(),'非法角色返回 400，不写入用户')
 const wrongAdmin=await api('login',{name:'Belle',password:demoPassword,role:'观众'},'',403)
 const wrongViewer=await api('login',{name:'甲',password:pass,role:'管理员'},'',403)
 const wrongPw=await api('login',{name:'Belle',password:'not-valid',role:'观众'},'',401)
 ok(wrongAdmin.error.includes('切换到管理员登录')&&wrongViewer.error.includes('切换到观众登录')&&wrongPw.error==='用户名或密码错误'&&sessionCount()===before,'先验密码再核对角色，错选身份不签发会话')
 ok((await api('login',{name:'甲',password:pass})).role==='观众','兼容省略登录角色的请求')
 for(const action of ['movie','schedule','stats']){
  await api(action,{role:'管理员'},B,403)
 }
 ok(true,'观众无权维护影片、排片或查询统计')
 const managers=[]
 for(const name of ['Belle','Wise']){
  const user=await api('login',{name,password:demoPassword,role:'管理员'})
  const stats=await api('stats',{},user.token)
  const first=stats.find(row=>row.id===1)
  ok(user.role==='管理员'&&stats.length===12&&first.sold===10&&first.revenue===59000,name+' 默认凭据、管理员身份和初始销售统计')
  managers.push(user.token)
 }
 const order=(seats,token=A,status=200)=>api('reserve',{show:1,seats},token,status)
 const left=async()=> (await api('list')).shows.find(s=>s.id===1).remaining
 await api('register',{name:'甲',password:pass},'',409);await api('login',{name:'乙',password:'wrongpass'},'',401)
 ok(A&&B,'注册、重名与错误密码')
 await api('reserve',{show:1,seats:[226]},'',401);await api('stats',{},A,403);ok(true,'访客下单与越权统计被拒')
 const q=await api('list',{genre:'悬疑',hall:2,date:'2026-12-21',min:5000,max:8000})
 ok(q.shows.length===1&&q.shows[0].id===1&&q.shows[0].remaining===60,'四条件筛选与初始余票')
 await api('list',{min:5000,max:3000},'',400)
 ok(!(await api('list',{genre:'动画',hall:2,date:'2026-12-21'})).shows.length,'非法价格与空结果')
 await order([226,226],A,400);await order([221,222,223,224,225,226,227],A,400);await order([101],A,409)
 ok(await left()===60,'重复、超限、跨厅座位不占库存')
 const o=await order([226,227])
 ok(o.total===11800&&await left()===58,'双座订单合计及锁座')
 await order([228,226],B,409)
 ok(await left()===58&&(await api('map',{show:1}))[27].state==='可售','冲突整单回滚')
 let paid=await api('pay',o,A)
 ok(paid.tickets.length===2&&await left()===58&&JSON.stringify(paid.tickets)===JSON.stringify((await api('pay',o,A)).tickets),'支付及重复支付')
 await api('refund',o,B,404);ok(await left()===58,'他人不可退款')
 let parallel=await Promise.all([order([229],A,0),order([229],B,0)])
 ok(parallel.map(x=>x.code).sort().join()==='200,409'&&await left()===57,'两个并发 HTTP 请求竞争 C09')
 t+=300000
 await api('pay',parallel.find(x=>x.code===200),parallel[0].code===200?A:B,409)
 ok(await left()===58,'恰满五分钟取消并释放')
 let b=await order([228],B);await api('pay',b,B)
 const [manager,wise]=managers
 let sched={movie:1,hall:2,price:5900,start:'2026-12-21T21:40'}
 for(const token of managers){
  const conflict=await api('schedule',sched,token,409)
  assert.match(conflict.error,/时段冲突/)
  const stats=await api('stats',{},token)
  assert.equal(stats.find(x=>x.id===1).sold,13)
 }
 ok(true,'Belle 和 Wise 均可看售票变化，冲突排片均被拒绝')
 let added=await api('schedule',{...sched,start:'2026-12-21T21:53'},wise)
 ok(added.id===13,'排片冲突及清场临界点')
 await api('schedule',{...sched,start:'2026-12-21T15:00',id:1},manager,409)
 let f=await api('movie',{title:'试映',genre:'剧情',duration:90,director:'课程组'},manager)
 ok(f.id===5,'已有订单禁改场次，新增影片')
 t=start-1800000
 let r=await api('refund',o,A)
 ok(r.total===11800&&r.id===(await api('refund',o,A)).id&&await left()===59,'开场前30分钟原额退回且不重复退款')
 t+=1000
 await api('refund',b,B,409);ok(await left()===59,'不足30分钟拒退')
 let z=await order([226]);ok(z.id!==o.id&&await left()===58,'退票后重新锁座')
 await api('logout',{},A);await api('orders',{},A,401);ok(true,'退出使会话失效')
 ok(ctx.db.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&!ctx.db.prepare('PRAGMA foreign_key_check').all().length,'数据库完整性与外键')
 // 在独立临时库模拟升级，验证覆盖密码、旧角色和业务数据均不会被重复初始化。
 const fs=require('node:fs'),path=require('node:path')
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'frame24-test-'))
 const file=path.join(dir,'legacy.sqlite')
 const legacy=new (require('node:sqlite').DatabaseSync)(file)
 legacy.exec(fs.readFileSync(path.join(__dirname,'../database/schema.sql'),'utf8')
   .replace(/role TEXT NOT NULL DEFAULT '观众' CHECK\(role IN \('观众','管理员'\)\)/,'role TEXT'))
 legacy.exec("INSERT INTO users(id,name,role) VALUES(1,'老用户','顾客'),(2,'店长','店长');INSERT INTO cinemas VALUES(9,'原影院','六分街')")
 legacy.close()
 process.env.MANAGER_PASSWORD=pass
 let upgraded
 try {
  for(let i=0;i<2;i++){
   upgraded=build(file,()=>t)
   const db=upgraded.db
   const accounts=db.prepare('SELECT id,name,role,salt,hash FROM users ORDER BY id').all()
   assert.deepEqual(accounts.map(r=>r.role),['观众','管理员','管理员','管理员'])
   assert.deepEqual(accounts.map(r=>r.name),['老用户','店长','Belle','Wise'])
   assert.equal(db.prepare('SELECT id FROM cinemas').get().id,9)
   for(const r of accounts.slice(2))assert.deepEqual(Buffer.from(r.hash),require('node:crypto').scryptSync(pass,r.salt,32))
   upgraded.close()
   upgraded=null
   delete process.env.MANAGER_PASSWORD
  }
  ok(true,'旧库角色升级、预设账号环境变量覆盖与重启幂等')
 } finally {
  delete process.env.MANAGER_PASSWORD
  upgraded?.close()
  fs.unlinkSync(file)
  fs.rmdirSync(dir)
 }
 console.log(n+' / '+n+' passed')
 }catch(e){console.error(e);process.exitCode=1}finally{server.close();ctx.close()}
})
