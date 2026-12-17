const $ = selector => document.querySelector(selector)
const main = $('main')
const dialog = $('#popup')
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const localTime = t => new Date(t + 28800000).toISOString()
const date = t => localTime(t).slice(0, 10)
const time = t => localTime(t).slice(5, 16).replace('T', ' ')
const money = x => '¥' + (x / 100).toFixed(2).replace(/\.00$/, '')
const paths = {
  eye: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  film: 'M3 4h18v16H3zM8 4v16M16 4v16M3 9h5m8 0h5M3 15h5m8 0h5',
  tape: 'M2 5h20v14H2zM6 9h12v5H6zM9 9v5m6-5v5M8 17h8',
  ticket: 'M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M21 12H3m7-7-7 7 7 7',
  close: 'M5 5l14 14M5 19 19 5',
  calendar: 'M3 5h18v16H3ZM7 3v5m10-5v5M3 11h18',
  hall: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  plus: 'M4 12h16M12 4v16',
  down: 'm6 9 6 6 6-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  exit: 'M10 3H4v18h6M9 12h12m-5-5 5 5-5 5',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7ZM13 14h4v6h-4Z'
}
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="${paths[name]}"/></svg>`
}

let data, filters = {}, current = null, selection = [], tapes, timer, stamp = 0
let page = 'home', nextPage = null, revision = 0
function msg(message) {
  clearTimeout(timer)
  const note = dialog.open ? $('#dialog-note') : $('#note')
  note.textContent = message
  timer = setTimeout(() => { note.textContent = '' }, 4100)
}
async function api(action, body = {}) {
  const response = await fetch('/api/' + action, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Session': sessionStorage.key24 || ''},
    body: JSON.stringify(body)
  })
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 401 && action !== 'login' && !dialog.open) {
      sessionStorage.removeItem('key24')
      data.user = null
      nav()
      login()
    }
    throw Error(result.error)
  }
  return result
}
function opt(pairs) {
  return pairs.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('')
}
function nav() {
  const user = data.user
  const links = [['home', 'film', '影片场次'], ['library', 'tape', '录像带库'], ['orders', 'ticket', '我的订单']]
  if (user?.role === '管理员') links.push(['admin', 'settings', '工作台'])
  $('nav').innerHTML = links.map(([act, type, label]) =>
    `<button data-act="${act}" ${(page === 'pick' ? 'home' : page) === act ? 'aria-current="page"' : ''}>${icon(type)}${label}</button>`).join('')
  $('.account').innerHTML = user
    ? `<div class="profile"><strong>${esc(user.name)}</strong><small>${esc(user.role)}</small></div><button data-act="logout" title="退出登录" aria-label="退出登录">${icon('exit')}</button>`
    : `<button class="lime" data-act="login">${icon('user')}登录 / 注册</button>`
}
function mount(name, html) {
  page = name
  nav()
  main.innerHTML = html
  main.focus({preventScroll: true})
  window.scrollTo(0, 0)
  document.title = $('h1').textContent.trim() + ' · FRAME 24 光帧影院'
}
function select(name, label, options, type = '') {
  return `<label>${type ? icon(type) : ''}${label}<span class="select"><select name="${name}">${opt(options)}</select>${icon('down')}</span></label>`
}
function banner(title, english, info) {
  return `<div class="hero"><div class="wrap">
    <div class="promo"><div class="eyebrow"><i></i> RANDOM PLAY <span>六分街店</span></div>
    <h1>${title}</h1><span class="sticker">${english}</span>
    <div class="summary">${info}</div></div>
    <img src="/cassette.svg" alt="" width="780" height="300" fetchpriority="high">
  </div></div>`
}
function heading(title, code) {
  return `<div class="section-head"><h1>${title}</h1><span>${code}</span></div>`
}
function poster(movie) {
  return movie.id <= 4 ? `<img alt="" src="/${movie.id}.svg" width="300" height="400">`
    : `<div class="placeholder">${icon('film')}${esc(movie.title)}</div>`
}
function card(movie, shows) {
  const price = Math.min(...shows.map(s => s.price))
  return `<article class="movie">
    <div class="art">${poster(movie)}<span class="show-count">${shows.length} 场</span><span class="tag">${esc(movie.genre.replaceAll('、',' / '))}</span></div>
    <div class="details">
      <div class="title"><h2>${esc(movie.title)}</h2><strong>${money(price)}<small> 起</small></strong></div>
      <div class="meta">${icon('clock')}${movie.duration} 分钟<span></span>导演 ${esc(movie.director)}</div>
      <div class="times">${shows.map(s => `<button data-show="${s.id}" ${s.remaining ? '' : 'disabled'} title="${esc(s.hallName)} · 余票 ${s.remaining} 张">
        <small>${date(s.start).slice(5).replace('-', '.')}</small><b>${time(s.start).slice(-5)}</b><span>${s.hall} 号厅</span><strong>${s.remaining ? money(s.price) : '售罄'}</strong>${icon('arrow')}</button>`).join('')}
      </div>
    </div>
  </article>`
}
function drawResults({movies, shows}) {
  const cards = movies.flatMap(movie => {
    const matches = shows.filter(s => s.movie === movie.id)
    return matches.length ? [card(movie, matches)] : []
  })
  $('#count').innerHTML = `<b>${cards.length}</b> 部影片<i></i><b>${shows.length}</b> 个场次`
  $('.grid').innerHTML = cards.join('') ||
    `<div class="empty">${icon('film')}<h2>没有符合条件的场次</h2><p>试试其他日期、影厅或票价区间。</p><button data-act="clear">查看全部场次</button></div>`
}
async function home() {
  const request = ++revision
  const all = await api('list')
  if (request !== revision) return
  data = all
  current = null
  const genres = [...new Set(data.movies.flatMap(m => m.genre.split('、')))]
  const dates = [...new Set(data.shows.map(s => date(s.start)))]
  mount('home', banner('正在热映', 'NOW SHOWING', '<span id="count" role="status"></span>') +
    `<div class="wrap content">
      <form id="filter" class="panel">
        ${select('genre', '影片类型', [['','全部类型'], ...genres.map(g => [g,g])], 'film')}
        ${select('date', '放映日期', [['','全部日期'], ...dates.map(d => [d,d])], 'calendar')}
        ${select('price', '票价区间', [['','全部票价'],['0,3000','30 元以下'],['3000,5000','30 至不足 50 元'],['5000,8000','50 至不足 80 元'],['8000,1000001','80 元及以上']], 'ticket')}
        ${select('hall', '放映影厅', [['','全部影厅'], ...data.halls.map(h => [h.id,h.name])], 'hall')}
        <button class="lime">${icon('search')}查询场次</button>
        <button type="button" class="reset" data-act="reset">${icon('reset')}重置</button>
      </form>
      <div class="grid"></div>
    </div>`)
  for (const key of Object.keys(filters)) $('#filter').elements[key].value = filters[key]
  if (Object.values(filters).some(Boolean)) await results()
  else drawResults(all)
}
async function results() {
  const request = ++revision
  filters = Object.fromEntries(new FormData($('#filter')))
  const [min,max] = filters.price ? filters.price.split(',').map(Number) : [0,1000001]
  const filtered = await api('list',{...filters,min,max,hall:+filters.hall})
  if (request === revision) drawResults(filtered)
}
async function library() {
  const request = ++revision
  if (!tapes) {
    const response = await fetch('/tapes/movies.json')
    if (!response.ok) throw Error('片库读取失败，请稍后重试')
    tapes = (await response.json()).movies
  }
  if (request !== revision) return
  const genres = [...new Set(tapes.map(t => t.genre))]
  mount('library', banner('录像带库', 'VIDEO CLUB', `店藏 ${tapes.length} 部录像带　 /　仅供浏览`) +
    `<div class="wrap content"><form id="browse" class="panel">
      <label>${icon('search')}搜索录像带<input name="keyword" type="search" placeholder="输入影片名称"></label>
      ${select('genre','影片类型',[['','全部类型'], ...genres.map(g => [g,g])], 'film')}
      <button type="reset">${icon('reset')}重置</button>
    </form><div class="shelf"></div></div>`)
  const form = $('#browse')
  function update() {
    const {keyword,genre} = form.elements
    const found = tapes.filter(m => (!genre.value || m.genre === genre.value) && m.title.includes(keyword.value.trim()))
    $('.shelf').innerHTML = found.map(m => `<button data-tape="${m.id}"><img loading="lazy" src="/tapes/posters/${m.id}.png" alt="">
      <strong>${esc(m.title)}</strong><small>${esc(m.genre)}　 /　 VHS ${m.id}</small></button>`).join('') ||
      '<p class="empty" role="status">没有找到这部录像带，请换个关键词。</p>'
  }
  form.oninput = update
  form.onreset = () => setTimeout(update, 0)
  update()
}
function openPopup(content) {
  $('#note').textContent = ''
  dialog.innerHTML = `<button type="button" class="close" aria-label="关闭" data-act="close">${icon('close')}</button>${content}<div id="dialog-note" role="status"></div>`
  dialog.showModal()
}
function tapeDetail(id) {
  const m = tapes.find(t => t.id === id)
  openPopup(`<div class="tape-detail"><img src="/tapes/posters/${m.id}.png" alt=""><div>
    <small>RANDOM PLAY　/　VHS ${m.id}</small><h2 id="dialog-title">${esc(m.title)}</h2><b>${esc(m.genre)}</b>
    <p>${esc(m.description || m.synopsis)}</p></div></div>`)
}
function login() {
  openPopup(`<div class="auth-head">
      <div class="kicker">RANDOM PLAY　/　ID</div>
      <h2 id="dialog-title">影院通行证</h2>
    </div>
    <form id="auth">
      <div class="modes" role="group" aria-label="账号操作">
        <button type="button" data-mode="login" aria-pressed="true">登录</button>
        <button type="button" data-mode="register" aria-pressed="false">注册</button>
      </div>
      <fieldset class="identity"><legend>选择身份</legend>
        <div class="roles">
          <label><input type="radio" name="role" value="观众" checked>
            <span>${icon('user')}观众</span></label>
          <label><input type="radio" name="role" value="管理员">
            <span>${icon('settings')}管理员</span></label>
        </div>
      </fieldset>
      <label>用户名<input name="name" placeholder="请输入用户名" required maxlength="32" autocomplete="username" autofocus></label>
      <label for="auth-password">密码</label><div class="password-field">
        <input id="auth-password" type="password" name="password" placeholder="6～128 个字符" required minlength="6" maxlength="128" autocomplete="current-password">
        <button type="button" id="reveal" aria-label="显示密码" aria-pressed="false">${icon('eye')}</button>
      </div>
      <p id="auth-hint"></p>
      <button class="lime" type="submit" value="login"></button>
    </form>`)
  const form = $('#auth')
  const submit = form.querySelector('[type=submit]')
  const password = form.elements.password
  let mode = 'login'
  function syncAuth() {
    const role = form.elements.role.value
    const registering = mode === 'register'
    for (const btn of form.querySelectorAll('[data-mode]')) {
      btn.setAttribute('aria-pressed', btn.dataset.mode === mode)
    }
    password.autocomplete = registering ? 'new-password' : 'current-password'
    submit.value = mode
    submit.innerHTML = (registering ? '注册并登录' : '登录') + ' · ' + role + icon('arrow')
    $('#auth-hint').textContent = role === '观众'
      ? '观众可在线选座、购票和办理退票。'
      : '管理员可维护影片、编排场次和查看销售统计。'
    $('#dialog-note').textContent = ''
  }
  form.querySelector('.modes').onclick = event => {
    const btn = event.target.closest('[data-mode]')
    if (!btn) return
    mode = btn.dataset.mode
    syncAuth()
  }
  form.querySelector('.roles').onchange = syncAuth
  $('#reveal').onclick = event => {
    const reveal = password.type === 'password'
    password.type = reveal ? 'text' : 'password'
    event.currentTarget.setAttribute('aria-pressed', reveal)
  }
  syncAuth()
}

function confirmRefund(button) {
  const record = button.closest('.order')
  const title = record.querySelector('h2').textContent
  const total = record.querySelector('aside strong').textContent
  openPopup(`<div class="refund-confirm">
    <div class="kicker">FRAME 24　/　REFUND</div>
    <h2 id="dialog-title">确认整单退票？</h2>
    <p>《${esc(title)}》的全部电子票将作废，${esc(total)} 将原额退回。</p>
    <div class="actions">
      <button type="button" data-act="close" autofocus>保留订单</button>
      <button type="button" class="lime" data-confirm-refund="${button.dataset.refund}">确认退票</button>
    </div></div>`)
}
dialog.onclose = () => { nextPage = null }

async function pick(id, previous = []) {
  const request = ++revision
  const [all, seats] = await Promise.all([api('list'), api('map',{show:id})])
  if (request !== revision) return
  data = all
  const show = all.shows.find(s => s.id === id)
  if (!show) {
    await home()
    return msg('场次已停止销售')
  }
  current = id
  const movie = all.movies.find(m => m.id === show.movie)
  const available = seats.filter(s => s.state === '可售')
  selection = previous.filter(n => available.some(s => s.seat === n))
  const layout = seats.map((s,i) => {
    const state = s.state === '已锁定' ? 'lock' : s.state === '已售' ? 'sold' : ''
    return `${i % 10 === 5 ? '<span></span>' : ''}<button aria-label="${s.label}" title="${s.state}" class="seat ${state}" data-seat="${s.seat}" ${state ? 'disabled' : 'aria-pressed="false"'}>${s.label}</button>`
  }).join('')
  mount('pick', `<div class="wrap inside">
    <button class="back" data-act="back">${icon('back')}返回场次</button>
    <div class="booking">
      <section class="panel auditorium">
        <div class="hall-title"><h1>${esc(show.hallName)}</h1><b>余票 ${available.length} / ${seats.length}</b></div>
        <div class="screen">银幕方向</div>
        <div class="map" role="group" aria-label="选择座位">${layout}</div>
        <div class="legend">${[['','可选'],['chosen','已选'],['sold','已售'],['lock','锁定']].map(([type,text]) =>
          `<span><i class="seat ${type}"></i>${text}</span>`).join('')}</div>
      </section>
      <aside class="ticket">
        <div class="stub"><strong>${icon('ticket')} 选座购票</strong>FRAME 24</div>
        <div class="film-info">${poster(movie)}<div><h2>${esc(movie.title)}</h2><b>${time(show.start)}</b><p>${esc(show.hallName)} · ${movie.duration} 分钟</p></div></div>
        <div class="perfs"></div>
        <div class="check"><small>已选座位　/　每单限购 6 张</small><p id="chosen" aria-live="polite"></p>
          <div>成人票　${money(show.price)} × <span id="qty">0</span></div>
          <div class="total">合计金额 <strong class="price">¥0</strong></div>
          <button class="lime" data-act="buy" disabled>确认选座，生成订单 ${icon('arrow')}</button>
          <p class="fine">提交后最多保留 5 分钟，请在开场前支付。开场前至少 30 分钟可整单退票。</p>
          <div class="barcode" aria-hidden="true"></div>
        </div>
      </aside>
    </div></div>`)
  function sync() {
    for (const button of main.querySelectorAll('[data-seat]:enabled')) {
      const active = selection.includes(+button.dataset.seat)
      button.setAttribute('aria-pressed', active)
      button.title = active ? '已选' : '可售'
    }
    $('#chosen').textContent = seats.filter(s => selection.includes(s.seat)).map(s => s.label).join('、') || '请选择座位'
    $('#qty').textContent = selection.length
    $('.price').textContent = money(show.price * selection.length)
    $('[data-act=buy]').disabled = !selection.length
  }
  $('.map').onclick = event => {
    const seat = event.target.closest('button:enabled')
    if (!seat) return
    const key = +seat.dataset.seat
    if (selection.includes(key)) selection = selection.filter(n => n !== key)
    else if (selection.length === 6) return msg('每单最多 6 张')
    else selection.push(key)
    sync()
  }
  sync()
  if (selection.length < previous.length) msg('座位状态已变化，请重新确认')
}
async function orders() {
  if (!data.user) {
    nextPage = 'orders'
    return login()
  }
  const request = ++revision
  const [rows, all] = await Promise.all([api('orders'), api('list')])
  if (request !== revision) return
  data = all
  stamp = Date.now() - data.now
  current = null
  mount('orders', `<div class="wrap inside">${heading('我的订单','MY TICKETS')}
    <p class="hint">开场前至少 30 分钟可整单全额退票。支付及退款均为模拟操作。</p>
    ${rows.map(o => {
      const pending = o.state === '待支付'
      const canReturn = o.state === '已支付' && o.start - data.now >= 1800000
      const tickets = o.items.filter(i => i.ticket).map(i =>
        `<p><b>${i.label}　${i.valid ? '有效票' : '已作废'}</b><code>${i.ticket}</code></p>`).join('')
      return `<article class="order panel">
        <div class="record"><div class="title"><h2>${esc(o.title)}</h2><b class="badge" data-state="${o.state}">${o.state}</b></div>
          <p>${time(o.start)}　 /　 ${esc(o.hallName)}</p><strong>${o.items.map(i => i.label).join('、')}　 ·　 成人票 × ${o.items.length}</strong>
          <div class="numbers"><p>订单号 <code>${o.id}</code></p>${tickets}
          ${o.refund ? `<p>退款编号 <code>${o.refund.id}</code></p>` : ''}</div>
        </div>
        <aside><small>订单金额</small><strong>${money(o.total)}</strong>
          ${pending ? `<span data-until="${o.untilTime}"></span><button class="lime" data-pay="${o.id}">模拟支付</button>` : ''}
          ${canReturn ? `<button data-refund="${o.id}">整单退票</button>` : ''}
          ${o.refund ? `<b>已原额退回 ${money(o.refund.total)}</b>` : ''}
          <div class="barcode"></div>
        </aside>
      </article>`
    }).join('') || `<div class="empty">${icon('ticket')}<h2>暂无订单</h2><button class="lime" data-act="back">查看影片场次</button></div>`}
  </div>`)
  tick()
}
function tick() {
  for (const el of document.querySelectorAll('[data-until]')) {
    const seconds = Math.ceil((+el.dataset.until - Date.now() + stamp) / 1000)
    if (seconds <= 0) {
      orders().catch(err => msg(err.message))
      return
    }
    el.textContent = '剩余 ' + Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒'
  }
}
setInterval(tick, 1000)

async function admin() {
  const request = ++revision
  const [all, rows] = await Promise.all([api('list'), api('stats')])
  if (request !== revision) return
  current = null
  data = all
  const movies = data.movies.map(m => [m.id,m.title])
  const sold = rows.reduce((total, row) => total + row.sold, 0)
  const revenue = rows.reduce((total, row) => total + row.revenue, 0)
  mount('admin', `<div class="wrap inside">
    ${heading('管理员工作台','MANAGEMENT')}
    <form class="panel" id="movie" aria-label="影片维护">
      ${select('id','影片维护',[[0,'新增影片'], ...movies])}
      ${[['title','片名'],['genre','类型'],['director','导演'],['duration','片长（分钟）']].map(([name,text]) =>
        `<label>${text}<input name="${name}" ${name === 'duration' ? 'type="number" min="1" max="600"' : ''} required></label>`).join('')}
      <button>${icon('plus')}保存影片</button>
    </form>
    <form class="panel" id="schedule" aria-label="排片管理">
      ${select('id','场次',[[0,'新增'], ...data.shows.map(s => [s.id,'场次 '+s.id])])}
      ${select('movie','影片',movies)}
      ${select('hall','影厅',data.halls.map(h => [h.id,h.name]))}
      <label>开场时间（北京时间）<input name="start" type="datetime-local" required></label>
      <label>票价（元）<input name="price" type="number" step=".01" min=".01" required></label>
      <button class="lime">${icon('calendar')}保存排片</button>
    </form>
    <div class="stats-head"><h2 id="stats">场次销售统计</h2>
      <div class="totals"><span>场次 <b>${rows.length}</b></span><span>售出 <b>${sold}</b> 张</span><span>总收入 <b>${money(revenue)}</b></span></div>
    </div>
    <div class="panel stats" role="region" aria-labelledby="stats" tabindex="0">
      <table aria-labelledby="stats">
        <thead><tr>${['编号','影片','开场','影厅','锁定','售出','收入'].map(t => '<th scope="col">'+t+'</th>').join('')}</tr></thead>
        <tbody>${rows.map(o => `<tr><td>${o.id}</td><th scope="row">${esc(o.title)}</th><td>${time(o.start)}</td><td>${esc(o.hallName)}</td><td>${o.locked}</td><td>${o.sold}</td><td>${money(o.revenue)}</td></tr>`).join('')}</tbody>
      </table>
    </div>
  </div>`)
  $('#movie').elements.id.onchange = e => {
    const m = data.movies.find(x => x.id === +e.target.value)
    for (const k of ['title','genre','director','duration']) $('#movie').elements[k].value = m?.[k] ?? ''
  }
  $('#schedule').elements.id.onchange = e => {
    const s = data.shows.find(x => x.id === +e.target.value)
    if (!s) return $('#schedule').reset()
    const f = $('#schedule').elements
    f.movie.value = s.movie
    f.hall.value = s.hall
    f.price.value = s.price / 100
    f.start.value = localTime(s.start).slice(0,16)
  }
}

document.addEventListener('submit', async event => {
  event.preventDefault()
  const form = event.target
  const action = form.getAttribute('id') // 管理表单内的 id 控件会遮蔽 form.id
  const body = Object.fromEntries(new FormData(form))
  try {
    if (action === 'filter') return await results()
    if (action === 'browse') return
    if (action === 'auth') {
      const submit = form.querySelector('[type=submit]')
      if (submit.disabled) return
      submit.disabled = true
      let user
      try {
        user = await api(submit.value, body)
      } finally {
        submit.disabled = false
      }
      sessionStorage.key24 = user.token
      data.user = user
      const destination = nextPage
      dialog.close()
      if (destination === 'orders') return await orders()
      if (page === 'pick') return await pick(current, selection)
      if (page === 'library') return nav()
      return await home()
    }
    body.id = +body.id
    if (action === 'movie') body.duration = +body.duration
    else {
      body.hall = +body.hall
      body.movie = +body.movie
      body.price = Math.round(+body.price * 100)
    }
    await api(action, body)
    await admin()
    msg('已保存')
  } catch (err) { msg(err.message) }
})

document.addEventListener('click', async event => {
  const button = event.target.closest('button')
  if (!button) return
  const {act, show, pay, refund, confirmRefund: confirmed, tape} = button.dataset
  try {
    if (show) return await pick(+show)
    if (tape) return tapeDetail(+tape)
    if (act === 'close') return dialog.close()
    if (refund) return confirmRefund(button)
    if (pay || confirmed) {
      button.disabled = true
      try {
        await api(pay ? 'pay' : 'refund', {id:pay || confirmed})
        if (confirmed) dialog.close()
        await orders()
        msg(pay ? '支付成功，电子票已生成' : '退票成功，座位已释放')
      } finally {
        button.disabled = false
      }
      return
    }
    if (act === 'buy') {
      if (!data.user) return login()
      button.disabled = true
      await api('reserve',{show:current,seats:selection})
      return await orders()
    }
    if (act === 'logout') {
      await api('logout')
      sessionStorage.removeItem('key24')
      return await home()
    }
    if (act === 'reset' || act === 'clear') {
      filters = {}
      return await home()
    }
    if (act) await ({home, back:home, orders, login, admin, library})[act]()
  } catch (err) {
    msg(err.message)
    if (act === 'buy' && current) {
      button.disabled = false
      if (!dialog.open) pick(current).catch(error => msg(error.message))
    }
  }
})
home().catch(err => {
  main.innerHTML = '<div class="empty"><p>暂时无法加载场次</p><button data-act="home">重试</button></div>'
  msg(err.message)
})
