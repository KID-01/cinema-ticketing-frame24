#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const REQUIRED_TITLES = ['霓虹回声', '午夜放映室', '夏日过载', '空白帧']
const EXTRA_COUNT = 8
const MAX_COUNT = 200
const PRICES = [3500, 3900, 4200, 4500, 4900, 5200, 5500, 5900, 6500]
const VALID_ORDER_STATES = new Set(['已支付', '待支付', '已取消', '已退款'])
const DEFAULT_DAYS = 7

function usage() {
  console.log(`用法：node scripts/random-schedule.cjs [选项]

场次保留选项（重排模式下生效，可组合使用）：
  --keep, -k <编号/区间...>     保留指定场次，支持单个、逗号/空格分隔及区间（如 1-5,10,12-14）
  --keep-from <YYYY-MM-DD>      保留放映日期 >= 该日期的场次（北京时间）
  --keep-to <YYYY-MM-DD>        保留放映日期 <= 该日期的场次（北京时间）
  --keep-with-orders            保留所有（经订单筛选后）仍有订单的场次

订单保留选项（重排模式下生效，可组合使用）：
  --keep-order <订单ID/前缀...> 强制保留匹配的订单（所属场次自动连带保留）
  --keep-order-state <状态...>  仅保留指定状态的订单：已支付 / 待支付 / 已取消 / 已退款
  --keep-order-from <日期>      仅保留下单日期 >= YYYY-MM-DD 的订单（北京时间）
  --keep-order-to <日期>        仅保留下单日期 <= YYYY-MM-DD 的订单（北京时间）
  说明：保留场次内被筛除的订单会删除并同步释放其占用座位回「可售」；
        若未传任何场次保留选项，订单条件会作用于全库订单并自动保留匹配订单所属场次。

生成控制选项：
  --count, -n <数量>            指定新建场次数量（0～${MAX_COUNT}，默认按 4 部必排 + 随机 8 部）
  --append, -a                  追加模式：保留全部现有场次和订单且不重编号，直接向后新增
  --no-required                 不强制优先补齐 4 部必排影片，纯从在映影片中随机抽选
  --days <天数>                 新场次随机分布的未来天数（1～60，默认 ${DEFAULT_DAYS}）
  --db <路径>                   指定 SQLite 数据库路径（默认 database/cinema.sqlite）
  --help, -h                    显示此帮助信息

示例：
  npm run random-schedule                                       # 清空重排 12 场
  npm run random-schedule -- --keep 1-5,10                      # 保留 1~5 和 10 号场次并重排
  npm run random-schedule -- --keep-from 2026-12-23 --keep-to 2026-12-25
  npm run random-schedule -- --keep-with-orders --keep-order-state 已支付,待支付
  npm run random-schedule -- --keep-order ab12,cd34 --count 6   # 保留指定订单并新建 6 场
  npm run random-schedule -- --append --count 5                 # 不删数据，追加 5 场新排片`)
}

function splitTokens(raw) {
  return String(raw).split(/[\s,，]+/).filter(Boolean)
}

function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function addKeepShows(list, raw) {
  const parts = splitTokens(raw)
  if (!parts.length) throw Error('--keep 缺少场次编号或区间')
  for (const p of parts) {
    const rangeMatch = p.match(/^(\d+)[-~～](\d+)$/)
    if (rangeMatch) {
      const a = Number(rangeMatch[1])
      const b = Number(rangeMatch[2])
      if (a <= 0 || b <= 0) throw Error('无效的场次区间：' + p)
      if (a > b) throw Error('场次区间起点不能大于终点：' + p)
      if (b - a > 10000) throw Error('场次区间过大：' + p)
      for (let id = a; id <= b; id++) list.push(id)
      continue
    }
    if (!/^\d+$/.test(p) || +p <= 0) throw Error('无效的场次编号或区间：' + p)
    list.push(+p)
  }
}

