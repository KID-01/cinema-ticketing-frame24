const $=s=>document.querySelector(s),main=$('main')
let data,selection=[],current,filters={},timer,stamp=0
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const time=t=>new Date(t+28800000).toISOString().slice(5,16).replace('T',' ')
const date=t=>new Date(t+28800000).toISOString().slice(0,10)
const money=x=>'¥'+(x/100).toFixed(2).replace(/\.00$/,'')
const msg=t=>{clearTimeout(timer);$('#note').textContent=t;timer=setTimeout(()=>$('#note').textContent='',2500)}
async function api(a,b={}){
 let r=await fetch('/api/'+a,{method:'POST',headers:{'Content-Type':'application/json','X-Session':sessionStorage.key24||''},body:JSON.stringify(b)}),v=await r.json()
 if(!r.ok)throw Error(v.error)
 return v
}
function opt(a){return a.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('')}
function nav(){
 $('header').innerHTML='<strong>FRAME 24　<small>光帧影院</small></strong><button data-act="home">影片场次</button>'+(data.user?'<button data-act="orders">我的订单</button>'+(data.user.role==='店长'?'<button data-act="admin">排片管理</button>':'')+'<small>'+esc(data.user.name)+'</small><button data-act="logout">退出</button>':'<button class="lime" data-act="login">登录 / 注册</button>')
}
async function home(){
 current=null;data=await api('list');nav()
 main.innerHTML='<h1><i>01 /</i> 影片场次　<small>六分街 · RANDOM PLAY　 /　 选择场次进入座位图</small></h1><form id="filter" class="row card"><label>影片类型<select name="genre">'+opt([['','全部类型'],...[...new Set(data.movies.flatMap(m=>m.genre.split('、')))].map(t=>[t,t])])+'</select></label><label>放映日期<select name="date">'+opt([['','全部日期'],...[...new Set(data.shows.map(s=>date(s.start)))].map(t=>[t,t])])+'</select></label><label>票价区间<select name="price">'+opt([['','全部票价'],['0,3000','30 元以下'],['3000,5000','30 至不足 50 元'],['5000,8000','50 至不足 80 元'],['8000,1000001','80 元及以上']])+'</select></label><label>放映影厅<select name="hall">'+opt([['','全部影厅'],...data.halls.map(h=>[h.id,h.name])])+'</select></label><button class="lime">查询场次</button><button type="button" data-act="reset">重置</button></form><div class="grid"></div>'
 for(const n in filters)$('#filter').elements[n].value=filters[n]
 await results()
}
async function results(){
 filters=Object.fromEntries(new FormData($('#filter')))
 const [min,max]=filters.price?filters.price.split(',').map(Number):[0,1000001]
 const {shows,movies}=await api('list',{...filters,min,max,hall:+filters.hall})
 $('.grid').innerHTML=movies.map(m=>{
  let a=shows.filter(s=>s.movie===m.id)
  return a.length?'<article><img src="/'+(m.id<=4?m.id:4)+'.svg" alt=""><div class="pad"><h2>'+esc(m.title)+'</h2><small>'+esc(m.genre)+'　/　'+m.duration+' 分钟</small><p><b>'+money(Math.min(...a.map(s=>s.price)))+' 起</b>　<small>共 '+a.length+' 场</small></p>'+a.map(s=>'<button data-show="'+s.id+'" class="show"><span>'+time(s.start)+'</span><span>'+s.hall+' 厅</span><span>'+money(s.price)+'</span></button>').join('')+'</div></article>':''
 }).join('')||'<p>没有符合条件的场次，请调整筛选条件。</p>'
}
async function pick(id){
 current=id;selection=[];data=await api('list');nav()
 let s=data.shows.find(s=>s.id===id)
 if(!s){await home();return msg('场次已停止销售')}
 let m=data.movies.find(m=>m.id===s.movie),a=await api('map',{show:id})
 main.innerHTML='<h1><i>02 /</i> 选座购票　<small>'+esc(m.title)+'　·　'+time(s.start)+'　·　'+s.hallName+'</small></h1><div class="layout"><div class="card"><div class="row"><strong>'+s.hallName+'</strong><b>余票 '+a.filter(x=>x.state==='可售').length+' / '+a.length+'</b></div><div class="screen" style="margin:22px auto 0;width:80%">银幕方向</div><div class="map">'+a.map((x,i)=>(i%10===5?'<span></span>':'')+'<button aria-label="'+x.label+'" title="'+x.state+'" class="seat '+(x.state==='已锁定'?'lock':'')+'" data-seat="'+x.seat+'" '+(x.state==='可售'?'':'disabled')+'>'+x.label+'</button>').join('')+'</div><p style="text-align:center">□ 可选　<b>■ 已选</b>　<span class="muted">■ 已售</span>　<span style="color:#efbb76">■ 锁定</span></p></div><aside class="card ticket"><small>FRAME 24　/　E-TICKET</small><h2 style="margin-top:15px">'+esc(m.title)+'</h2><p>'+time(s.start)+'<br>'+s.hallName+'　·　'+m.duration+' 分钟</p><hr><small>当前选择　/　单笔限购 6 张</small><p id="chosen">请选择座位</p><hr><p>成人票　'+money(s.price)+' × <span id="qty">0</span></p><p class="price">¥0</p><button class="lime wide" data-act="buy" disabled>确认选座，生成订单</button><p><small>提交后最多保留 5 分钟，请在开场前支付。开场前至少 30 分钟可整单退票。</small></p></aside></div>'
 main.querySelectorAll('.seat').forEach(btn=>btn.onclick=()=>{
  if(selection.includes(+btn.dataset.seat))selection=selection.filter(i=>i!==+btn.dataset.seat)
  else if(selection.length===6)return msg('每单最多 6 张')
  else selection.push(+btn.dataset.seat)
  btn.classList.toggle('lime');$('#chosen').textContent=a.filter(x=>selection.includes(x.seat)).map(x=>x.label).join('、')||'请选择座位'
  $('#qty').textContent=selection.length;$('.price').textContent=money(s.price*selection.length);$('[data-act=buy]').disabled=!selection.length
 })
}
function login(){
 main.innerHTML='<div class="card ticket" style="max-width:490px;margin:40px auto;padding:32px"><h1>登录光帧影院</h1><form id="auth"><label>用户名<input name="name" required maxlength="32" autocomplete="username"></label><br><label>密码<input type="password" name="password" placeholder="至少 6 位" required minlength="6"></label><p class="row"><button class="lime" value="login">登录</button><button value="register">注册并登录</button></p></form></div>'
}
async function orders(){
 current=null;const rows=await api('orders');data=await api('list');stamp=Date.now()-data.now
 main.innerHTML='<h1><i>03 /</i> 我的订单　<small>票券与退款记录</small></h1>'+rows.map(o=>'<article class="card ticket"><div class="row"><strong>'+esc(o.title)+'　 /　 '+time(o.start)+'　 ·　 '+o.hallName+'</strong><b>'+o.state+'</b></div><hr><div class="row"><strong>'+o.items.map(i=>i.label).join('、')+'　　成人票 × '+o.items.length+'　　 '+money(o.total)+'</strong>'+(o.state==='待支付'?'<span data-until="'+o.untilTime+'"></span><button class="lime" data-pay="'+o.id+'">模拟支付</button>':o.state==='已支付'&&o.start-data.now>=1800000?'<button data-refund="'+o.id+'">整单退票</button>':'')+'</div><p><small>订单号　'+o.id+'</small></p>'+o.items.filter(i=>i.ticket).map(i=>'<p><span>'+i.label+'　'+(i.valid?'有效票':'已作废')+'　'+i.ticket+'</span></p>').join('')+(o.refund?'<b>已原额退回 '+money(o.refund.total)+'</b>　<small>退款编号 '+o.refund.id+'</small>':'')+'</article>').join('')+'<p>开场前至少 30 分钟可整单全额退票。支付及退款均为模拟操作。</p>'+(rows.length?'':'<p>暂无订单。</p>')
 tick()
}
function tick(){document.querySelectorAll('[data-until]').forEach(e=>{let n=Math.ceil((+e.dataset.until-Date.now()+stamp)/1000);if(n<=0){e.removeAttribute('data-until');orders().catch(err=>msg(err.message))}else e.textContent='剩余 '+Math.floor(n/60)+' 分 '+n%60+' 秒'})}
setInterval(tick,1000)
async function admin(){
 data=await api('list');let rows=await api('stats')
 main.innerHTML='<h1><i>04 /</i> 店长工作台</h1><form id="movie" class="card row"><label>影片维护<select name="id">'+opt([[0,'新增影片'],...data.movies.map(m=>[m.id,m.title])])+'</select></label>'+[['title','片名'],['genre','类型'],['director','导演'],['duration','分钟']].map(([n,v])=>'<label>'+v+'<input name="'+n+'" size="9" required></label>').join('')+'<button>保存影片</button></form><form class="card row" id="schedule"><label>场次<select name="id">'+opt([[0,'新增'],...data.shows.map(s=>[s.id,'场次 '+s.id])])+'</select></label><label>影片<select name="movie">'+opt(data.movies.map(m=>[m.id,m.title]))+'</select></label><label>影厅<select name="hall">'+opt(data.halls.map(h=>[h.id,h.name]))+'</select></label><label>开场时间（北京时间）<input name="start" type="datetime-local" required></label><label>票价（元）<input style="width:94px" name="price" type="number" step=".01" min=".01" required></label><button class="lime">保存排片</button></form><div class="card"><h2>场次销售统计</h2><table><tr><th>编号</th><th>影片</th><th>开场</th><th>影厅</th><th>锁定</th><th>售出</th><th>收入</th></tr>'+rows.map(o=>'<tr><td>'+o.id+'</td><td>'+esc(o.title)+'</td><td>'+time(o.start)+'</td><td>'+o.hallName+'</td><td>'+o.locked+'</td><td>'+o.sold+'</td><td>'+money(o.revenue)+'</td></tr>').join('')+'</table></div>'
 $('#movie').elements.id.onchange=e=>{let m=data.movies.find(x=>x.id===+e.target.value);for(let k of ['title','genre','director','duration'])$('#movie').elements[k].value=m?.[k]||''}
 $('#schedule').elements.id.onchange=e=>{let s=data.shows.find(x=>x.id===+e.target.value);if(s){let f=$('#schedule').elements;f.movie.value=s.movie;f.hall.value=s.hall;f.price.value=s.price/100;f.start.value=new Date(s.start+28800000).toISOString().slice(0,16)}}
}
document.onsubmit=async e=>{
 e.preventDefault();let f=e.target,b=Object.fromEntries(new FormData(f))
 try{
 if(f.getAttribute('id')==='filter')return await results()
 if(f.getAttribute('id')==='auth'){let v=await api(e.submitter.value,b);sessionStorage.key24=v.token;return await(current?pick(current):home())}
 b.id=+b.id
 if(f.getAttribute('id')==='movie')b.duration=+b.duration
 else{b.hall=+b.hall;b.movie=+b.movie;b.price=Math.round(+b.price*100)}
 await api(f.getAttribute('id'),b);await admin();msg('已保存')
 }catch(err){msg(err.message)}
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('button');if(!btn)return
 let {act,show,pay,refund}=btn.dataset
 try{
 if(show)return await pick(+show)
 if(pay||refund){if(refund&&!confirm('确认整单退票？全部电子票将失效。'))return;await api(pay?'pay':'refund',{id:pay||refund});return await orders()}
 if(act==='buy'){if(!data.user)return login();await api('reserve',{show:current,seats:selection});return await orders()}
 if(act==='logout'){await api('logout');sessionStorage.clear();return await home()}
 if(act==='reset'){filters={};return await home()}
 if(act)await ({home,orders,login,admin})[act]()
 }catch(err){msg(err.message);if(act==='buy'&&current)await pick(current)}
})
home().catch(e=>msg(e.message))

