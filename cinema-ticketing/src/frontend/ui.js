const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)]
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const money=x=>'¥'+(x/100).toFixed(2).replace(/\.00$/,'')
const yuan=x=>(x/100).toFixed(2).replace(/\.00$/,'')

const MOVIE_META={
 1:{en:'NEON ECHO',rating:'9.4',flag:'科幻悬疑新作'},
 2:{en:'MIDNIGHT REEL',rating:'9.1',flag:'22:00 午夜专场'},
 3:{en:'SUMMER OVERDRIVE',rating:'8.8',flag:'口碑佳作'},
 4:{en:'BLANK FRAME',rating:'8.6',flag:'限时点映'},
}
const PRICE_OPTIONS=[['','全部票价'],['0,3000','¥30 以下'],['3000,5000','¥30 - 49'],['5000,8000','¥50 - 79'],['8000,1000001','¥80 以上']]
const STAFF=['影院店长','平台管理员']
const MARQUEE_ITEMS=['NOW SHOWING','在线选座','实时余票','退票无忧','多厅可选','综合检索']
const THEME_KEY='frame24-theme'
const HERO_MOVIE_KEY='frame24-hero-movie'
const THEMES=[
 {id:'neon',name:'霓虹暗夜',en:'NEON NIGHT',desc:'暗夜荧光',colors:['#07080a','#d6ff3f','#ff6a3d'],bgm:'assets/audio/bgm.mp3'},
 {id:'tiger',name:'虎啸有凤生',en:'TIGER ROAR',desc:'暖阳国潮',colors:['#f7a83c','#e6492c','#3fc3b0'],bgm:'assets/audio/bgm1.mp3'},
 {id:'dream',name:'失梦者奇谭',en:'DREAM TALES',desc:'幻梦霓虹',colors:['#0a0818','#ff63b5','#57dcff'],bgm:'assets/audio/bgm2.mp3'},
 {id:'sunset',name:'新艾利都日落时',en:'SUNSET CITY',desc:'晴空落日',colors:['#58c7ff','#ff8a3c','#ff5646'],bgm:'assets/audio/bgm3.mp3'},
]
const TIME_SLOTS=Array.from({length:30},(_,i)=>{const m=9*60+i*30;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')})
const PAGE_SIZE=12

const state={
 all:{shows:[],movies:[],halls:[],cinemas:[],user:null,now:0},
 filteredShows:[],
 filters:{q:'',genre:'',date:'',price:'',hall:'',cinema:''},
 currentShow:0,map:[],selection:[],orders:[],schedules:[],allOrders:[],
 scheduleFilters:{q:'',movie:'',cinema:'',hall:'',status:''},
 movieDetail:{id:0,cinema:'',date:''},
 page:1,totalPages:1,clockDelta:0,searchTimer:null,expiring:false,heroMovieId:0,heroShowId:0,
}

const d8=t=>new Date(t+8*3600000)
const dateKey=t=>d8(t).toISOString().slice(0,10)
const dateShort=t=>{const d=d8(t);return String(d.getUTCMonth()+1).padStart(2,'0')+'.'+String(d.getUTCDate()).padStart(2,'0')}
const timeOnly=t=>d8(t).toISOString().slice(11,16)
const dateWeek=t=>'周'+'日一二三四五六'[d8(t).getUTCDay()]
const dateTime=t=>dateShort(t)+' '+timeOnly(t)
const fullDate=t=>dateShort(t)+' '+dateWeek(t)+' '+timeOnly(t)
const serverNow=()=>Date.now()+state.clockDelta
const DEFAULT_POSTER='/default-cover.svg'
const poster=m=>m&&m.poster?m.poster:(m&&m.id>=1&&m.id<=4?'/'+m.id+'.svg':DEFAULT_POSTER)
const movieOf=id=>state.all.movies.find(m=>m.id===id)
const movieMeta=m=>MOVIE_META[m.id]||{en:'NOW SHOWING',rating:'',flag:'新片上映'}
const seatName=label=>label[0]+' 排 '+label.slice(1)+' 座'

async function api(a,b={}){
 const r=await fetch('/api/'+a,{method:'POST',headers:{'Content-Type':'application/json','X-Session':sessionStorage.key24||''},body:JSON.stringify(b)})
 let v={};try{v=await r.json()}catch{}
 if(!r.ok)throw Error(v.error||'请求失败')
 return v
}

let toastTimer
function toast(msg,err=false){
 const el=$('#note');clearTimeout(toastTimer)
 el.textContent=msg;el.className='is-show'+(err?' is-error':'')
 toastTimer=setTimeout(()=>el.className='',2800)
}
function setHTML(el,html){if(!el||el.__html===html)return false;el.__html=html;el.innerHTML=html;return true}

function buildMarquee(){
 const track=$('#marqueeTrack');if(!track)return
 const viewport=track.parentElement.clientWidth||window.innerWidth||1200
 track.innerHTML=''
 const g=document.createElement('div');g.className='marquee-group';track.appendChild(g)
 let i=0
 do{const s=document.createElement('span');s.textContent=MARQUEE_ITEMS[i%MARQUEE_ITEMS.length];g.appendChild(s);i++}while(g.offsetWidth<Math.max(viewport,600)&&i<MARQUEE_ITEMS.length*40)
 track.appendChild(g.cloneNode(true))
 track.style.animationDuration=Math.max(16,Math.round(g.offsetWidth/70))+'s'
}
let marqueeTimer
window.addEventListener('resize',()=>{clearTimeout(marqueeTimer);marqueeTimer=setTimeout(buildMarquee,150)})

async function loadBase(){
 const d=await api('list',{})
 state.all=d;state.clockDelta=d.now-Date.now()
}

async function applyFilters(){
 const p={min:0,max:1000001}
 const f=state.filters
 if(f.price){const [min,max]=f.price.split(',').map(Number);p.min=min;p.max=max}
 if(f.genre)p.genre=f.genre
 if(f.date)p.date=f.date
 if(f.hall)p.hall=+f.hall
 if(f.cinema)p.cinema=+f.cinema
 const d=await api('list',p)
 state.all.movies=d.movies;state.all.halls=d.halls;state.all.cinemas=d.cinemas;state.all.user=d.user
 state.clockDelta=d.now-Date.now()
 let shows=d.shows
 const q=f.q.trim().toLowerCase()
 if(q)shows=shows.filter(s=>{
  const m=movieOf(s.movie)||{}
  return [m.title,m.director,m.genre,s.hallName,s.cinemaName].some(x=>String(x||'').toLowerCase().includes(q))
 })
 state.filteredShows=shows
 const ids=new Set(shows.map(s=>s.id))
 if(!ids.has(state.currentShow)){state.currentShow=shows.length?shows[0].id:0;state.selection=[]}
 state.map=state.currentShow?await api('map',{show:state.currentShow}):[]
 state.selection=state.selection.filter(id=>state.map.some(x=>x.seat===id&&x.state==='可售'))
}

async function refreshAll(){
 await loadBase()
 await applyFilters()
 const u=state.all.user
 if(u&&STAFF.includes(u.role)){
  state.schedules=await api('schedules')
  state.allOrders=u.role==='平台管理员'?await api('allorders'):[]
 }else{state.schedules=[];state.allOrders=[]}
 state.orders=u?await api('orders'):[]
 renderAll()
}

function renderAll(){
 renderNav();renderHero();renderFilterChips();renderMovies();renderBooking();renderOrders();renderAdmin()
}

const MODULE_IDS=['movies','booking','orders','admin']
let spyRaf=0

function renderNav(){
 const u=state.all.user,staff=u&&STAFF.includes(u.role)
 const adminLabel=u&&u.role==='平台管理员'?'平台管理':'排片管理'
 setHTML($('#siteNav'),'<a href="#movies" data-nav="movies"><span>01</span>影片检索</a><a href="#booking" data-nav="booking"><span>02</span>选座购票</a><a href="#orders" data-nav="orders"><span>03</span>我的订单</a>'+(staff?'<a href="#admin" data-nav="admin"><span>04</span>'+adminLabel+'</a>':''))
 renderSideNav(staff,adminLabel)
 setHTML($('#headerAction'),u
  ?'<span class="user-chip"><svg><use href="#i-user"></use></svg>'+esc(u.name)+' · '+esc(u.role)+'</span><button class="header-cta ghost-cta" type="button" data-act="openPassword">修改密码</button><button class="header-cta ghost-cta" type="button" data-act="logout">退出</button>'
  :'<button class="header-cta" type="button" data-act="login"><svg><use href="#i-user"></use></svg>登录 / 注册</button>')
 const hashKey=location.hash.replace('#','')
 setActiveNav(MODULE_IDS.includes(hashKey)?hashKey:'')
 updateScrollSpy()
}
function renderSideNav(staff,adminLabel){
 const items=[['movies','01','影片检索'],['booking','02','选座购票'],['orders','03','我的订单']]
 if(staff)items.push(['admin','04',adminLabel])
 setHTML($('#sideNav'),'<span class="side-nav-head" aria-hidden="true">INDEX</span>'
  +items.map(([key,num,label])=>'<a href="#'+key+'" data-nav="'+key+'" title="'+esc(label)+'"><span class="sn-num">'+num+'</span><span class="sn-label">'+esc(label)+'</span></a>').join('')
  +'<span class="side-nav-sep" aria-hidden="true"></span>'
  +'<a class="side-nav-top" href="#top" title="回到顶部"><span class="sn-num">↑</span><span class="sn-label">回到顶部</span></a>')
}
function setActiveNav(key){$$('#siteNav a, #sideNav a[data-nav]').forEach(a=>a.classList.toggle('is-active',!!key&&a.dataset.nav===key))}
function currentTheme(){const t=document.documentElement.dataset.theme;return THEMES.some(x=>x.id===t)?t:'neon'}
function renderThemeMenu(){
 const el=$('#themeMenu');if(!el)return
 const cur=currentTheme()
 setHTML(el,'<span class="theme-menu-head" aria-hidden="true">THEME / 切换主题</span>'+THEMES.map(t=>
  '<button type="button" class="theme-option'+(t.id===cur?' is-active':'')+'" data-theme-opt="'+t.id+'" role="menuitemradio" aria-checked="'+(t.id===cur?'true':'false')+'">'
  +'<span class="theme-swatch" aria-hidden="true">'+t.colors.map(c=>'<i style="background:'+c+'"></i>').join('')+'</span>'
  +'<span class="theme-info"><b>'+esc(t.name)+'</b><em>'+esc(t.en+' · '+t.desc)+'</em></span>'
  +'<span class="theme-check" aria-hidden="true">'+(t.id===cur?'✓':'')+'</span></button>').join(''))
}
function applyTheme(id,{persist=true,announce=false}={}){
 const t=THEMES.find(x=>x.id===id)||THEMES[0]
 document.documentElement.dataset.theme=t.id
 syncThemeBgm(t.id)
 if(persist){try{localStorage.setItem(THEME_KEY,t.id)}catch{}}
 renderThemeMenu()
 if(announce)toast('已切换主题：'+t.name)
}
function setThemeMenu(open){
 const menu=$('#themeMenu'),btn=$('#themeToggle');if(!menu||!btn)return
 menu.hidden=!open
 btn.setAttribute('aria-expanded',open?'true':'false')
 if(open)renderThemeMenu()
}
function updateScrollSpy(){
 spyRaf=0
 const items=MODULE_IDS.map(id=>({id,el:document.getElementById(id)})).filter(x=>x.el&&!x.el.hidden)
 if(!items.length)return
 const probe=window.scrollY+window.innerHeight*0.32
 let active=''
 for(const it of items){if(it.el.getBoundingClientRect().top+window.scrollY<=probe)active=it.id}
 if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-4)active=items[items.length-1].id
 setActiveNav(active)
}
function queueScrollSpy(){if(spyRaf)return;spyRaf=requestAnimationFrame(updateScrollSpy)}
window.addEventListener('scroll',queueScrollSpy,{passive:true})
window.addEventListener('resize',queueScrollSpy)

function pickHeroMovie(playing){
 if(!playing.length){state.heroMovieId=0;return null}
 let m=playing.find(x=>x.id===state.heroMovieId)
 if(!m){
  let lastId=0
  try{lastId=Number(sessionStorage.getItem(HERO_MOVIE_KEY)||0)}catch{}
  const pool=playing.length>1?playing.filter(x=>x.id!==lastId):playing
  m=pool[Math.floor(Math.random()*pool.length)]
  state.heroMovieId=m.id
  try{sessionStorage.setItem(HERO_MOVIE_KEY,String(m.id))}catch{}
 }
 return m
}

function renderHero(){
 const {movies,shows,halls,cinemas}=state.all
 const playing=movies.filter(m=>shows.some(s=>s.movie===m.id))
 $('#statMovies').textContent=String(playing.length).padStart(2,'0')
 $('#statShows').textContent=String(shows.length).padStart(2,'0')
 $('#statHalls').textContent=String(halls.length).padStart(2,'0')
 $('#statRemaining').textContent=String(shows.reduce((n,s)=>n+s.remaining,0)).padStart(2,'0')
 const m=pickHeroMovie(playing)
 const next=m?shows.filter(s=>s.movie===m.id).sort((a,b)=>a.start-b.start)[0]:null
 state.heroShowId=next?next.id:0
 const box=$('#heroNext'),posterBox=$('#heroPoster'),posterImg=$('.hero-poster img')
 if(m&&next){
  const label=box.querySelector('.s-label')
  label.textContent='NEXT SCREENING · '+m.title
  label.title=m.title
  box.querySelector('.s-main').textContent=dateShort(next.start)+' / '+timeOnly(next.start)
  box.querySelector('.s-sub').textContent=(cinemas.length>1&&next.cinemaName?next.cinemaName+' · ':'')+next.hallName+' · 余票 '+next.remaining
  posterImg.src=poster(m)
  posterImg.alt='电影《'+m.title+'》海报'
  if(posterBox){posterBox.dataset.movieDetail=String(m.id);posterBox.title='点击查看《'+m.title+'》详情'}
  const known=MOVIE_META[m.id]
  $('.sticker-rating b').textContent=known?known.rating:'NEW'
  $('.sticker-rating span').textContent=known?'观众评分 ★':'新片上映'
 }else{
  const label=box.querySelector('.s-label')
  label.textContent='NEXT SCREENING'
  label.removeAttribute('title')
  box.querySelector('.s-main').textContent='-- / --:--'
  box.querySelector('.s-sub').textContent='暂无在映场次'
  posterImg.src=DEFAULT_POSTER
  posterImg.alt='暂无在映影片封面'
  if(posterBox){delete posterBox.dataset.movieDetail;posterBox.removeAttribute('title')}
  $('.sticker-rating b').textContent='--'
  $('.sticker-rating span').textContent='暂无在映'
 }
}

function chipHtml(key,value,label){
 return '<button type="button" class="chip'+(state.filters[key]===value?' is-active':'')+'" data-filter="'+key+'" data-value="'+esc(value)+'">'+esc(label)+'</button>'
}
function renderFilterChips(){
 const {movies,halls,cinemas,shows}=state.all,f=state.filters
 const playing=movies.filter(m=>shows.some(s=>s.movie===m.id))
 const genres=[...new Set(playing.flatMap(m=>String(m.genre||'').split('、').filter(Boolean)))]
 const dates=[...new Map(shows.slice().sort((a,b)=>a.start-b.start).map(s=>[dateKey(s.start),dateShort(s.start)+' '+dateWeek(s.start)])).entries()]
 const cinemaHalls=f.cinema?halls.filter(h=>h.cinema===+f.cinema):halls
 setHTML($('#filterCinemas'),chipHtml('cinema','','全部影院')+cinemas.map(c=>chipHtml('cinema',String(c.id),c.name)).join(''))
 setHTML($('#filterGenres'),chipHtml('genre','','全部')+genres.map(g=>chipHtml('genre',g,g)).join(''))
 setHTML($('#filterDates'),chipHtml('date','','全部日期')+dates.map(([k,v])=>chipHtml('date',k,v)).join(''))
 setHTML($('#filterPrices'),PRICE_OPTIONS.map(([v,t])=>chipHtml('price',v,t)).join(''))
 setHTML($('#filterHalls'),chipHtml('hall','','全部影厅')+cinemaHalls.map(h=>chipHtml('hall',String(h.id),f.cinema?h.name:h.name+' · '+h.cinemaName)).join(''))
 const input=$('#movieSearch');if(input.value!==state.filters.q)input.value=state.filters.q
 const visibleMovies=movies.filter(m=>state.filteredShows.some(s=>s.movie===m.id)).length
 $('#filterTotal').textContent=playing.length+' 部影片 / '+shows.length+' 个场次'
 setHTML($('#filterResult'),'筛选结果：<b>'+visibleMovies+'</b> 部影片 · <b>'+state.filteredShows.length+'</b> 个场次')
}

function pageNumbers(total,cur){
 if(total<=7)return Array.from({length:total},(_,i)=>i+1)
 const nums=[...new Set([1,total,cur,cur-1,cur+1])].filter(n=>n>=1&&n<=total).sort((a,b)=>a-b)
 const out=[];let prev=0
 for(const n of nums){if(prev&&n-prev>1)out.push('...');out.push(n);prev=n}
 return out
}

function renderPager(total,totalPages){
 const el=$('#moviePager')
 el.hidden=total===0
 if(!total)return
 const nums=pageNumbers(totalPages,state.page)
 setHTML(el,'<span class="pager-info">共 <b>'+total+'</b> 部在映影片 · 每页 '+PAGE_SIZE+' 部 · 第 <b>'+state.page+'</b> / '+totalPages+' 页</span>'
  +'<div class="pager-controls">'
  +'<button type="button" class="pager-btn" data-page="'+(state.page-1)+'" '+(state.page<=1?'disabled':'')+'>← 上一页</button>'
  +nums.map(n=>n==='...'?'<span class="pager-dots">…</span>':'<button type="button" class="pager-btn'+(n===state.page?' is-active':'')+'" data-page="'+n+'">'+n+'</button>').join('')
  +'<button type="button" class="pager-btn" data-page="'+(state.page+1)+'" '+(state.page>=totalPages?'disabled':'')+'>下一页 →</button>'
  +'</div>')
}

function renderMovies(){
 const groups=state.all.movies.map(m=>({m,shows:state.filteredShows.filter(s=>s.movie===m.id).sort((a,b)=>a.start-b.start)})).filter(x=>x.shows.length)
 const totalPages=Math.max(1,Math.ceil(groups.length/PAGE_SIZE))
 state.totalPages=totalPages
 state.page=Math.min(Math.max(1,state.page),totalPages)
 const visible=groups.slice((state.page-1)*PAGE_SIZE,state.page*PAGE_SIZE)
 $('#moviesEmpty').hidden=groups.length>0
 setHTML($('#movieGrid'),visible.map(({m,shows})=>{
  const meta=movieMeta(m),min=Math.min(...shows.map(s=>s.price)),first=shows[0]
  const info=[m.genre,m.duration+' 分钟',m.director?'导演 '+m.director:''].filter(Boolean).map(esc).join(' / ')
  const rating=movieMeta(m).rating
  return '<article class="movie-card" data-movie-detail="'+m.id+'">'
   +'<button type="button" class="movie-poster" data-movie-detail="'+m.id+'" aria-label="查看《'+esc(m.title)+'》影片详情">'
   +'<img src="'+esc(poster(m))+'" alt="《'+esc(m.title)+'》概念海报" loading="lazy">'
   +'<span class="poster-tag">'+esc(m.genre)+'</span>'
   +'<span class="poster-rating">'+(rating?'<svg><use href="#i-star"></use></svg>'+esc(rating):'NEW')+'</span>'
   +'<span class="poster-flag">'+esc(meta.flag)+'</span></button>'
   +'<div class="movie-info">'
   +'<div class="movie-title-row"><h3 data-movie-detail="'+m.id+'" title="查看影片详情">'+esc(m.title)+'</h3><span class="movie-en">'+esc(meta.en)+'</span></div>'
   +'<p class="movie-meta">'+info+'</p>'
   +'<div class="showtimes">'
   +'<button type="button" class="showtime'+(first.id===state.currentShow?' is-active':'')+'" data-show="'+first.id+'"><span class="st-time">'+dateShort(first.start)+' '+timeOnly(first.start)+'</span><span class="st-hall" title="'+esc((first.cinemaName||'')+' · '+first.hallName)+'">'+esc((first.cinemaName?first.cinemaName+' · ':'')+first.hallName)+' · 余 '+first.remaining+'</span><b class="st-price">'+money(first.price)+'</b></button>'
   +'<button type="button" class="showtimes-more" data-movie-detail="'+m.id+'" aria-label="查看《'+esc(m.title)+'》全部场次与详情" title="查看全部场次与影片详情">…</button>'
   +'</div>'
   +'<div class="movie-foot"><span class="movie-price"><small>¥</small>'+yuan(min)+'<em>起</em></span><button type="button" class="movie-cta'+(first.id===state.currentShow?' is-active':'')+'" data-show="'+first.id+'">选座购票 <svg><use href="#i-arrow"></use></svg></button></div>'
   +'</div></article>'
 }).join(''))
 renderPager(groups.length,totalPages)
}

function seatClass(x){
 if(x.state==='已售')return 'is-sold'
 if(x.state==='已锁定')return 'is-locked'
 return state.selection.includes(x.seat)?'is-picked':'is-available'
}

function renderBooking(){
 const wrap=$('#bookingGrid')
 const show=state.all.shows.find(s=>s.id===state.currentShow)
 if(!show){
  setHTML(wrap,'<div class="hall-panel"><div class="hall-body"><div class="hall-empty"><b>NO SCREENING SELECTED</b><p>请在上方筛选并选择一个放映场次。</p></div></div></div>'
   +'<aside class="ticket"><div class="ticket-top"><span>FRAME 24 · E-TICKET</span><span>WAITING</span></div><div class="ticket-main"><div class="ticket-placeholder"><b>等待选座</b><p>选择场次后这里会显示票据摘要。</p></div></div></aside>')
  return
 }
 const m=movieOf(show.movie)||{id:0,title:'未知影片',genre:'',duration:0}
 const meta=movieMeta(m),seats=state.map
 const remaining=seats.filter(x=>x.state==='可售').length
 const rows={}
 seats.forEach(x=>{(rows[x.label[0]]=rows[x.label[0]]||[]).push(x)})
 const rowsHtml=Object.entries(rows).map(([row,list])=>'<div class="seat-row"><span class="row-tag">'+esc(row)+'</span>'+list.map((x,i)=>(i===5?'<span class="aisle-gap"></span>':'')+'<button type="button" class="seat '+seatClass(x)+'" data-seat="'+x.seat+'" aria-label="'+esc(x.label)+'" title="'+esc(x.label+' · '+x.state)+'" '+(x.state==='可售'?'':'disabled')+'></button>').join('')+'</div>').join('')
 const picked=seats.filter(x=>state.selection.includes(x.seat))
 const pickedLabels=picked.map(x=>seatName(x.label)).join(' / ')
 const n=picked.length,total=show.price*n
 const code='FRAME24-S'+String(show.id).padStart(3,'0')+(n?'-'+picked.map(x=>x.label).join(''):'')
 setHTML(wrap,'<div class="hall-panel">'
  +'<div class="hall-head">'
  +'<span class="hall-chip"><svg><use href="#i-screen"></use></svg>HALL '+String(show.hall).padStart(2,'0')+'</span>'
  +'<span class="hall-name">'+esc(show.hallName)+'<small>'+esc(show.cinemaName||'')+' / '+fullDate(show.start)+' / 《'+esc(m.title)+'》</small></span>'
  +'<span class="hall-stock">余票 <b>'+remaining+'</b> / '+seats.length+'</span>'
  +'</div>'
  +'<div class="hall-body">'
  +'<div class="screen-wrap"><div class="screen"></div><div class="screen-label">S C R E E N · 银 幕 方 向</div></div>'
  +'<div class="seat-map" role="group" aria-label="影厅座位图">'+rowsHtml+'</div>'
  +'<div class="seat-legend"><span><i class="legend-dot"></i>可选座位</span><span><i class="legend-dot picked"></i>已选座位</span><span><i class="legend-dot sold"></i>已售座位</span><span><i class="legend-dot locked"></i>锁定座位</span><span class="mono" style="font-size:9.5px;color:#6e757c">座位状态实时同步</span></div>'
  +'</div>'
  +'<div class="hall-foot"><span>当前选择 <b>'+(pickedLabels||'未选择座位')+'</b> · 共 <b>'+n+'</b> 张</span><span>票价合计 <b>'+money(total)+'</b> · 单笔限选 6 座</span></div>'
  +'</div>'
  +'<aside class="ticket" aria-label="订单票据预览">'
  +'<div class="ticket-top"><span>FRAME 24 · E-TICKET</span><span>实时库存</span></div>'
  +'<div class="ticket-main"><div class="ticket-film"><div class="ticket-thumb"><img src="'+esc(poster(m))+'" alt=""></div><div><h3>'+esc(m.title)+'</h3><p>'+esc(meta.en)+' · '+esc(m.genre)+'</p><span class="t-tag">'+esc(show.hallName)+' · '+m.duration+' 分钟</span><button type="button" class="ticket-detail-btn" data-movie-detail="'+m.id+'">影片详情 / DETAILS →</button></div></div></div>'
  +'<div class="ticket-perf" aria-hidden="true"><i></i></div>'
  +'<div class="ticket-rows">'
  +'<div class="t-row"><span>放映场次</span><b>'+dateShort(show.start)+' '+dateWeek(show.start)+' · '+timeOnly(show.start)+'</b></div>'
  +'<div class="t-row"><span>放映影厅</span><b>'+esc(show.cinemaName||'')+' · '+esc(show.hallName)+'</b></div>'
  +'<div class="t-row"><span>已选座位</span><b>'+(pickedLabels||'请选择座位')+'</b></div>'
  +'<div class="t-row"><span>票种数量</span><b>成人票 × '+n+'</b></div>'
  +'<div class="t-row"><span>票价明细</span><b>'+money(show.price)+' × '+n+'</b></div>'
  +'</div>'
  +'<div class="t-total"><span>合计金额<em>TOTAL · 含服务费</em></span><b><small>¥</small>'+yuan(total)+'</b></div>'
  +'<div class="ticket-barcode" aria-hidden="true"></div>'
  +'<div class="ticket-code"><span>'+esc(code)+'</span><span>NO.'+String(show.id).padStart(6,'0')+'</span></div>'
  +'<button class="ticket-cta" type="button" data-act="buy" '+(n?'':'disabled')+'>确认选座 · 生成订单 <svg><use href="#i-arrow"></use></svg></button>'
  +'<p class="ticket-note">提交后最多保留 5 分钟，请在开场前支付。开场前至少 30 分钟可整单退票。支付与退款为模拟操作。</p>'
  +'</aside>')
}

function orderTicket(o){
 const stClass=o.state==='待支付'?'is-pending':o.state==='已支付'?'is-paid':o.state==='已退款'?'is-refunded':'is-cancelled'
 const canRefund=o.state==='已支付'&&o.start-serverNow()>=1800000
 const mv=state.all.movies.find(m=>m.title===o.title)
 const seatLabels=o.items.map(i=>seatName(i.label)).join(' / ')
 const tickets=o.items.filter(i=>i.ticket)
 let actions=''
 if(o.state==='待支付')actions='<div class="ticket-actions"><span class="countdown" data-until="'+o.untilTime+'">计算中…</span><button type="button" class="ticket-btn" data-pay="'+esc(o.id)+'">模拟支付</button></div>'
 else if(canRefund)actions='<div class="ticket-actions"><span class="countdown">开场前 30 分钟以上 · 可整单退票</span><button type="button" class="ticket-btn ghost" data-refund="'+esc(o.id)+'">整单退票</button></div>'
 else if(o.state==='已支付')actions='<div class="ticket-actions"><span class="countdown">已进入开场前 30 分钟，不可退票</span></div>'
 return '<article class="ticket order-ticket">'
  +'<div class="ticket-top"><span>ORDER · '+esc(o.id.slice(0,8).toUpperCase())+'</span><span class="t-state '+stClass+'">'+esc(o.state)+'</span></div>'
  +'<div class="ticket-main"><div class="ticket-film"><div class="ticket-thumb"><img src="'+esc(poster(mv))+'" alt=""></div><div><h3>'+esc(o.title)+'</h3><p>'+esc(o.cinemaName||'')+' · E-TICKET</p><span class="t-tag">'+esc(o.hallName)+'</span></div></div></div>'
  +'<div class="ticket-perf" aria-hidden="true"><i></i></div>'
  +'<div class="ticket-rows">'
  +'<div class="t-row"><span>放映场次</span><b>'+fullDate(o.start)+'</b></div>'
  +'<div class="t-row"><span>放映影厅</span><b>'+esc(o.cinemaName||'')+' · '+esc(o.hallName)+'</b></div>'
  +'<div class="t-row"><span>已选座位</span><b>'+esc(seatLabels)+'</b></div>'
  +'<div class="t-row"><span>票种数量</span><b>成人票 × '+o.items.length+'</b></div>'
  +'<div class="t-row"><span>票价合计</span><b>'+money(o.total)+'</b></div>'
  +(tickets.length?'<div class="t-row"><span>电子票</span><b>'+tickets.map(i=>esc(i.label)+' · '+(i.valid?'有效票':'已作废')).join(' / ')+'</b></div>':'')
  +(o.refund?'<div class="t-row"><span>退款记录</span><b>已原额退回 '+money(o.refund.total)+'</b></div>':'')
  +'</div>'+actions
  +'<p class="ticket-note">订单号 '+esc(o.id)+'</p>'
  +'</article>'
}

function renderOrders(){
 const el=$('#ordersContent'),u=state.all.user
 const head='<div class="sec-head"><span class="sec-index">03</span><div class="sec-title"><h2>我的订单 <span style="color:var(--lime)">/</span> MY ORDERS</h2><p><b>E-TICKET</b> · 订单、票券与退票记录</p></div><span class="sec-line"></span><span class="sec-note">开场前至少 30 分钟可整单退票 · 模拟支付</span></div>'
 if(!u){setHTML(el,head+'<div class="panel login-prompt"><b>LOGIN REQUIRED</b><p>登录后查看您的订单、电子票与退票记录。</p><button class="btn btn-primary" type="button" data-act="login">登录 / 注册</button></div>');return}
 if(!state.orders.length){setHTML(el,head+'<div class="panel login-prompt"><b>NO ORDERS YET</b><p>还没有订单，去选一场喜欢的电影吧。</p><a class="btn btn-primary" href="#movies">去选座购票</a></div>');return}
 setHTML(el,head+'<div class="orders-grid">'+state.orders.map(orderTicket).join('')+'</div>')
}

function scheduleStateText(s,now=serverNow()){return s.start<=now?'已开场':s.movieStatus==='已下映'?'影片已下映':'未开场'}
function filteredSchedules(){
 const f=state.scheduleFilters,now=serverNow(),q=f.q.trim().toLowerCase()
 return state.schedules.filter(s=>{
  if(f.movie&&s.movie!==+f.movie)return false
  if(f.cinema&&s.cinema!==+f.cinema)return false
  if(f.hall&&s.hall!==+f.hall)return false
  if(f.status&&scheduleStateText(s,now)!==f.status)return false
  if(q&&![s.title,s.cinemaName,s.hallName,String(s.id),dateShort(s.start)+' '+timeOnly(s.start)].some(x=>String(x||'').toLowerCase().includes(q)))return false
  return true
 }).sort((a,b)=>{
  const af=a.start>now,bf=b.start>now
  if(af!==bf)return af?-1:1
  return af?a.start-b.start:b.start-a.start
 })
}
function scheduleRowHtml(s,now){
 const canDel=s.start>now&&!s.orderCount
 const reason=s.start<=now?'已开场，不可删除':s.orderCount?'已有订单记录，不可删除':''
 return '<tr><td>'+s.id+'</td><td>'+esc(s.title)+'</td><td>'+esc(s.cinemaName)+' · '+esc(s.hallName)+'</td><td>'+dateShort(s.start)+' '+timeOnly(s.start)+'</td><td>'+scheduleStateText(s,now)+'</td><td>'+s.locked+'</td><td>'+s.sold+'</td><td>'+money(s.revenue)+'</td><td><div class="table-actions"><button type="button" class="table-btn danger" data-schedule-delete="'+s.id+'" '+(canDel?'':'disabled title="'+esc(reason)+'"')+'>删除</button></div></td></tr>'
}
function scheduleHallOptions(){
 const f=state.scheduleFilters,halls=state.all.halls
 const list=f.cinema?halls.filter(h=>h.cinema===+f.cinema):halls
 return '<option value="">全部影厅</option>'+list.map(h=>'<option value="'+h.id+'"'+(+f.hall===h.id?' selected':'')+'>'+esc(f.cinema?h.name:h.name+' · '+h.cinemaName)+'</option>').join('')
}
function renderScheduleTableBody(){
 const tbody=$('#scheduleTbody'),count=$('#scheduleCount')
 if(!tbody||!count)return
 const now=serverNow(),list=filteredSchedules()
 count.textContent=list.length===state.schedules.length?state.schedules.length+' 个场次':list.length+' / '+state.schedules.length+' 个场次'
 setHTML(tbody,list.map(s=>scheduleRowHtml(s,now)).join('')||'<tr><td colspan="9">'+(state.schedules.length?'没有符合条件的排片':'暂无排片数据')+'</td></tr>')
}

function renderAdmin(){
 const sec=$('#admin'),el=$('#adminContent'),u=state.all.user
 const staff=u&&STAFF.includes(u.role)
 sec.hidden=!staff
 if(!staff){setHTML(el,'');queueScrollSpy();return}
 const isAdmin=u.role==='平台管理员'
 const {movies,halls,cinemas,shows}=state.all
 const activeMovies=movies.filter(m=>m.status!=='已下映')
 const sfS=state.scheduleFilters
 if(sfS.movie&&!state.schedules.some(s=>s.movie===+sfS.movie))sfS.movie=''
 if(sfS.cinema&&!cinemas.some(c=>c.id===+sfS.cinema))sfS.cinema=''
 if(sfS.hall&&!halls.some(h=>h.id===+sfS.hall&&(!sfS.cinema||h.cinema===+sfS.cinema)))sfS.hall=''
 const movieOpts=sel=>'<option value="0">新增影片</option>'+movies.map(m=>'<option value="'+m.id+'"'+(m.id===sel?' selected':'')+'>'+esc(m.title)+'</option>').join('')
 const cinemaOpts=cinemas.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('')
 const hallOpts=halls.map(h=>'<option value="'+h.id+'">'+esc((h.cinemaName?h.cinemaName+' · ':'')+h.name)+'</option>').join('')
 const showOpts='<option value="0">新增场次</option>'+shows.slice().sort((a,b)=>a.start-b.start).map(s=>{const m=movieOf(s.movie);return '<option value="'+s.id+'">场次 '+s.id+' · '+dateTime(s.start)+' · '+esc(m?m.title:'')+'</option>'}).join('')
 const movieForm='<form id="movie" class="admin-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>MOVIE_LIBRARY.EXE</span><span class="panel-bar-right">新增 / 编辑影片</span></div><div class="admin-form">'
  +'<label class="field"><span>影片维护</span><select name="id">'+movieOpts(0)+'</select></label>'
  +'<label class="field"><span>片名</span><input name="title" required maxlength="60"></label>'
  +'<label class="field"><span>类型</span><input name="genre" required maxlength="60" placeholder="用空格或顿号分隔"></label>'
  +'<label class="field"><span>导演（可留空）</span><input name="director" maxlength="40" placeholder="可留空"></label>'
  +'<label class="field"><span>片长 / 分钟</span><input name="duration" type="number" min="1" max="600" required></label>'
  +'<label class="field grow"><span>影片简介（可留空）</span><textarea name="intro" maxlength="500" rows="3" placeholder="展示在影片详情弹窗中的剧情简介"></textarea></label>'
  +'<label class="field grow"><span>封面地址（可留空，使用默认封面）</span><input name="poster" maxlength="300" placeholder="/posters/642.png 或 https://…"></label>'
  +'<div class="poster-preview"><img id="moviePosterPreview" src="'+DEFAULT_POSTER+'" alt="封面预览"><div><b>封面预览</b><span>支持以 / 开头的站内路径或 http(s) 图片链接；留空时使用默认封面。</span></div></div>'
  +'<button class="btn btn-primary btn-sm" type="submit">保存影片</button></div></form>'
 const cinemaForm='<form id="cinema" class="admin-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>CINEMA_REGISTRY.EXE</span><span class="panel-bar-right">新增影院</span></div><div class="admin-form">'
  +'<label class="field"><span>影院名称</span><input name="name" required maxlength="40" placeholder="如 光帧二号店"></label>'
  +'<label class="field"><span>影院地址</span><input name="address" required maxlength="100" placeholder="如 六分街 24 号"></label>'
  +'<button class="btn btn-primary btn-sm" type="submit">保存影院</button></div></form>'
 const hallForm='<form id="hall" class="admin-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>HALL_BUILDER.EXE</span><span class="panel-bar-right">新增影厅并生成座位</span></div><div class="admin-form">'
  +'<label class="field"><span>所属影院</span><select name="cinema">'+cinemaOpts+'</select></label>'
  +'<label class="field"><span>影厅名称</span><input name="name" required maxlength="40" placeholder="如 5 号激光厅"></label>'
  +'<label class="field"><span>座位数</span><input name="capacity" type="number" min="1" max="260" value="60" required></label>'
  +'<button class="btn btn-primary btn-sm" type="submit">保存影厅</button></div></form>'
 const dateMap=new Map(),nowT=serverNow()
 for(let i=0;i<=20;i++){const t=nowT+i*86400000,k=dateKey(t);dateMap.set(k,dateShort(t)+' '+dateWeek(t)+(i===0?' · 今天':i===1?' · 明天':''))}
 shows.forEach(s=>{const k=dateKey(s.start);if(!dateMap.has(k))dateMap.set(k,dateShort(s.start)+' '+dateWeek(s.start))})
 const dateOpts=[...dateMap.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')
 const timeSet=new Set(TIME_SLOTS);shows.forEach(s=>timeSet.add(timeOnly(s.start)))
 const timeOpts=[...timeSet].sort().map(t=>'<option value="'+t+'">'+t+'</option>').join('')
 const scheduleForm='<form id="schedule" class="admin-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>SCHEDULE_EDITOR.EXE</span><span class="panel-bar-right">排片管理</span></div><div class="admin-form">'
  +'<label class="field"><span>场次</span><select name="id">'+showOpts+'</select></label>'
  +'<label class="field"><span>影片</span><select name="movie">'+activeMovies.map(m=>'<option value="'+m.id+'">'+esc(m.title)+'</option>').join('')+'</select></label>'
  +'<label class="field"><span>影厅</span><select name="hall">'+hallOpts+'</select></label>'
  +'<label class="field"><span>开场日期</span><select name="date">'+dateOpts+'</select></label>'
  +'<label class="field"><span>开场时间</span><select name="time">'+timeOpts+'</select></label>'
  +'<label class="field"><span>票价（元）</span><input name="price" type="number" step=".01" min=".01" required></label>'
  +'<button class="btn btn-primary btn-sm" type="submit">保存排片</button></div></form>'
 const nowS=serverNow(),schedList=filteredSchedules()
 const scheduleRows=schedList.map(s=>scheduleRowHtml(s,nowS)).join('')
 const schedMovies=[...new Map(state.schedules.map(s=>[s.movie,s.title])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'zh'))
 const filterMovieOpts='<option value="">全部影片</option>'+schedMovies.map(([id,t])=>'<option value="'+id+'"'+(+sfS.movie===id?' selected':'')+'>'+esc(t)+'</option>').join('')
 const filterCinemaOpts='<option value="">全部影院</option>'+cinemas.map(c=>'<option value="'+c.id+'"'+(+sfS.cinema===c.id?' selected':'')+'>'+esc(c.name)+'</option>').join('')
 const filterStatusOpts=[['','全部状态'],['未开场','未开场'],['已开场','已开场'],['影片已下映','影片已下映']].map(([v,t])=>'<option value="'+v+'"'+(sfS.status===v?' selected':'')+'>'+t+'</option>').join('')
 const scheduleCountText=schedList.length===state.schedules.length?state.schedules.length+' 个场次':schedList.length+' / '+state.schedules.length+' 个场次'
 const scheduleTable='<div class="admin-card admin-table-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>SCHEDULE_LIST.EXE</span><span class="panel-bar-right" id="scheduleCount">'+scheduleCountText+'</span></div>'
  +'<div class="schedule-filter">'
  +'<div class="schedule-search"><svg><use href="#i-search"></use></svg><input id="scheduleSearch" type="search" placeholder="搜索影片 / 影院 / 影厅 / 场次编号…" autocomplete="off" aria-label="搜索排片"></div>'
  +'<label class="sf-field"><span>影片</span><select id="scheduleFilterMovie">'+filterMovieOpts+'</select></label>'
  +'<label class="sf-field"><span>影院</span><select id="scheduleFilterCinema">'+filterCinemaOpts+'</select></label>'
  +'<label class="sf-field"><span>影厅</span><select id="scheduleFilterHall">'+scheduleHallOptions()+'</select></label>'
  +'<label class="sf-field"><span>状态</span><select id="scheduleFilterState">'+filterStatusOpts+'</select></label>'
  +'<button type="button" class="table-btn" data-act="resetScheduleFilters">重置筛选 ↺</button>'
  +'</div>'
  +'<div class="table-wrap scroll-y"><table class="data"><thead><tr><th>编号</th><th>影片</th><th>影院 / 影厅</th><th>开场</th><th>状态</th><th>锁定</th><th>售出</th><th>收入</th><th>操作</th></tr></thead><tbody id="scheduleTbody">'
  +(scheduleRows||'<tr><td colspan="9">'+(state.schedules.length?'没有符合条件的排片':'暂无排片数据')+'</td></tr>')
  +'</tbody></table></div></div>'
 const showCountByMovie=new Map(),showCountByHall=new Map()
 state.schedules.forEach(s=>{showCountByMovie.set(s.movie,(showCountByMovie.get(s.movie)||0)+1);showCountByHall.set(s.hall,(showCountByHall.get(s.hall)||0)+1)})
 const hallCountByCinema=new Map()
 halls.forEach(h=>hallCountByCinema.set(h.cinema,(hallCountByCinema.get(h.cinema)||0)+1))
 const movieTable=isAdmin?'<div class="admin-card admin-table-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>MOVIE_LIBRARY_LIST.EXE</span><span class="panel-bar-right">'+movies.length+' 部影片</span></div><div class="table-wrap scroll-y"><table class="data"><thead><tr><th>编号</th><th>片名</th><th>类型</th><th>片长</th><th>状态</th><th>场次数</th><th>操作</th></tr></thead><tbody>'
  +(movies.map(m=>{
   const cnt=showCountByMovie.get(m.id)||0,offline=m.status==='已下映'
   return '<tr><td>'+m.id+'</td><td>'+esc(m.title)+'</td><td>'+esc(m.genre)+'</td><td>'+m.duration+' 分钟</td><td><span class="status-tag'+(offline?' off':'')+'">'+esc(m.status||'在映')+'</span></td><td>'+cnt+'</td><td><div class="table-actions">'
    +(offline?'<button type="button" class="table-btn" data-movie-online="'+m.id+'">上架</button>':'<button type="button" class="table-btn" data-movie-offline="'+m.id+'">下映</button>')
    +'<button type="button" class="table-btn danger" data-movie-delete="'+m.id+'" '+(cnt?'disabled title="该影片仍存在场次记录"':'')+'>删除</button></div></td></tr>'
  }).join('')||'<tr><td colspan="7">暂无影片</td></tr>')
  +'</tbody></table></div></div>':''
 const cinemaTable=isAdmin?'<div class="admin-card admin-table-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>CINEMA_LIST.EXE</span><span class="panel-bar-right">'+cinemas.length+' 家影院</span></div><div class="table-wrap"><table class="data"><thead><tr><th>编号</th><th>影院名称</th><th>地址</th><th>影厅数</th><th>操作</th></tr></thead><tbody>'
  +(cinemas.map(c=>{
   const cnt=hallCountByCinema.get(c.id)||0
   return '<tr><td>'+c.id+'</td><td>'+esc(c.name)+'</td><td>'+esc(c.address||'')+'</td><td>'+cnt+'</td><td><div class="table-actions"><button type="button" class="table-btn danger" data-cinema-delete="'+c.id+'" '+(cnt?'disabled title="请先删除该影院下的影厅"':'')+'>删除</button></div></td></tr>'
  }).join('')||'<tr><td colspan="5">暂无影院</td></tr>')
  +'</tbody></table></div></div>':''
 const hallTable=isAdmin?'<div class="admin-card admin-table-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>HALL_LIST.EXE</span><span class="panel-bar-right">'+halls.length+' 个影厅</span></div><div class="table-wrap"><table class="data"><thead><tr><th>编号</th><th>所属影院</th><th>影厅名称</th><th>座位数</th><th>场次数</th><th>操作</th></tr></thead><tbody>'
  +(halls.map(h=>{
   const cnt=showCountByHall.get(h.id)||0
   return '<tr><td>'+h.id+'</td><td>'+esc(h.cinemaName||'')+'</td><td>'+esc(h.name)+'</td><td>'+(h.capacity??'--')+'</td><td>'+cnt+'</td><td><div class="table-actions"><button type="button" class="table-btn danger" data-hall-delete="'+h.id+'" '+(cnt?'disabled title="该影厅存在场次记录，不可删除"':'')+'>删除</button></div></td></tr>'
  }).join('')||'<tr><td colspan="6">暂无影厅</td></tr>')
  +'</tbody></table></div></div>':''
 const ordersTable=isAdmin?'<div class="admin-card admin-table-card"><div class="panel-bar"><span class="bar-dots"><i></i><i></i><i></i></span><span>ALL_ORDERS.LOG</span><span class="panel-bar-right">'+state.allOrders.length+' 笔订单</span></div><div class="table-wrap"><table class="data"><thead><tr><th>用户</th><th>影片</th><th>开场</th><th>影院 / 影厅</th><th>状态</th><th>金额</th></tr></thead><tbody>'
  +(state.allOrders.map(o=>'<tr><td>'+esc(o.userName)+'</td><td>'+esc(o.title)+'</td><td>'+dateShort(o.start)+' '+timeOnly(o.start)+'</td><td>'+esc((o.cinemaName||'')+' · '+o.hallName)+'</td><td>'+esc(o.state)+'</td><td>'+money(o.total)+'</td></tr>').join('')||'<tr><td colspan="6">暂无订单</td></tr>')
  +'</tbody></table></div></div>':''
 const adminHtml='<div class="sec-head"><span class="sec-index">04</span><div class="sec-title"><h2>'+(isAdmin?'平台管理':'排片管理')+' <span style="color:var(--lime)">/</span> ADMIN CONSOLE</h2><p><b>'+(isAdmin?'PLATFORM':'CINEMA')+'</b> · '+(isAdmin?'跨影院管理 · 影片库 · 全部订单':'本影院排片与场次统计')+'</p></div><span class="sec-line"></span><span class="sec-note">当前身份：'+esc(u.name)+' · '+esc(u.role)+'</span></div>'
  +'<div class="admin-grid'+(isAdmin?'':' single')+'">'+(isAdmin?'<div class="admin-col admin-col-main">'+movieForm+'</div><div class="admin-col admin-col-side">'+cinemaForm+hallForm+scheduleForm+'</div>':scheduleForm)+'</div>'
  +scheduleTable+movieTable+cinemaTable+hallTable+ordersTable
 if(!setHTML(el,adminHtml)){queueScrollSpy();return}
 if(isAdmin){
  const mf=$('#movie')
  if(mf){
   const pv=$('#moviePosterPreview')
   const syncPreview=()=>{
    if(!pv)return
    const id=+mf.elements.id.value,val=(mf.elements.poster.value||'').trim()
    pv.onerror=()=>{if(pv.getAttribute('src')!==DEFAULT_POSTER){pv.onerror=null;pv.src=DEFAULT_POSTER}}
    pv.src=val||(id>=1&&id<=4?'/'+id+'.svg':DEFAULT_POSTER)
   }
   mf.elements.poster.addEventListener('input',syncPreview)
   mf.elements.id.onchange=e=>{const m=state.all.movies.find(x=>x.id===+e.target.value);['title','genre','director','duration','intro','poster'].forEach(k=>mf.elements[k].value=m?(m[k]??''):'');syncPreview()}
   syncPreview()
  }
 }
 const sf=$('#schedule')
 if(sf){
  sf.elements.date.value=dateKey(serverNow()+86400000)
  sf.elements.time.value='19:30'
  sf.elements.id.onchange=e=>{
   const s=state.all.shows.find(x=>x.id===+e.target.value),f=sf.elements
   if(s){
    if(![...f.movie.options].some(o=>+o.value===s.movie)){const mv=movieOf(s.movie),o=document.createElement('option');o.value=s.movie;o.textContent=(mv?mv.title:'')+'（已下映）';f.movie.appendChild(o)}
    f.movie.value=s.movie;f.hall.value=s.hall;f.price.value=s.price/100
    f.date.value=dateKey(s.start)
    const tm=timeOnly(s.start)
    if(![...f.time.options].some(o=>o.value===tm)){const o=document.createElement('option');o.value=tm;o.textContent=tm;f.time.appendChild(o)}
    f.time.value=tm
   }else{f.date.value=dateKey(serverNow()+86400000);f.time.value='19:30'}
  }
 }
 const ss=$('#scheduleSearch')
 if(ss){
  ss.value=sfS.q
  ss.addEventListener('input',()=>{sfS.q=ss.value;renderScheduleTableBody()})
  $('#scheduleFilterMovie').addEventListener('change',e=>{sfS.movie=e.target.value;renderScheduleTableBody()})
  $('#scheduleFilterCinema').addEventListener('change',e=>{
   sfS.cinema=e.target.value
   if(sfS.hall&&sfS.cinema&&!state.all.halls.some(h=>h.id===+sfS.hall&&h.cinema===+sfS.cinema))sfS.hall=''
   const hs=$('#scheduleFilterHall');setHTML(hs,scheduleHallOptions());hs.value=sfS.hall
   renderScheduleTableBody()
  })
  $('#scheduleFilterHall').addEventListener('change',e=>{sfS.hall=e.target.value;renderScheduleTableBody()})
  $('#scheduleFilterState').addEventListener('change',e=>{sfS.status=e.target.value;renderScheduleTableBody()})
 }
 queueScrollSpy()
}

async function handleAdminSubmit(e){
 e.preventDefault()
 const f=e.target,id=f.getAttribute('id'),b=Object.fromEntries(new FormData(f))
 if(b.id!==undefined)b.id=+b.id
 if(id==='movie')b.duration=+b.duration
 else if(id==='hall'){b.cinema=+b.cinema;b.capacity=+b.capacity}
 else if(id==='schedule'){b.hall=+b.hall;b.movie=+b.movie;b.price=Math.round(+b.price*100);b.start=b.date+'T'+b.time;delete b.date;delete b.time}
 try{await api(id,b);await refreshAll();toast('已保存')}
 catch(err){toast(err.message,true)}
}

function openAuth(){
 const m=$('#authModal');m.hidden=false;$('#authError').textContent='';$('#auth').reset()
 setTimeout(()=>$('#auth').elements.name.focus(),30)
}
function closeAuth(){$('#authModal').hidden=true;$('#authError').textContent=''}
function openPassword(){
 if(!state.all.user)return openAuth()
 const m=$('#passwordModal');m.hidden=false;$('#passwordError').textContent='';$('#password').reset()
 setTimeout(()=>$('#password').elements.oldPassword.focus(),30)
}
function closePassword(){$('#passwordModal').hidden=true;$('#passwordError').textContent=''}

async function selectShow(id){
 if(state.currentShow!==id){
  state.currentShow=id;state.selection=[]
  state.map=await api('map',{show:id})
 }
 renderMovies();renderBooking();setActiveNav('booking')
 $('#booking').scrollIntoView({behavior:'smooth',block:'start'})
}
function renderMovieModal(){
 const body=$('#movieModalBody');if(!body)return
 const md=state.movieDetail,m=movieOf(md.id)
 if(!m){closeMovie();return}
 const meta=movieMeta(m),all=state.all.shows.filter(s=>s.movie===m.id).sort((a,b)=>a.start-b.start)
 const cinemas=[...new Map(all.map(s=>[s.cinema,s.cinemaName])).entries()]
 const dates=[...new Map(all.map(s=>[dateKey(s.start),dateShort(s.start)+' '+dateWeek(s.start)])).entries()].sort((a,b)=>a[0]<b[0]?-1:1)
 if(md.cinema&&!cinemas.some(([id])=>id===+md.cinema))md.cinema=''
 if(md.date&&!dates.some(([k])=>k===md.date))md.date=''
 const shows=all.filter(s=>(!md.cinema||s.cinema===+md.cinema)&&(!md.date||dateKey(s.start)===md.date))
 const chip=(attr,val,label,active)=>'<button type="button" class="detail-chip'+(active?' is-active':'')+'" '+attr+'="'+esc(val)+'">'+esc(label)+'</button>'
 const info=[m.genre,m.duration+' 分钟',m.director?'导演 '+m.director:''].filter(Boolean).map(esc).join(' / ')
 setHTML(body,'<div class="movie-detail-top">'
  +'<div class="movie-detail-poster"><img src="'+esc(poster(m))+'" alt="《'+esc(m.title)+'》海报"></div>'
  +'<div class="movie-detail-info">'
  +'<span class="eyebrow">'+esc(meta.flag||'NOW SHOWING')+' <em>/ '+esc(meta.en||'')+'</em></span>'
  +'<h2 class="movie-detail-title" id="movieModalTitle">'+esc(m.title)+'</h2>'
  +'<p class="movie-detail-meta">'+info+(meta.rating?' · 评分 '+esc(meta.rating):'')+'</p>'
  +'<p class="movie-detail-intro">'+esc(m.intro||'暂无剧情简介。')+'</p>'
  +'</div></div>'
  +'<div class="movie-detail-section">'
  +'<div class="movie-detail-section-head"><b>选择场次 / SHOWTIMES</b><span>'+shows.length+' / '+all.length+' 场</span></div>'
  +'<div class="movie-detail-filter-row"><span>影院</span>'+chip('data-mdetail-cinema','','全部影院',!md.cinema)+cinemas.map(([id,name])=>chip('data-mdetail-cinema',String(id),name,+md.cinema===id)).join('')+'</div>'
  +'<div class="movie-detail-filter-row"><span>时间</span>'+chip('data-mdetail-date','','全部日期',!md.date)+dates.map(([k,v])=>chip('data-mdetail-date',k,v,md.date===k)).join('')+'</div>'
  +'<div class="movie-detail-shows">'+(shows.length?shows.map(s=>'<button type="button" class="showtime" data-detail-show="'+s.id+'"><span class="st-time">'+dateShort(s.start)+' '+dateWeek(s.start)+' '+timeOnly(s.start)+'</span><span class="st-hall" title="'+esc((s.cinemaName||'')+' · '+s.hallName)+'">'+esc((s.cinemaName?s.cinemaName+' · ':'')+s.hallName)+' · 余 '+s.remaining+'</span><b class="st-price">'+money(s.price)+'</b></button>').join(''):'<div class="detail-empty">该影院 / 时间下暂无可选场次，请调整筛选条件。</div>')+'</div>'
  +'</div>')
}
function openMovieDetail(id){
 if(!movieOf(+id))return
 state.movieDetail={id:+id,cinema:'',date:''}
 renderMovieModal()
 $('#movieModal').hidden=false
}
function closeMovie(){$('#movieModal').hidden=true}

function toggleSeat(seatId){
 const seat=state.map.find(x=>x.seat===seatId)
 if(!seat||seat.state!=='可售')return
 if(state.selection.includes(seatId))state.selection=state.selection.filter(i=>i!==seatId)
 else if(state.selection.length>=6)return toast('每单最多选择 6 个座位',true)
 else state.selection.push(seatId)
 renderBooking()
}
async function buy(){
 if(!state.selection.length)return toast('请先选择座位',true)
 if(!state.all.user){openAuth();return}
 await api('reserve',{show:state.currentShow,seats:state.selection})
 state.selection=[]
 await refreshAll()
 toast('选座成功，订单已生成，请在 5 分钟内支付')
 setActiveNav('orders')
 $('#orders').scrollIntoView({behavior:'smooth',block:'start'})
}
async function payOrder(id){
 await api('pay',{id})
 await refreshAll()
 toast('支付成功，电子票已出票')
 setActiveNav('orders')
}
async function refundOrder(id){
 await api('refund',{id})
 await refreshAll()
 toast('退票成功，票款原额退回（模拟）')
 setActiveNav('orders')
}
async function logout(){
 await api('logout')
 sessionStorage.removeItem('key24')
 state.all.user=null;state.orders=[];state.schedules=[];state.allOrders=[]
 await refreshAll()
 toast('已退出登录')
 setActiveNav('movies')
}
async function runFilters(){
 state.page=1
 try{await applyFilters();renderFilterChips();renderMovies();renderBooking()}
 catch(err){toast(err.message,true)}
}

function tickCountdowns(){
 $$('[data-until]').forEach(el=>{
  const left=Math.ceil((+el.dataset.until-serverNow())/1000)
  if(left>0){el.textContent='剩余 '+Math.floor(left/60)+' 分 '+String(left%60).padStart(2,'0')+' 秒';return}
  if(el.dataset.done)return
  el.dataset.done='1'
  if(!state.expiring){
   state.expiring=true
   refreshAll().then(()=>{state.expiring=false;toast('超时未支付订单已取消')}).catch(()=>{state.expiring=false})
  }
 })
}

document.addEventListener('click',async e=>{
 if(!e.target.closest('#themeDock'))setThemeMenu(false)
 if(e.target.id==='authModal'){closeAuth();return}
 if(e.target.id==='passwordModal'){closePassword();return}
 if(e.target.id==='movieModal'){closeMovie();return}
 if(e.target.closest('.side-nav-top')){e.preventDefault();window.scrollTo({top:0,behavior:'smooth'});return}
 if(e.target.closest('#heroBookBtn')&&state.heroShowId){e.preventDefault();try{await selectShow(state.heroShowId)}catch(err){toast(err.message,true)};return}
 const nav=e.target.closest('[data-nav]')
 if(nav)setActiveNav(nav.dataset.nav)
 const mdBtn=e.target.closest('[data-movie-detail]')
 const actionBtn=e.target.closest('button')
 if(mdBtn&&(!actionBtn||actionBtn.dataset.movieDetail!==undefined)){openMovieDetail(+mdBtn.dataset.movieDetail);return}
 const btn=actionBtn;if(!btn)return
 const ds=btn.dataset
 try{
  if(ds.detailShow){closeMovie();await selectShow(+ds.detailShow);return}
  if(ds.mdetailCinema!==undefined){state.movieDetail.cinema=ds.mdetailCinema;renderMovieModal();return}
  if(ds.mdetailDate!==undefined){state.movieDetail.date=ds.mdetailDate;renderMovieModal();return}
  if(ds.act==='closeMovie'){closeMovie();return}
  if(ds.themeOpt){applyTheme(ds.themeOpt,{announce:true});setThemeMenu(false);return}
  if(ds.act==='toggleThemeMenu'){setThemeMenu($('#themeMenu').hidden);return}
  if(ds.act==='toggleMusic'){await toggleMusic();return}
  if(ds.filter!==undefined){
   state.filters[ds.filter]=ds.value||''
   if(ds.filter==='cinema'){
    const f=state.filters
    if(f.hall&&f.cinema&&!state.all.halls.some(h=>h.id===+f.hall&&h.cinema===+f.cinema))f.hall=''
   }
   await runFilters();return
  }
  if(ds.page!==undefined){
   const p=+ds.page
   if(p<1||p>state.totalPages||p===state.page)return
   state.page=p;renderMovies()
   const grid=$('#movieGrid');if(grid)grid.scrollIntoView({behavior:'smooth',block:'start'})
   return
  }
  if(ds.show){await selectShow(+ds.show);return}
  if(ds.seat!==undefined){toggleSeat(+ds.seat);return}
  if(ds.pay){await payOrder(ds.pay);return}
  if(ds.refund){if(!confirm('确认整单退票？全部电子票将失效。'))return;await refundOrder(ds.refund);return}
  if(ds.act==='login'){openAuth();return}
  if(ds.act==='closeAuth'){closeAuth();return}
  if(ds.act==='openPassword'){openPassword();return}
  if(ds.act==='closePassword'){closePassword();return}
  if(ds.act==='logout'){await logout();return}
  if(ds.act==='resetFilters'){state.filters={q:'',genre:'',date:'',price:'',hall:'',cinema:''};await runFilters();return}
  if(ds.act==='resetScheduleFilters'){
   const sf=state.scheduleFilters
   sf.q='';sf.movie='';sf.cinema='';sf.hall='';sf.status=''
   const s=$('#scheduleSearch');if(s)s.value=''
   ;['#scheduleFilterMovie','#scheduleFilterCinema','#scheduleFilterState'].forEach(k=>{const el=$(k);if(el)el.value=''})
   const hs=$('#scheduleFilterHall');if(hs){setHTML(hs,scheduleHallOptions());hs.value=''}
   renderScheduleTableBody();return
  }
  if(ds.act==='buy'){await buy();return}
  if(ds.scheduleDelete!==undefined){if(!confirm('确认删除该排片？删除后不可恢复。'))return;await api('scheduleDelete',{id:+ds.scheduleDelete});await refreshAll();toast('排片已删除');return}
  if(ds.movieOffline!==undefined){const m=movieOf(+ds.movieOffline);if(!confirm('确认下映《'+(m?m.title:'')+'》？其未来无订单场次将被清理。'))return;const r=await api('movieStatus',{id:+ds.movieOffline,status:'已下映'});await refreshAll();toast('影片已下映'+(r.removed?'，清理 '+r.removed+' 个无订单场次':''));return}
  if(ds.movieOnline!==undefined){await api('movieStatus',{id:+ds.movieOnline,status:'在映'});await refreshAll();toast('影片已重新上架');return}
  if(ds.movieDelete!==undefined){const m=movieOf(+ds.movieDelete);if(!confirm('确认彻底删除《'+(m?m.title:'')+'》？仅无任何场次记录时可删除。'))return;await api('movieDelete',{id:+ds.movieDelete});await refreshAll();toast('影片已删除');return}
  if(ds.cinemaDelete!==undefined){if(!confirm('确认删除该影院？仅当影院下无影厅时可删除。'))return;await api('cinemaDelete',{id:+ds.cinemaDelete});await refreshAll();toast('影院已删除');return}
  if(ds.hallDelete!==undefined){if(!confirm('确认删除该影厅？仅当影厅无场次记录时可删除。'))return;await api('hallDelete',{id:+ds.hallDelete});await refreshAll();toast('影厅已删除');return}
 }catch(err){toast(err.message,true)}
})

$('#movieSearch').addEventListener('input',e=>{
 state.filters.q=e.target.value
 clearTimeout(state.searchTimer)
 state.searchTimer=setTimeout(runFilters,180)
})
$('#movieSearch').addEventListener('keydown',e=>{
 if(e.key==='Enter'){e.preventDefault();clearTimeout(state.searchTimer);runFilters()}
})

document.addEventListener('submit',async e=>{
 const f=e.target,id=f.getAttribute('id')
 if(['movie','cinema','hall','schedule'].includes(id)){e.preventDefault();await handleAdminSubmit(e);return}
 if(id==='password'){
  e.preventDefault()
  const b=Object.fromEntries(new FormData(f)),errEl=$('#passwordError')
  errEl.textContent=''
  if(b.newPassword!==b.confirmPassword){errEl.textContent='两次输入的新密码不一致';return}
  try{
   await api('password',{oldPassword:b.oldPassword,newPassword:b.newPassword})
   f.reset();closePassword()
   toast('密码修改成功，其他设备需使用新密码重新登录')
  }catch(err){errEl.textContent=err.message}
  return
 }
 if(id!=='auth')return
 e.preventDefault()
 const b=Object.fromEntries(new FormData(f)),action=e.submitter?e.submitter.value:'login'
 $('#authError').textContent=''
 try{
  const v=await api(action,b)
  sessionStorage.key24=v.token
  state.all.user={name:v.name,role:v.role}
  f.reset();closeAuth()
  await refreshAll()
  toast((action==='register'?'注册成功，':'')+'欢迎，'+v.name+'（'+v.role+'）')
 }catch(err){$('#authError').textContent=err.message}
})

document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return
 if(!$('#authModal').hidden)closeAuth()
 if(!$('#passwordModal').hidden)closePassword()
 if(!$('#movieModal').hidden)closeMovie()
 setThemeMenu(false)
})
const bgm=$('#bgm')
let bgmTrack=bgm?bgm.getAttribute('src'):''
function syncThemeBgm(themeId){
 if(!bgm)return
 const t=THEMES.find(x=>x.id===themeId)||THEMES[0]
 if(t.bgm===bgmTrack)return
 const wasPlaying=!bgm.paused&&!bgm.ended
 bgmTrack=t.bgm
 bgm.setAttribute('src',t.bgm)
 bgm.load()
 syncMusicBtn()
 if(wasPlaying)bgm.play().catch(()=>{})
}
function syncMusicBtn(){
 const b=$('#musicToggle');if(!b||!bgm)return
 const on=!bgm.paused&&!bgm.ended
 b.classList.toggle('is-playing',on)
 b.setAttribute('aria-pressed',on?'true':'false')
 b.setAttribute('aria-label',on?'暂停背景音乐':'播放背景音乐')
 b.title=on?'暂停背景音乐':'播放背景音乐'
}
async function toggleMusic(){
 if(!bgm)return
 if(bgm.paused){try{await bgm.play()}catch{toast('背景音乐播放失败，请检查音频文件',true);return}}else bgm.pause()
 syncMusicBtn()
}
if(bgm){bgm.volume=0.75;bgm.addEventListener('play',syncMusicBtn);bgm.addEventListener('pause',syncMusicBtn);bgm.addEventListener('ended',syncMusicBtn);syncMusicBtn()}
setInterval(tickCountdowns,1000)

;(async()=>{
 buildMarquee();renderNav();renderThemeMenu();syncThemeBgm(currentTheme())
 try{await refreshAll()}catch(err){toast(err.message,true);renderNav();renderOrders();renderAdmin()}
})()