function addKeepOrders(list, raw) {
  const parts = splitTokens(raw)
  if (!parts.length) throw Error('--keep-order 缺少订单编号或前缀')
  for (const p of parts) {
    if (!/^[a-zA-Z0-9_-]+$/.test(p)) throw Error('无效的订单编号或前缀：' + p)
    list.push(p.toLowerCase())
  }
}

function addOrderStates(list, raw) {
  const parts = splitTokens(raw)
  if (!parts.length) throw Error('--keep-order-state 缺少订单状态')
  for (const p of parts) {
    if (!VALID_ORDER_STATES.has(p)) {
      throw Error('无效的订单状态：' + p + '（可选：已支付、待支付、已取消、已退款）')
    }
    list.push(p)
  }
}

function parseArgs(argv) {
  const opts = {
    keep: [],
    keepFrom: null,
    keepTo: null,
    keepWithOrders: false,
    keepOrders: [],
    keepOrderStates: [],
    keepOrderFrom: null,
    keepOrderTo: null,
    count: null,
    append: false,
    noRequired: false,
    days: DEFAULT_DAYS,
    db: null,
    help: false,
  }
  const consumeValues = (i, flag, handler) => {
    let consumed = false
    while (argv[i + 1] && !argv[i + 1].startsWith('-')) {
      handler(argv[++i])
      consumed = true
    }
    if (!consumed) throw Error(flag + ' 缺少参数值')
    return i
  }
  const requireSingle = (i, flag) => {
    const v = argv[++i]
    if (!v) throw Error(flag + ' 缺少参数值')
    return [i, v]
  }

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') { opts.help = true; continue }
    if (a === '--append' || a === '-a') { opts.append = true; continue }
    if (a === '--keep-with-orders') { opts.keepWithOrders = true; continue }
    if (a === '--no-required') { opts.noRequired = true; continue }

    if (a === '--db') { const [ni, v] = requireSingle(i, a); i = ni; opts.db = v; continue }
    if (a.startsWith('--db=')) { opts.db = a.slice(5); continue }

    if (a === '--keep' || a === '-k') { i = consumeValues(i, a, v => addKeepShows(opts.keep, v)); continue }
    if (a.startsWith('--keep=')) { addKeepShows(opts.keep, a.slice(7)); continue }

    if (a === '--keep-from') { const [ni, v] = requireSingle(i, a); i = ni; opts.keepFrom = v; continue }
    if (a.startsWith('--keep-from=')) { opts.keepFrom = a.slice(12); continue }
    if (a === '--keep-to') { const [ni, v] = requireSingle(i, a); i = ni; opts.keepTo = v; continue }
    if (a.startsWith('--keep-to=')) { opts.keepTo = a.slice(10); continue }

    if (a === '--keep-order') { i = consumeValues(i, a, v => addKeepOrders(opts.keepOrders, v)); continue }
    if (a.startsWith('--keep-order=')) { addKeepOrders(opts.keepOrders, a.slice(13)); continue }

    if (a === '--keep-order-state') { i = consumeValues(i, a, v => addOrderStates(opts.keepOrderStates, v)); continue }
    if (a.startsWith('--keep-order-state=')) { addOrderStates(opts.keepOrderStates, a.slice(19)); continue }

    if (a === '--keep-order-from') { const [ni, v] = requireSingle(i, a); i = ni; opts.keepOrderFrom = v; continue }
    if (a.startsWith('--keep-order-from=')) { opts.keepOrderFrom = a.slice(18); continue }
    if (a === '--keep-order-to') { const [ni, v] = requireSingle(i, a); i = ni; opts.keepOrderTo = v; continue }
    if (a.startsWith('--keep-order-to=')) { opts.keepOrderTo = a.slice(16); continue }

    if (a === '--count' || a === '-n') { const [ni, v] = requireSingle(i, a); i = ni; opts.count = Number(v); continue }
    if (a.startsWith('--count=')) { opts.count = Number(a.slice(8)); continue }

    if (a === '--days') { const [ni, v] = requireSingle(i, a); i = ni; opts.days = Number(v); continue }
    if (a.startsWith('--days=')) { opts.days = Number(a.slice(7)); continue }

    throw Error('未知参数：' + a)
  }

  for (const [flag, val] of [
    ['--keep-from', opts.keepFrom],
    ['--keep-to', opts.keepTo],
    ['--keep-order-from', opts.keepOrderFrom],
    ['--keep-order-to', opts.keepOrderTo],
  ]) {
    if (val !== null && !isValidDateStr(val)) throw Error(flag + ' 日期格式无效（需 YYYY-MM-DD）：' + val)
  }
  if (opts.keepFrom && opts.keepTo && opts.keepFrom > opts.keepTo) {
    throw Error('--keep-from 不能晚于 --keep-to')
  }
  if (opts.keepOrderFrom && opts.keepOrderTo && opts.keepOrderFrom > opts.keepOrderTo) {
    throw Error('--keep-order-from 不能晚于 --keep-order-to')
  }
  if (opts.count !== null && (!Number.isInteger(opts.count) || opts.count < 0 || opts.count > MAX_COUNT)) {
    throw Error('--count 需为 0～' + MAX_COUNT + ' 的整数')
  }
  if (!Number.isInteger(opts.days) || opts.days < 1 || opts.days > 60) {
    throw Error('--days 需为 1～60 的整数')
  }
  const hasKeepFlags =
    opts.keep.length > 0 ||
    opts.keepFrom !== null ||
    opts.keepTo !== null ||
    opts.keepWithOrders ||
    opts.keepOrders.length > 0 ||
    opts.keepOrderStates.length > 0 ||
    opts.keepOrderFrom !== null ||
    opts.keepOrderTo !== null
  if (opts.append && hasKeepFlags) {
    throw Error('追加模式 --append 会保留全部现有场次与订单，请勿同时传入 --keep* 参数')
  }
  return opts
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function shanghaiYmd(ms) {
  const d = new Date(ms + 8 * 3600000)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
}

