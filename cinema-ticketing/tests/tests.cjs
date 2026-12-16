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
const ctx=build(':memory:',()=>t,pass,'2026-12-21')
const server=ctx.app.listen(0,'127.0.0.1',async()=>{
 try{
 const api=async(a,b={},token='',status=200)=>{
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+a,{method:'POST',headers:{'Content-Type':'application/json','X-Session':token},body:JSON.stringify(b)})
 const v=await r.json();if(status)assert.equal(r.status,status,a+JSON.stringify(v));if(Array.isArray(v)){v.code=r.status;return v}return {...v,code:r.status}
 }
 const reg=name=>api('register',{name,password:pass})
 const A=(await reg('甲')).token,B=(await reg('乙')).token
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
 const manager=(await api('login',{name:'店长',password:pass})).token
 let sched={movie:1,hall:2,price:5900,start:'2026-12-21T21:40'}
 await api('schedule',sched,manager,409)
 let added=await api('schedule',{...sched,start:'2026-12-21T21:53'},manager)
 ok(added.id===21,'排片冲突及清场临界点')
 await api('schedule',{...sched,start:'2026-12-21T15:00',id:1},manager,409)
 const admin=(await api('login',{name:'管理员',password:pass})).token
 await api('movie',{title:'试映',genre:'剧情',duration:90,director:'课程组'},manager,403)
 let f=await api('movie',{title:'试映',genre:'剧情',duration:90,director:'课程组'},admin)
 ok(f.id===43,'已有订单禁改场次，店长禁改影片库，管理员新增影片')
 await api('cinema',{name:'二号店'},manager,403)
 let c=await api('cinema',{name:'光帧二号店',address:'测试路 2 号'},admin)
 await api('hall',{cinema:c.id,name:'测试厅',capacity:12},manager,403)
 let h=await api('hall',{cinema:c.id,name:'测试厅',capacity:12},admin)
 let extra=await api('schedule',{movie:1,hall:h.id,price:4500,start:'2026-12-21T10:00'},admin)
 let extraMap=await api('map',{show:extra.id})
 ok(c.id===2&&h.id===5&&extraMap.length===12&&extraMap[0].label==='A01','平台管理员新增影院影厅并生成座位')
 let allOrders=await api('allorders',{},admin)
 await api('allorders',{},manager,403)
 ok(allOrders.length>=5&&['甲','乙','预置观众'].every(n=>allOrders.some(o=>o.userName===n)),'管理员跨用户查看全部订单，店长越权被拒')
 t=start-1800000
 let r=await api('refund',o,A)
 ok(r.total===11800&&r.id===(await api('refund',o,A)).id&&await left()===59,'开场前30分钟原额退回且不重复退款')
 t+=1000
 await api('refund',b,B,409);ok(await left()===59,'不足30分钟拒退')
 let z=await order([226]);ok(z.id!==o.id&&await left()===58,'退票后重新锁座')
 await api('logout',{},A);await api('orders',{},A,401);ok(true,'退出使会话失效')
 ok(ctx.db.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&!ctx.db.prepare('PRAGMA foreign_key_check').all().length,'数据库完整性与外键')
 console.log(n+' / '+n+' passed')
 }catch(e){console.error(e);process.exitCode=1}finally{server.close();ctx.close()}
})
