const express=require('express'),{DatabaseSync}=require('node:sqlite')
const {randomBytes,scryptSync,timingSafeEqual}=require('node:crypto')
const path=require('node:path')
const uid=()=>randomBytes(16).toString('hex')
const day=t=>new Date(t+8*3600000).toISOString().slice(0,10)
const instant=s=>Date.parse(s+':00+08:00')
const deadline=(now,start)=>Math.min(now+300000,start)
const canRefund=(now,start)=>start-now>=1800000
const overlap=(a,b,c,d)=>a<d&&c<b
const check=(v,msg,status=400)=>{if(!v)throw Object.assign(new Error(msg),{status})}
const seatsOK=a=>Array.isArray(a)&&a.length>=1&&a.length<=6&&new Set(a).size===a.length&&a.every(Number.isInteger)
const makeHash=(pw,salt)=>scryptSync(pw,salt,32)
function build(file=':memory:',clock=Date.now,managerPassword=process.env.MANAGER_PASSWORD || 'Zenless Zone Zero',seedDay=day(clock()+86400000)){
 const db=new DatabaseSync(file), app=express()
 const run=(q,...p)=>db.prepare(q).run(...p),get=(q,...p)=>db.prepare(q).get(...p),all=(q,...p)=>db.prepare(q).all(...p)
 function tx(f){
  db.exec('BEGIN IMMEDIATE')
  try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;')
 function user(name,pw,role='观众'){
  let salt=uid()
  return run('INSERT INTO users(name,salt,hash,role) VALUES(?,?,?,?)',name,salt,makeHash(pw,salt),role).lastInsertRowid
 }
 // 首次建库与旧版升级共用同一对预设账号。重启不重置密码或替换已有账号。
 function ensureManagers(){
  for(const name of ['Belle','Wise']){
   const existing=get('SELECT role FROM users WHERE name=?',name)
   if(!existing)user(name,managerPassword,'管理员')
   else if(existing.role!=='管理员')console.warn('预设管理员名称已被占用，保留原账号：',name)
  }
 }
 function create(movie,hall,start,price,id=0){
  let m=get('SELECT * FROM movies WHERE id=?',movie)
  check(m&&get('SELECT id FROM halls WHERE id=?',hall)&&Number.isSafeInteger(price)&&price>0&&price<=1000000&&Number.isFinite(start)&&start>clock(),'排片参数无效')
  let end=start+(m.duration+15)*60000
  let clash=all('SELECT * FROM screenings WHERE hall=? AND id<>?',hall,id).find(s=>overlap(start,end,s.start,s.end))
  check(!clash,'时段冲突，请避开已有场次及清场时间',409)
  if(id){
   check(get('SELECT id FROM screenings WHERE id=?',id)&&!get('SELECT id FROM orders WHERE show=?',id),'场次不存在或已有订单',409)
   run('DELETE FROM screening_seats WHERE show=?',id)
   run('UPDATE screenings SET movie=?,hall=?,start=?,end=?,price=? WHERE id=?',movie,hall,start,end,price,id)
  }else id=run('INSERT INTO screenings(movie,hall,start,end,price) VALUES(?,?,?,?,?)',movie,hall,start,end,price).lastInsertRowid
  run("INSERT INTO screening_seats(show,seat,state) SELECT ?,id,'可售' FROM seats WHERE hall=?",id,hall)
  return id
 }
 function movieSave({title,genre,duration,director,id=0}){
  check(typeof title==='string'&&title.trim()&&typeof genre==='string'&&genre.trim()&&typeof director==='string'&&director.trim()&&Number.isInteger(duration)&&duration>0&&duration<=600,'影片资料无效')
  const tags=[...new Set(genre.split(/[、,，\s]+/).filter(Boolean))]
  check(tags.length,'类型不能为空')
  if(id){
   check(get('SELECT * FROM movies WHERE id=?',id),'影片不存在')
   check(!get('SELECT id FROM screenings WHERE movie=?',id)||get('SELECT duration FROM movies WHERE id=?',id).duration===duration,'已排片的影片不可变更片长')
   run('UPDATE movies SET title=?,director=?,duration=? WHERE id=?',title,director,duration,id)
   run('DELETE FROM movie_genres WHERE movie=?',id)
  }else id=run('INSERT INTO movies(title,director,duration) VALUES(?,?,?)',title,director,duration).lastInsertRowid
  for(let g of tags){
   run('INSERT OR IGNORE INTO genres(name) VALUES(?)',g)
   run('INSERT INTO movie_genres SELECT ?,id FROM genres WHERE name=?',id,g)
  }
  return id
 }
 function expire(t){
  run("UPDATE orders SET state='已取消' WHERE state='待支付' AND untilTime<=?",t)
  run("UPDATE screening_seats SET state='可售',owner=NULL,untilTime=NULL WHERE state='已锁定' AND untilTime<=?",t)
 }
 function reserve(who,show,seats,t){
  check(seatsOK(seats),'同场限选 1～6 个不同座位')
  let s=get('SELECT * FROM screenings WHERE id=?',show)
  check(s&&s.start>t,'场次不可售')
  let id=uid(),until=deadline(t,s.start)
  run("INSERT INTO orders VALUES(?,?,?,?,?,?,?,NULL)",id,who,show,seats.length*s.price,'待支付',t,until)
  for(let seat of seats){
   check(run("UPDATE screening_seats SET state='已锁定',owner=?,untilTime=? WHERE show=? AND seat=? AND state='可售'",id,until,show,seat).changes===1,'座位冲突，请重新选择',409)
   run('INSERT INTO order_items(oid,show,seat,price) VALUES(?,?,?,?)',id,show,seat,s.price)
  }
  return {id,until,total:s.price*seats.length}
 }
 function finish(who,id,t,refund){
  let o=get('SELECT o.*,s.start FROM orders o JOIN screenings s ON s.id=o.show WHERE o.id=? AND o.user=?',id,who)
  check(o,'无此订单',404)
  if(refund&&o.state==='已退款')return get('SELECT * FROM refunds WHERE oid=?',id)
  if(!refund&&o.state==='已支付')return {id,state:o.state,tickets:all('SELECT t.id FROM tickets t JOIN order_items i ON i.id=t.item WHERE i.oid=?',id)}
  check(refund?o.state==='已支付'&&canRefund(t,o.start):o.state==='待支付'&&t<o.untilTime,refund?'不符合整单退票条件':'订单已失效',409)
  let items=all('SELECT * FROM order_items WHERE oid=?',id)
  check(items.length&&items.reduce((x,r)=>x+r.price,0)===o.total,'金额异常')
  for(let item of items){
   if(refund){
    check(run("UPDATE tickets SET valid=0 WHERE item=? AND valid=1",item.id).changes,'票券异常')
    check(run("UPDATE screening_seats SET state='可售',owner=NULL WHERE owner=? AND seat=? AND state='已售'",id,item.seat).changes,'归属异常')
   }else{
    check(run("UPDATE screening_seats SET state='已售',untilTime=NULL WHERE owner=? AND seat=? AND state='已锁定'",id,item.seat).changes,'锁定已失效')
    run('INSERT INTO tickets VALUES(?,?,?,1)',uid(),item.id,t)
   }
  }
  if(refund){
   run('INSERT INTO refunds VALUES(?,?,?,?)',uid(),id,o.total,t)
   run("UPDATE orders SET state='已退款' WHERE id=?",id)
   return get('SELECT * FROM refunds WHERE oid=?',id)
  }
  run("UPDATE orders SET state='已支付',paid=? WHERE id=?",t,id)
  return {id,state:'已支付',tickets:all('SELECT t.id FROM tickets t JOIN order_items i ON i.id=t.item WHERE i.oid=?',id)}
 }
 if(!get("SELECT name FROM sqlite_master WHERE name='users'"))tx(()=>{
  db.exec(require('fs').readFileSync(path.join(__dirname,'../../database/schema.sql'),'utf8'))
  ensureManagers()
  const guest=user('预置观众',uid())
  run("INSERT INTO cinemas VALUES(1,'FRAME 24 光帧影院','六分街')")
  ;['激光厅','IMAX 激光厅','杜比厅','VIP 厅'].forEach((v,k)=>{
   let h=k+1;run('INSERT INTO halls VALUES(?,1,?)',h,h+' 号'+v)
   for(let j=0;j<[80,70,60,30][k];j++)run('INSERT INTO seats VALUES(?,?,?)',h*100+j+1,h,String.fromCharCode(65+Math.floor(j/10))+String(j%10+1).padStart(2,'0'))
  })
  ;[['霓虹回声','科幻 悬疑',128,'陈未'],['午夜放映室','惊悚 悬疑',112,'林砚'],['夏日过载','动画 青春',104,'周野'],['空白帧','剧情 文艺',96,'许默']].forEach(([title,genre,duration,director])=>movieSave({title,genre,duration,director}))
  for(let j=0;j<3;j++)for(let k=0;k<4;k++){
   let h=[[2,3,1,4],[1,2,3,4],[4,1,2,3]][j][k],price=[[59,52,38,85],[49,62,48,95],[89,42,58,35]][j][k]
   create(k+1,h,instant(seedDay+'T'+['19:30','22:00','14:00','16:30'][k])+j*86400000,price*100)
  }
  for(let seats of [[201,203,205,207,210],[212,214,218,219,220]])finish(guest,reserve(guest,1,seats,clock()).id,clock(),false)
 })
 else tx(()=>{
  // 保留旧用户 ID、密码、会话和历史订单，不重复导入排片。
  run("UPDATE users SET role='管理员' WHERE role='店长'")
  run("UPDATE users SET role='观众' WHERE role='顾客'")
  ensureManagers()
 })
 app.use(express.json({limit:'20kb'}))
 app.use(express.static(path.join(__dirname,'../frontend')))
 // Public artwork only. Keep the live database and SQL files outside static roots.
 app.get('/zzz-bg.png', (req,res) => res.sendFile(path.resolve(__dirname,'../../preview/assets/zzz-bg.png')))
 app.get('/tapes/movies.json', (req,res) => res.sendFile(path.resolve(__dirname,'../../database/seed/movies.json')))
 app.use('/tapes/posters', express.static(path.resolve(__dirname,'../../database/seed/posters'), {index:false}))
 const movies=()=>all("SELECT m.*,group_concat(g.name,'、') genre FROM movies m JOIN movie_genres x ON x.movie=m.id JOIN genres g ON g.id=x.genre GROUP BY m.id")
 app.post('/api/:action',(req,res,next)=>{
  try{
   const b=req.body||{},a=req.params.action,token=req.get('X-Session')||'',t=clock()
   tx(()=>expire(t))
   const u=get('SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?',token,t)
   const result=tx(()=>{
    const now=clock();expire(now)
    if(['login','register'].includes(a)){
     const name=String(b.name||'').trim(),pw=b.password
     check(name.length>0&&name.length<=32&&typeof pw==='string'&&pw.length>=6&&pw.length<=128,'用户名 1～32 字，密码 6～128 字')
     const role=b.role
     check(role===undefined||role==='观众'||role==='管理员','请选择观众或管理员身份')
     let row=get('SELECT * FROM users WHERE name=?',name)
     if(a==='register'){
      check(!row,'用户名已存在',409)
      const id=user(name,pw,role)
      row=get('SELECT id,role FROM users WHERE id=?',id)
     }else{
      check(row&&timingSafeEqual(row.hash,makeHash(pw,row.salt)),'用户名或密码错误',401)
      if(role!==undefined && role!==row.role){
       throw Object.assign(new Error('该账号为'+row.role+'身份，请切换到'+row.role+'登录'),{status:403})
      }
     }
     const key=uid();run('INSERT INTO sessions VALUES(?,?,?)',key,row.id,now+86400000)
     return {token:key,name,role:row.role}
    }
    if(a==='logout'){run('DELETE FROM sessions WHERE token=?',token);return {}}
    if(a==='list'){
     const lo=b.min??0,hi=b.max??1000001
     check(Number.isSafeInteger(lo)&&lo>=0&&Number.isSafeInteger(hi)&&lo<hi,'票价范围无效')
     const ms=movies()
     const shows=all("SELECT s.*,h.name hallName,sum(ss.state='可售') remaining,sum(ss.state='已售') sold,sum(ss.state='已锁定') locked,count(*) capacity FROM screenings s JOIN halls h ON s.hall=h.id JOIN screening_seats ss ON ss.show=s.id GROUP BY s.id ORDER BY s.start,s.id").filter(s=>s.start>now&&s.price>=lo&&s.price<hi&&(!b.date||day(s.start)===b.date)&&(!b.hall||s.hall===b.hall)&&(!b.genre||ms.find(m=>m.id===s.movie).genre.split('、').includes(b.genre)))
     return {shows,movies:ms,halls:all('SELECT * FROM halls'),user:u,now}
    }
    if(a==='map')return all('SELECT v.seat,x.label,v.state FROM screening_seats v JOIN seats x ON x.id=v.seat WHERE v.show=? ORDER BY v.seat',b.show)
    check(u,'请先登录',401)
    if(a==='reserve')return reserve(u.id,b.show,b.seats,now)
    if(a==='pay'||a==='refund')return finish(u.id,b.id,now,a==='refund')
    if(a==='orders')return all('SELECT o.*,m.title,s.start,h.name hallName FROM orders o JOIN screenings s ON s.id=o.show JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall WHERE o.user=? ORDER BY created DESC',u.id).map(o=>({...o,items:all('SELECT s.label,i.price,t.id ticket,t.valid FROM order_items i JOIN seats s ON s.id=i.seat LEFT JOIN tickets t ON t.item=i.id WHERE i.oid=?',o.id),refund:get('SELECT * FROM refunds WHERE oid=?',o.id)}))
    check(u.role==='管理员','仅限管理员操作',403)
    if(a==='movie')return {id:movieSave(b)}
    if(a==='schedule')return {id:create(b.movie,b.hall,instant(b.start),b.price,b.id)}
    if(a==='stats')return all("SELECT s.id,s.start,m.title,h.name hallName,sum(ss.state='已售') sold,sum(ss.state='已锁定') locked,sum(ss.state='已售')*s.price revenue FROM screenings s JOIN screening_seats ss ON ss.show=s.id JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall GROUP BY s.id ORDER BY s.start")
    check(false,'无此操作',404)
   })
   res.json(result)
  }catch(e){next(e)}
 })
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.status?err.message:'请求失败，请核对输入'}))
 const job=setInterval(()=>tx(()=>expire(clock())),15000);job.unref()
 return {app,db,close(){clearInterval(job);db.close()}}
}
module.exports={build,day,instant,deadline,canRefund,overlap,seatsOK}
if(require.main===module){
 const file=path.join(__dirname,'../../database/cinema.sqlite')
 const {app}=build(file)
 app.listen(3024,'127.0.0.1',()=>console.log('http://127.0.0.1:3024'))
}