function shanghaiDateStr(ms) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
}

function shanghaiTime(ymd, hour, minute) {
  const p = n => String(n).padStart(2, '0')
  return Date.parse(`${ymd.y}-${p(ymd.m)}-${p(ymd.d)}T${p(hour)}:${p(minute)}:00+08:00`)
}

function fmt(ts) {
  const d = new Date(ts + 8 * 3600000)
  return d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 16)
}

function overlaps(start, end, list) {
  return list.some(s => start < s.end && s.start < end)
}

function pickSlot(now, movie, halls, busy, days) {
  const base = shanghaiYmd(now)
  const baseUtc = Date.UTC(base.y, base.m - 1, base.d)
  const dayYmd = offset => {
    const d = new Date(baseUtc + offset * 86400000)
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
  }
  const tryCandidate = (hall, offset, slotMin) => {
    const start = shanghaiTime(dayYmd(offset), Math.floor(slotMin / 60), slotMin % 60)
    if (start <= now + 5 * 60000) return null
    const end = start + (movie.duration + 15) * 60000
    if (overlaps(start, end, busy.get(hall.id) || [])) return null
    return { hall, start, end }
  }
  for (let i = 0; i < 800; i++) {
    const hall = halls[Math.floor(Math.random() * halls.length)]
    const offset = Math.floor(Math.random() * days)
    const slotMin = 10 * 60 + Math.floor(Math.random() * 24) * 30
    const hit = tryCandidate(hall, offset, slotMin)
    if (hit) return hit
  }
  for (let offset = 0; offset < days; offset++) {
    for (const hall of halls) {
      for (let slotMin = 10 * 60; slotMin <= 21 * 60 + 30; slotMin += 30) {
        const hit = tryCandidate(hall, offset, slotMin)
        if (hit) return hit
      }
    }
  }
  throw Error(`无法在未来 ${days} 天内为《${movie.title}》找到可用的时段（可尝试加大 --days 或减少 --count）`)
}

