const express=require('express'),{DatabaseSync}=require('node:sqlite')
const {randomBytes,scryptSync,timingSafeEqual}=require('node:crypto')
const path=require('node:path')
const ROLES={CUSTOMER:'顾客',MANAGER:'影院店长',ADMIN:'平台管理员'},DEMO_PASSWORD='Frame24@2026'
const uid=()=>randomBytes(16).toString('hex')
const day=t=>new Date(t+8*3600000).toISOString().slice(0,10)
const instant=s=>Date.parse(s+':00+08:00')
const deadline=(now,start)=>Math.min(now+300000,start)
const canRefund=(now,start)=>start-now>=1800000
const overlap=(a,b,c,d)=>a<d&&c<b
const check=(v,msg,status=400)=>{if(!v)throw Object.assign(new Error(msg),{status})}
const seatsOK=a=>Array.isArray(a)&&a.length>=1&&a.length<=6&&new Set(a).size===a.length&&a.every(Number.isInteger)
const makeHash=(pw,salt)=>scryptSync(pw,salt,32)
function build(file=':memory:',clock=Date.now,managerPassword=DEMO_PASSWORD,seedDay=day(clock()+86400000),adminPassword=managerPassword){
 const db=new DatabaseSync(file), app=express()
 const run=(q,...p)=>db.prepare(q).run(...p),get=(q,...p)=>db.prepare(q).get(...p),all=(q,...p)=>db.prepare(q).all(...p)
 function tx(f){
  db.exec('BEGIN IMMEDIATE')
  try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;')
 if(get("SELECT name FROM sqlite_master WHERE name='movies'")&&!all('PRAGMA table_info(movies)').some(c=>c.name==='status'))run("ALTER TABLE movies ADD COLUMN status TEXT NOT NULL DEFAULT '在映'")
 function user(name,pw,role=ROLES.CUSTOMER){
  let salt=uid()
  return run('INSERT INTO users(name,salt,hash,role) VALUES(?,?,?,?)',name,salt,makeHash(pw,salt),role).lastInsertRowid
 }
 function create(movie,hall,start,price,id=0){
  let m=get('SELECT * FROM movies WHERE id=?',movie)
  check(m&&get('SELECT id FROM halls WHERE id=?',hall)&&Number.isSafeInteger(price)&&price>0&&price<=1000000&&Number.isFinite(start)&&start>clock(),'排片参数无效')
  check(m.status!=='已下映','影片已下映，不可排片',409)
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
 function movieSave({title,genre,duration,director='',intro,poster,id=0}){
  const dir=typeof director==='string'?director.trim():''
  const syn=intro===undefined?null:(typeof intro==='string'?intro.trim():'')
  const pic=typeof poster==='string'?poster.trim():null
  check(pic===null||pic===''||(/^(\/(?!\/)|https?:\/\/)[^\s"'<>]*$/i.test(pic)&&pic.length<=300),'封面地址需以 / 或 http(s):// 开头')
  check(typeof title==='string'&&title.trim()&&typeof genre==='string'&&genre.trim()&&dir.length<=40&&Number.isInteger(duration)&&duration>0&&duration<=600&&(syn===null||syn.length<=500),'影片资料无效')
  const tags=[...new Set(genre.split(/[、,，\s]+/).filter(Boolean))]
  check(tags.length,'类型不能为空')
  if(id){
   check(get('SELECT * FROM movies WHERE id=?',id),'影片不存在')
   check(!get('SELECT id FROM screenings WHERE movie=?',id)||get('SELECT duration FROM movies WHERE id=?',id).duration===duration,'已排片的影片不可变更片长')
   if(pic===null)run('UPDATE movies SET title=?,director=?,duration=?,intro=COALESCE(?,intro) WHERE id=?',title.trim(),dir,duration,syn,id)
   else run('UPDATE movies SET title=?,director=?,duration=?,intro=COALESCE(?,intro),poster=? WHERE id=?',title.trim(),dir,duration,syn,pic,id)
   run('DELETE FROM movie_genres WHERE movie=?',id)
  }else id=run('INSERT INTO movies(title,director,duration,intro,poster) VALUES(?,?,?,?,?)',title.trim(),dir,duration,syn||'',pic||'').lastInsertRowid
  for(let g of tags){
   run('INSERT OR IGNORE INTO genres(name) VALUES(?)',g)
   run('INSERT INTO movie_genres SELECT ?,id FROM genres WHERE name=?',id,g)
  }
  return id
 }
 function cinemaSave({name,address='',id=0}){
  const n=String(name||'').trim(),a=String(address||'').trim()
  check(n&&n.length<=40&&a.length<=100,'影院名称或地址无效')
  check(!get('SELECT id FROM cinemas WHERE name=? AND id<>?',n,id),'影院名称已存在',409)
  if(id){
   check(get('SELECT id FROM cinemas WHERE id=?',id),'影院不存在')
   run('UPDATE cinemas SET name=?,address=? WHERE id=?',n,a,id)
  }else id=run('INSERT INTO cinemas(name,address) VALUES(?,?)',n,a).lastInsertRowid
  return id
 }
 function hallSave({name,cinema,capacity,id=0}){
  const n=String(name||'').trim()
  check(n&&n.length<=40,'影厅名称无效')
  if(id){
   const h=get('SELECT * FROM halls WHERE id=?',id)
   check(h&&h.cinema===cinema,'影厅不存在或不可变更所属影院')
   check(!get('SELECT id FROM halls WHERE cinema=? AND name=? AND id<>?',cinema,n,id),'该影院已有同名影厅',409)
   run('UPDATE halls SET name=? WHERE id=?',n,id)
   return id
  }
  check(get('SELECT id FROM cinemas WHERE id=?',cinema),'影院不存在')
  check(!get('SELECT id FROM halls WHERE cinema=? AND name=?',cinema,n),'该影院已有同名影厅',409)
  check(Number.isInteger(capacity)&&capacity>=1&&capacity<=260,'座位数需为 1～260 的整数')
  id=run('INSERT INTO halls(cinema,name) VALUES(?,?)',cinema,n).lastInsertRowid
  for(let j=0;j<capacity;j++)run('INSERT INTO seats(hall,label) VALUES(?,?)',id,String.fromCharCode(65+Math.floor(j/10))+String(j%10+1).padStart(2,'0'))
  return id
 }
 function scheduleDelete(id){
  const s=get('SELECT * FROM screenings WHERE id=?',id)
  check(s,'场次不存在',404)
  check(s.start>clock(),'已开场或已结束的场次不可删除',409)
  check(!get('SELECT id FROM orders WHERE show=? LIMIT 1',id),'该场次已有订单记录，不可删除',409)
  run('DELETE FROM screening_seats WHERE show=?',id)
  run('DELETE FROM screenings WHERE id=?',id)
  return {id}
 }
 function movieStatus({id,status}){
  check(['在映','已下映'].includes(status),'影片状态无效')
  const m=get('SELECT * FROM movies WHERE id=?',id)
  check(m,'影片不存在',404)
  let removed=0
  if(status==='已下映'){
   for(const s of all('SELECT id FROM screenings WHERE movie=? AND start>?',id,clock())){
    if(!get('SELECT id FROM orders WHERE show=? LIMIT 1',s.id)){
     run('DELETE FROM screening_seats WHERE show=?',s.id)
     run('DELETE FROM screenings WHERE id=?',s.id)
     removed++
    }
   }
  }
  run('UPDATE movies SET status=? WHERE id=?',status,id)
  return {id,status,removed}
 }
 function movieDelete(id){
  check(get('SELECT id FROM movies WHERE id=?',id),'影片不存在',404)
  check(!get('SELECT id FROM screenings WHERE movie=? LIMIT 1',id),'该影片仍存在场次记录，请先下映或删除排片',409)
  run('DELETE FROM movie_genres WHERE movie=?',id)
  run('DELETE FROM movies WHERE id=?',id)
  return {id}
 }
 function cinemaDelete(id){
  check(get('SELECT id FROM cinemas WHERE id=?',id),'影院不存在',404)
  check(!get('SELECT id FROM halls WHERE cinema=? LIMIT 1',id),'该影院下仍有影厅，请先删除影厅',409)
  run('DELETE FROM cinemas WHERE id=?',id)
  return {id}
 }
 function hallDelete(id){
  check(get('SELECT id FROM halls WHERE id=?',id),'影厅不存在',404)
  check(!get('SELECT id FROM screenings WHERE hall=? LIMIT 1',id),'该影厅仍存在场次记录，不可删除',409)
  run('DELETE FROM seats WHERE hall=?',id)
  run('DELETE FROM halls WHERE id=?',id)
  return {id}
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
  user('店长',managerPassword,ROLES.MANAGER)
  user('管理员',adminPassword,ROLES.ADMIN)
  const guest=user('预置观众',uid())
  run("INSERT INTO cinemas VALUES(1,'FRAME 24 光帧影院','六分街')")
  ;['激光厅','IMAX 激光厅','杜比厅','VIP 厅'].forEach((v,k)=>{
   let h=k+1;run('INSERT INTO halls VALUES(?,1,?)',h,h+' 号'+v)
   for(let j=0;j<[80,70,60,30][k];j++)run('INSERT INTO seats VALUES(?,?,?)',h*100+j+1,h,String.fromCharCode(65+Math.floor(j/10))+String(j%10+1).padStart(2,'0'))
  })
  ;[['霓虹回声','科幻 悬疑',128,'陈未','暴雨后的霓虹街区，一段被噪声吞没的录音反复回响。年轻的声音修复师循着失真的回声，追查一场从未被记录的城市失踪案。'],['午夜放映室','惊悚 悬疑',112,'林砚','午夜零点，老影院最后一台胶片机自动转动，银幕上放映的却是观众从未拍过的明天。'],['夏日过载','动画 青春',104,'周野','盛夏热浪与失控的引擎声交织，一群少年在海边公路展开一场没有终点的竞速。'],['空白帧','剧情 文艺',96,'许默','一帧被故意留白的胶片，藏着剪辑师未完成的最后作品，也牵出被删去的记忆。']].forEach(([title,genre,duration,director,intro])=>movieSave({title,genre,duration,director,intro}))
  const seedMovies=JSON.parse(require('fs').readFileSync(path.join(__dirname,'../../database/seed/movies.json'),'utf8')).movies,importedId={}
  for(const m of seedMovies)importedId[m.id]=movieSave({title:m.title,genre:m.genre,duration:90,director:'',intro:m.synopsis||'',poster:'/'+m.poster})
  for(let j=0;j<3;j++)for(let k=0;k<4;k++){
   let h=[[2,3,1,4],[1,2,3,4],[4,1,2,3]][j][k],price=[[59,52,38,85],[49,62,48,95],[89,42,58,35]][j][k]
   create(k+1,h,instant(seedDay+'T'+['19:30','22:00','14:00','16:30'][k])+j*86400000,price*100)
  }
  ;[[642,1,0,'10:00',4200],[641,3,0,'10:00',4500],[628,4,0,'10:00',3800],[625,2,0,'10:00',4600],[624,2,1,'10:00',5200],[623,3,1,'10:00',4800],[621,3,2,'10:00',4900],[588,4,1,'10:00',4000]].forEach(([id,hall,dayOff,time,price])=>create(importedId[id],hall,instant(seedDay+'T'+time)+dayOff*86400000,price))
  for(let seats of [[201,203,205,207,210],[212,214,218,219,220]])finish(guest,reserve(guest,1,seats,clock()).id,clock(),false)
 })
 app.use(express.json({limit:'20kb'}))
 app.use('/posters',express.static(path.join(__dirname,'../../database/seed/posters')))
 app.use(express.static(path.join(__dirname,'../frontend')))
 const movies=()=>all("SELECT m.*,group_concat(g.name,'、') genre FROM movies m JOIN movie_genres x ON x.movie=m.id JOIN genres g ON g.id=x.genre GROUP BY m.id")
 const orderQuery="SELECT o.*,u.name userName,m.title,s.start,h.name hallName,c.name cinemaName FROM orders o JOIN users u ON u.id=o.user JOIN screenings s ON s.id=o.show JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall JOIN cinemas c ON c.id=h.cinema"
 const orderView=rows=>{
  if(!rows.length)return []
  const ids=rows.map(o=>o.id),marks=ids.map(()=>'?').join(',')
  const items=all(`SELECT i.oid,s.label,i.price,t.id ticket,t.valid FROM order_items i JOIN seats s ON s.id=i.seat LEFT JOIN tickets t ON t.item=i.id WHERE i.oid IN (${marks}) ORDER BY i.id`,...ids)
  const itemsBy=new Map(),refundsBy=new Map(all(`SELECT * FROM refunds WHERE oid IN (${marks})`,...ids).map(r=>[r.oid,r]))
  for(const {oid,...item} of items){if(!itemsBy.has(oid))itemsBy.set(oid,[]);itemsBy.get(oid).push(item)}
  return rows.map(o=>({...o,items:itemsBy.get(o.id)||[],refund:refundsBy.get(o.id)}))
 }
 const READ_ACTIONS=new Set(['list','map','orders','schedules','stats','allorders'])
 const sweep=t=>{if(get("SELECT 1 x FROM orders WHERE state='待支付' AND untilTime<=? UNION ALL SELECT 1 x FROM screening_seats WHERE state='已锁定' AND untilTime<=? LIMIT 1",t,t))tx(()=>expire(t))}
 app.post('/api/:action',(req,res,next)=>{
  try{
   const b=req.body||{},a=req.params.action,token=req.get('X-Session')||'',now=clock()
   sweep(now)
   const u=get('SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?',token,now)
   const handle=()=>{
    if(['login','register'].includes(a)){
     const name=String(b.name||'').trim(),pw=b.password
     check(name.length>0&&name.length<=32&&typeof pw==='string'&&pw.length>=6&&pw.length<=128,'用户名 1～32 字，密码 6～128 字')
     let row=get('SELECT * FROM users WHERE name=?',name)
     if(a==='register'){check(!row,'用户名已存在',409);user(name,pw);row=get('SELECT * FROM users WHERE name=?',name)}
     check(row&&timingSafeEqual(row.hash,makeHash(pw,row.salt)),'用户名或密码错误',401)
     const key=uid();run('INSERT INTO sessions VALUES(?,?,?)',key,row.id,now+86400000)
     return {token:key,name,role:row.role}
    }
    if(a==='logout'){run('DELETE FROM sessions WHERE token=?',token);return {}}
    if(a==='list'){
     const lo=b.min??0,hi=b.max??1000001
     check(Number.isSafeInteger(lo)&&lo>=0&&Number.isSafeInteger(hi)&&lo<hi,'票价范围无效')
     const ms=movies(),where=['s.start>?',"m.status='在映'",'s.price>=?','s.price<?'],params=[now,lo,hi]
     if(b.date){where.push("date(s.start/1000,'unixepoch','+8 hours')=?");params.push(b.date)}
     if(b.hall){where.push('s.hall=?');params.push(b.hall)}
     if(b.cinema){where.push('h.cinema=?');params.push(+b.cinema)}
     if(b.genre){where.push('EXISTS (SELECT 1 FROM movie_genres mx JOIN genres gx ON gx.id=mx.genre WHERE mx.movie=m.id AND gx.name=?)');params.push(b.genre)}
     const shows=all("SELECT s.*,h.name hallName,h.cinema cinema,c.name cinemaName,sum(ss.state='可售') remaining,sum(ss.state='已售') sold,sum(ss.state='已锁定') locked,count(*) capacity FROM screenings s JOIN halls h ON s.hall=h.id JOIN cinemas c ON c.id=h.cinema JOIN movies m ON m.id=s.movie JOIN screening_seats ss ON ss.show=s.id WHERE "+where.join(' AND ')+" GROUP BY s.id ORDER BY s.start,s.id",...params)
     return {shows,movies:ms,halls:all('SELECT h.id,h.cinema,h.name,c.name cinemaName,(SELECT count(*) FROM seats WHERE hall=h.id) capacity FROM halls h JOIN cinemas c ON c.id=h.cinema ORDER BY h.id'),cinemas:all('SELECT * FROM cinemas ORDER BY id'),user:u,now}
    }
    if(a==='map')return all('SELECT v.seat,x.label,v.state FROM screening_seats v JOIN seats x ON x.id=v.seat WHERE v.show=? ORDER BY v.seat',b.show)
    check(u,'请先登录',401)
    if(a==='password'){
     const oldPw=b.oldPassword,newPw=b.newPassword
     check(typeof oldPw==='string'&&oldPw.length>0,'请输入原密码')
     check(typeof newPw==='string'&&newPw.length>=6&&newPw.length<=128,'新密码需为 6～128 位字符')
     const row=get('SELECT salt,hash FROM users WHERE id=?',u.id)
     check(row&&timingSafeEqual(row.hash,makeHash(oldPw,row.salt)),'原密码错误')
     check(oldPw!==newPw,'新密码不能与原密码相同')
     const salt=uid()
     run('UPDATE users SET salt=?,hash=? WHERE id=?',salt,makeHash(newPw,salt),u.id)
     run('DELETE FROM sessions WHERE user=? AND token<>?',u.id,token)
     return {name:u.name}
    }
    if(a==='reserve')return reserve(u.id,b.show,b.seats,now)
    if(a==='pay'||a==='refund')return finish(u.id,b.id,now,a==='refund')
    if(a==='orders')return orderView(all(orderQuery+' WHERE o.user=? ORDER BY o.created DESC',u.id))
    const isAdmin=u.role===ROLES.ADMIN,isManager=u.role===ROLES.MANAGER||isAdmin
    if(['movie','cinema','hall','allorders','movieStatus','movieDelete','cinemaDelete','hallDelete'].includes(a))check(isAdmin,'仅限平台管理员',403)
    if(['schedule','scheduleDelete','schedules','stats'].includes(a))check(isManager,'仅限影院店长或平台管理员',403)
    if(a==='movie')return {id:movieSave(b)}
    if(a==='cinema')return {id:cinemaSave(b)}
    if(a==='hall')return {id:hallSave(b)}
    if(a==='schedule')return {id:create(b.movie,b.hall,instant(b.start),b.price,b.id)}
    if(a==='scheduleDelete')return scheduleDelete(b.id)
    if(a==='movieStatus')return movieStatus(b)
    if(a==='movieDelete')return movieDelete(b.id)
    if(a==='cinemaDelete')return cinemaDelete(b.id)
    if(a==='hallDelete')return hallDelete(b.id)
    if(a==='schedules')return all("SELECT s.id,s.movie,m.title,m.status movieStatus,h.id hall,h.cinema cinema,h.name hallName,c.name cinemaName,s.start,s.price,(SELECT count(*) FROM orders o WHERE o.show=s.id) orderCount,(SELECT count(*) FROM screening_seats ss WHERE ss.show=s.id AND ss.state='已售') sold,(SELECT count(*) FROM screening_seats ss WHERE ss.show=s.id AND ss.state='已锁定') locked,(SELECT count(*) FROM screening_seats ss WHERE ss.show=s.id AND ss.state='已售')*s.price revenue FROM screenings s JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall JOIN cinemas c ON c.id=h.cinema ORDER BY s.start,s.id")
    if(a==='stats')return all("SELECT s.id,s.start,m.title,h.name hallName,sum(ss.state='已售') sold,sum(ss.state='已锁定') locked,sum(ss.state='已售')*s.price revenue FROM screenings s JOIN screening_seats ss ON ss.show=s.id JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall GROUP BY s.id ORDER BY s.start")
    if(a==='allorders')return orderView(all(orderQuery+' ORDER BY o.created DESC'))
    check(false,'无此操作',404)
   }
   res.json(READ_ACTIONS.has(a)?handle():tx(handle))
  }catch(e){next(e)}
 })
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.status?err.message:'请求失败，请核对输入'}))
 const job=setInterval(()=>sweep(clock()),15000);job.unref()
 return {app,db,close(){clearInterval(job);db.close()}}
}
module.exports={build,day,instant,deadline,canRefund,overlap,seatsOK,ROLES,DEMO_PASSWORD}
if(require.main===module){
 const file=path.join(__dirname,'../../database/cinema.sqlite')
 const isNew=!require('fs').existsSync(file)
 const managerPass=process.env.SEED_MANAGER_PASSWORD||DEMO_PASSWORD
 const adminPass=process.env.SEED_ADMIN_PASSWORD||DEMO_PASSWORD
 const {app}=build(file,Date.now,managerPass,undefined,adminPass)
 if(isNew)console.log('首次初始化完成。预置账户（仅课程演示）：\n  影院店长：店长 / '+(process.env.SEED_MANAGER_PASSWORD?'（来自环境变量 SEED_MANAGER_PASSWORD）':DEMO_PASSWORD)+'\n  平台管理员：管理员 / '+(process.env.SEED_ADMIN_PASSWORD?'（来自环境变量 SEED_ADMIN_PASSWORD）':DEMO_PASSWORD))
 app.listen(3024,'127.0.0.1',()=>console.log('http://127.0.0.1:3024'))
}