function selectMoviesToSchedule(movieRows, keptMovieIds, opts) {
  const onSale = movieRows.filter(m => m.status === '在映')
  if (opts.count === 0) return { picked: [], skippedRequired: [], usedRepeat: false, shortPool: false }
  if (!onSale.length) throw Error('数据库中没有「在映」状态的影片')

  const byTitle = new Map()
  for (const m of movieRows) if (!byTitle.has(m.title)) byTitle.set(m.title, m)

  let pendingRequired = []
  let skippedRequired = []
  let requiredIds = new Set()

  if (!opts.noRequired) {
    const required = REQUIRED_TITLES.map(title => {
      const m = byTitle.get(title)
      if (!m) throw Error('数据库缺少必排影片：' + title)
      if (m.status === '已下映' && !keptMovieIds.has(m.id)) {
        throw Error('必排影片《' + title + '》当前为已下映状态，请先在后台重新上架（或传入 --no-required）')
      }
      return m
    })
    requiredIds = new Set(required.map(m => m.id))
    pendingRequired = required.filter(m => !keptMovieIds.has(m.id))
    skippedRequired = required.filter(m => keptMovieIds.has(m.id))
  }

  // 默认未传 --count：保持原有“4 部必排补齐 + 最多 8 部未排在映影片”行为
  if (opts.count === null) {
    const pool = shuffle(onSale.filter(m => !requiredIds.has(m.id) && !keptMovieIds.has(m.id)))
    const extra = pool.slice(0, EXTRA_COUNT)
    return {
      picked: shuffle([...pendingRequired, ...extra]),
      skippedRequired,
      usedRepeat: false,
      shortPool: extra.length < EXTRA_COUNT,
    }
  }

  // 指定 --count N：先补齐必排，再优先挑选未排在映影片；若 N 更大则允许在映影片多场排片
  const picked = []
  let usedRepeat = false
  if (pendingRequired.length) {
    const reqSlice = pendingRequired.slice(0, opts.count)
    picked.push(...reqSlice)
  }
  let remaining = opts.count - picked.length
  if (remaining > 0) {
    const usedIds = new Set([...keptMovieIds, ...picked.map(m => m.id)])
    const unused = shuffle(onSale.filter(m => !usedIds.has(m.id)))
    const take = unused.slice(0, remaining)
    picked.push(...take)
    remaining -= take.length
  }
  if (remaining > 0) {
    usedRepeat = true
    while (remaining > 0) {
      const round = shuffle([...onSale])
      const take = round.slice(0, remaining)
      picked.push(...take)
      remaining -= take.length
    }
  }
  return { picked: shuffle(picked), skippedRequired, usedRepeat, shortPool: false }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) { usage(); return }
  const explicitKeepIds = [...new Set(opts.keep)].sort((a, b) => a - b)
  const dbPath = opts.db ? path.resolve(opts.db) : path.join(__dirname, '..', 'database', 'cinema.sqlite')
  if (!fs.existsSync(dbPath)) throw Error('数据库文件不存在：' + dbPath + '\n请先启动一次服务以初始化数据库')

  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    const hasMovies = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movies'").get()
    if (!hasMovies) throw Error('数据库尚未初始化（缺少 movies 表），请先启动一次服务')
    if (!db.prepare('PRAGMA table_info(movies)').all().some(c => c.name === 'status')) {
      db.exec("ALTER TABLE movies ADD COLUMN status TEXT NOT NULL DEFAULT '在映'")
    }

    const allShows = db.prepare('SELECT id,movie,hall,start,end,price FROM screenings ORDER BY id').all()
    const showById = new Map(allShows.map(s => [s.id, s]))
    const allOrders = db.prepare('SELECT id,user,show,total,state,created,untilTime,paid FROM orders ORDER BY created,id').all()

    for (const id of explicitKeepIds) {
      if (!showById.has(id)) throw Error('要保留的场次编号不存在：' + id)
    }

    const movieRows = db.prepare('SELECT id,title,duration,status FROM movies ORDER BY id').all()
    const halls = db.prepare('SELECT h.id,h.name,c.name cinemaName FROM halls h JOIN cinemas c ON c.id=h.cinema ORDER BY h.id').all()
    if (!halls.length) throw Error('数据库中没有可用影厅')

    let kept = []
    let keepOrderSet = new Set()
    let explicitShowCount = 0
    let autoKeptByOrder = 0

    if (opts.append) {
      kept = [...allShows]
      keepOrderSet = new Set(allOrders.map(o => o.id))
    } else {
      const hasShowRangeFilter =
        explicitKeepIds.length > 0 ||
        opts.keepFrom !== null ||
        opts.keepTo !== null
      const hasOrderCondFilter =
        opts.keepOrderStates.length > 0 ||
        opts.keepOrderFrom !== null ||
        opts.keepOrderTo !== null
      const stateSet = new Set(opts.keepOrderStates)

      const keepShowSet = new Set(explicitKeepIds)
      if (opts.keepFrom !== null || opts.keepTo !== null) {
        for (const s of allShows) {
          const d = shanghaiDateStr(s.start)
          if (opts.keepFrom && d < opts.keepFrom) continue
          if (opts.keepTo && d > opts.keepTo) continue
          keepShowSet.add(s.id)
        }
      }
      explicitShowCount = keepShowSet.size

      const matchesOrderCond = o => {
        if (stateSet.size && !stateSet.has(o.state)) return false
        const od = shanghaiDateStr(o.created)
        if (opts.keepOrderFrom && od < opts.keepOrderFrom) return false
        if (opts.keepOrderTo && od > opts.keepOrderTo) return false
        return true
      }

      // 1) 点名保留的订单（--keep-order）：强制保留，并连带保留其所属场次
      const explicitOrderIds = new Set()
      for (const token of opts.keepOrders) {
        const matched = allOrders.filter(o => o.id.toLowerCase() === token || o.id.toLowerCase().startsWith(token))
        if (!matched.length) throw Error('未找到匹配的订单编号或前缀：' + token)
        for (const o of matched) explicitOrderIds.add(o.id)
      }

      // 2) 确定被保留订单集合
      if (hasOrderCondFilter) {
        const scope = hasShowRangeFilter ? allOrders.filter(o => keepShowSet.has(o.show)) : allOrders
        for (const o of scope) {
          if (matchesOrderCond(o)) keepOrderSet.add(o.id)
        }
        // 未指定场次范围时，满足条件订单所在的场次自动纳入保留集合
        if (!hasShowRangeFilter) {
          for (const o of allOrders) {
            if (keepOrderSet.has(o.id) && !keepShowSet.has(o.show)) {
              keepShowSet.add(o.show)
              autoKeptByOrder++
            }
          }
        }
      }

      for (const id of explicitOrderIds) {
        const o = allOrders.find(x => x.id === id)
        keepOrderSet.add(id)
        if (!keepShowSet.has(o.show)) {
          keepShowSet.add(o.show)
          autoKeptByOrder++
        }
      }

      // 3) 若开启 --keep-with-orders：保留仍有订单（若同时传了订单筛选，则按筛选结果）的场次
      if (opts.keepWithOrders) {
        const orderSource = (hasOrderCondFilter || explicitOrderIds.size > 0)
          ? allOrders.filter(o => keepOrderSet.has(o.id))
          : allOrders
        for (const o of orderSource) {
          if (!keepShowSet.has(o.show)) {
            keepShowSet.add(o.show)
            autoKeptByOrder++
          }
        }
      }

      // 4) 未启用任何订单级筛选时，保留场次关联的全部订单默认跟随保留
      if (!hasOrderCondFilter && !explicitOrderIds.size) {
        for (const o of allOrders) {
          if (keepShowSet.has(o.show)) keepOrderSet.add(o.id)
        }
      }

      kept = allShows.filter(s => keepShowSet.has(s.id)).sort((a, b) => a.id - b.id)
    }

    const keptShowIdSet = new Set(kept.map(s => s.id))
    const keptMovieIds = new Set(kept.map(s => s.movie))
    const { picked, skippedRequired, usedRepeat, shortPool } = selectMoviesToSchedule(movieRows, keptMovieIds, opts)

    const now = Date.now()
    const busy = new Map()
    for (const s of kept) {
      const arr = busy.get(s.hall) || []
      arr.push({ start: s.start, end: s.end })
      busy.set(s.hall, arr)
    }
    const plans = picked.map(m => {
      const slot = pickSlot(now, m, halls, busy, opts.days)
      const arr = busy.get(slot.hall.id) || []
      arr.push({ start: slot.start, end: slot.end })
      busy.set(slot.hall.id, arr)
      return {
        movie: m,
        hall: slot.hall,
        start: slot.start,
        end: slot.end,
        price: PRICES[Math.floor(Math.random() * PRICES.length)],
      }
    })

    const delShowIds = opts.append ? [] : allShows.map(s => s.id).filter(id => !keptShowIdSet.has(id))
    const delOrdersInDeletedShows = allOrders.filter(o => !keptShowIdSet.has(o.show) && !keepOrderSet.has(o.id))
    const delOrdersInKeptShows = allOrders.filter(o => keptShowIdSet.has(o.show) && !keepOrderSet.has(o.id))
    const allDelOrderIds = [...delOrdersInDeletedShows, ...delOrdersInKeptShows].map(o => o.id)
    let releasedSeats = 0
    const inserted = []
    const baseId = opts.append ? allShows.reduce((mx, s) => Math.max(mx, s.id), 0) : kept.length

    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec('PRAGMA defer_foreign_keys=ON')

      if (!opts.append) {
        if (allDelOrderIds.length) {
          const oph = allDelOrderIds.map(() => '?').join(',')
          const itemIds = db.prepare(`SELECT id FROM order_items WHERE oid IN (${oph})`).all(...allDelOrderIds).map(r => r.id)
          if (itemIds.length) {
            db.prepare(`DELETE FROM tickets WHERE item IN (${itemIds.map(() => '?').join(',')})`).run(...itemIds)
          }
          db.prepare(`DELETE FROM refunds WHERE oid IN (${oph})`).run(...allDelOrderIds)
          db.prepare(`DELETE FROM order_items WHERE oid IN (${oph})`).run(...allDelOrderIds)
        }
        // 对于保留场次内被筛除的订单，同步释放对应座位回「可售」
        if (delOrdersInKeptShows.length) {
          const koph = delOrdersInKeptShows.map(() => '?').join(',')
          const info = db.prepare(`UPDATE screening_seats SET state='可售',owner=NULL,untilTime=NULL WHERE owner IN (${koph})`).run(...delOrdersInKeptShows.map(o => o.id))
          releasedSeats = Number(info.changes || 0)
        }
        if (allDelOrderIds.length) {
          const oph = allDelOrderIds.map(() => '?').join(',')
          db.prepare(`DELETE FROM orders WHERE id IN (${oph})`).run(...allDelOrderIds)
        }
        if (delShowIds.length) {
          const ph = delShowIds.map(() => '?').join(',')
          db.prepare(`DELETE FROM screening_seats WHERE show IN (${ph})`).run(...delShowIds)
          db.prepare(`DELETE FROM screenings WHERE id IN (${ph})`).run(...delShowIds)
        }

        // 保留场次按升序重编号为 1..kept.length
        const remap = kept.map((s, idx) => ({ oldId: s.id, newId: idx + 1 }))
        const updSeats = db.prepare('UPDATE screening_seats SET show=? WHERE show=?')
        const updOrders = db.prepare('UPDATE orders SET show=? WHERE show=?')
        const updItems = db.prepare('UPDATE order_items SET show=? WHERE show=?')
        const updShow = db.prepare('UPDATE screenings SET id=? WHERE id=?')
        for (const m of remap) {
          if (m.oldId === m.newId) continue
          updItems.run(m.newId, m.oldId)
          updOrders.run(m.newId, m.oldId)
          updSeats.run(m.newId, m.oldId)
          updShow.run(m.newId, m.oldId)
        }
      }

      const insShow = db.prepare('INSERT INTO screenings(id,movie,hall,start,end,price) VALUES(?,?,?,?,?,?)')
      const insSeats = db.prepare("INSERT INTO screening_seats(show,seat,state) SELECT ?,id,'可售' FROM seats WHERE hall=?")
      for (let i = 0; i < plans.length; i++) {
        const p = plans[i]
        const id = baseId + i + 1
        insShow.run(id, p.movie.id, p.hall.id, p.start, p.end, p.price)
        insSeats.run(id, p.hall.id)
        inserted.push({ id, ...p })
      }
      db.exec('COMMIT')
    } catch (e) {
      try { db.exec('ROLLBACK') } catch {}
      throw e
    }

    console.log(opts.append ? '追加排片完成' : '随机排片完成')
    if (opts.append) {
      console.log('  保留现有场次：' + kept.length + ' 个（未删除、未重编号）')
      console.log('  保留现有订单：' + keepOrderSet.size + ' 笔')
    } else {
      if (kept.length) {
        const preview = kept.slice(0, 12).map((s, idx) => '#' + s.id + '→#' + (idx + 1)).join('，')
        const suffix = kept.length > 12 ? ` 等共 ${kept.length} 个` : ''
        console.log('  保留场次（编号已重置）：' + preview + suffix)
        if (autoKeptByOrder) {
          console.log(`  说明：其中 ${autoKeptByOrder} 个场次因关联保留订单而自动保留（显式场次筛选命中 ${explicitShowCount} 个）`)
        }
      } else {
        console.log('  保留场次：0 个')
      }
      console.log('  保留订单：' + keepOrderSet.size + ' 笔')
      console.log('  删除场次：' + delShowIds.length + ' 个' + (delOrdersInDeletedShows.length ? '（随场次删除订单 ' + delOrdersInDeletedShows.length + ' 笔）' : ''))
      if (delOrdersInKeptShows.length) {
        console.log(`  保留场次内筛除订单：${delOrdersInKeptShows.length} 笔（已释放座位 ${releasedSeats} 个回可售）`)
      }
    }
    console.log('  新建场次：' + inserted.length + ' 个')
    for (const s of inserted) {
      console.log('  #' + String(s.id).padEnd(4) + s.movie.title.padEnd(8, ' ') + ' ' + fmt(s.start) + '  ' + s.hall.cinemaName + ' · ' + s.hall.name + '  ¥' + (s.price / 100).toFixed(2))
    }
    if (skippedRequired.length) {
      console.log('  提示：' + skippedRequired.map(m => '《' + m.title + '》').join('、') + '已有保留场次，不再重复作为必排生成')
    }
    if (usedRepeat) {
      console.log('  提示：新建数量超过未排在映影片数，部分影片已安排多场排片')
    }
    if (shortPool) {
      console.log('  提示：除四部必排影片外，在映候选影片不足 8 部，已按实际可用数量生成')
    }
  } finally {
    db.close()
  }
}

try {
  main()
} catch (e) {
  console.error('错误：' + (e && e.message ? e.message : e))
  process.exitCode = 1
}
