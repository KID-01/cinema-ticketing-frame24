#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const REQUIRED_TITLES = ['霓虹回声', '午夜放映室', '夏日过载', '空白帧']
const EXTRA_COUNT = 8
const PRICES = [3500, 3900, 4200, 4500, 4900, 5200, 5500, 5900, 6500]
const DAYS = 7

function usage() {
  console.log(`用法：node scripts/random-schedule.cjs [--keep 场次编号...] [--db 数据库路径]
  npm run random-schedule -- --keep 24
  npm run random-schedule -- --keep 24,25
  npm run random-schedule -- --keep "24 25"

说明：
  - 删除数据库中全部现有排片（含已开场、未开场及其关联订单数据）
  - --keep 可选，用于保留指定编号的场次，支持逗号或空格分隔、可重复传入
  - 保留的场次会重新编号为 1 起并排在开头，新生成的排片从保留数量之后依次编号
  - 随机生成 12 场排片：《霓虹回声》《午夜放映室》《夏日过载》《空白帧》必排，
    另从其余在映影片中随机挑选 8 部，每部 1 场`)
}

function parseArgs(argv) {
  const opts = { keep: [], db: null, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') { opts.help = true; continue }
    if (a === '--db') {
      const v = argv[++i]
      if (!v) throw Error('--db 缺少路径')
      opts.db = v
      continue
    }
    if (a.startsWith('--db=')) { opts.db = a.slice(5); continue }
    if (a === '--keep' || a === '-k') {
      let consumed = false
      while (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        addKeep(opts.keep, argv[++i])
        consumed = true
      }
      if (!consumed) throw Error('--keep 缺少场次编号')
      continue
    }
    if (a.startsWith('--keep=')) { addKeep(opts.keep, a.slice(7)); continue }
    throw Error('未知参数：' + a)
  }
  return opts
}

function addKeep(list, raw) {
  const parts = String(raw).split(/[\s,，]+/).filter(Boolean)
  if (!parts.length) throw Error('--keep 缺少场次编号')
  for (const p of parts) {
    if (!/^\d+$/.test(p) || +p <= 0) throw Error('无效的场次编号：' + p)
    list.push(+p)
  }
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

function pickSlot(now, movie, halls, busy) {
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
    const offset = Math.floor(Math.random() * DAYS)
    const slotMin = 10 * 60 + Math.floor(Math.random() * 24) * 30
    const hit = tryCandidate(hall, offset, slotMin)
    if (hit) return hit
  }
  for (let offset = 0; offset < DAYS; offset++) {
    for (const hall of halls) {
      for (let slotMin = 10 * 60; slotMin <= 21 * 60 + 30; slotMin += 30) {
        const hit = tryCandidate(hall, offset, slotMin)
        if (hit) return hit
      }
    }
  }
  throw Error('无法为《' + movie.title + '》找到可用的未来时段')
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) { usage(); return }
  const keep = [...new Set(opts.keep)].sort((a, b) => a - b)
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

    const kept = keep.map(id => {
      const s = db.prepare('SELECT id,movie,hall,start,end,price FROM screenings WHERE id=?').get(id)
      if (!s) throw Error('要保留的场次编号不存在：' + id)
      return s
    })

    const movieRows = db.prepare('SELECT id,title,duration,status FROM movies ORDER BY id').all()
    const byTitle = new Map()
    for (const m of movieRows) if (!byTitle.has(m.title)) byTitle.set(m.title, m)
    const required = REQUIRED_TITLES.map(title => {
      const m = byTitle.get(title)
      if (!m) throw Error('数据库缺少必排影片：' + title)
      if (m.status === '已下映' && !kept.some(s => s.movie === m.id)) throw Error('必排影片《' + title + '》当前为已下映状态，请先在后台重新上架')
      return m
    })
    const keptMovieIds = new Set(kept.map(s => s.movie))
    const requiredIds = new Set(required.map(m => m.id))
    const pendingRequired = required.filter(m => !keptMovieIds.has(m.id))
    const pool = shuffle(movieRows.filter(m => m.status === '在映' && !requiredIds.has(m.id) && !keptMovieIds.has(m.id)))
    const extra = pool.slice(0, EXTRA_COUNT)
    const picked = shuffle([...pendingRequired, ...extra])

    const halls = db.prepare('SELECT h.id,h.name,c.name cinemaName FROM halls h JOIN cinemas c ON c.id=h.cinema ORDER BY h.id').all()
    if (!halls.length) throw Error('数据库中没有可用影厅')

    const now = Date.now()
    const busy = new Map()
    for (const s of kept) {
      const arr = busy.get(s.hall) || []
      arr.push({ start: s.start, end: s.end })
      busy.set(s.hall, arr)
    }
    const plans = picked.map(m => {
      const slot = pickSlot(now, m, halls, busy)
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

    let delIds = []
    let deletedOrders = 0
    const inserted = []
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec('PRAGMA defer_foreign_keys=ON')
      const keepSet = new Set(keep)
      delIds = db.prepare('SELECT id FROM screenings').all().map(r => r.id).filter(id => !keepSet.has(id))
      if (delIds.length) {
        const ph = delIds.map(() => '?').join(',')
        const orderIds = db.prepare(`SELECT id FROM orders WHERE show IN (${ph})`).all(...delIds).map(r => r.id)
        if (orderIds.length) {
          const oph = orderIds.map(() => '?').join(',')
          const itemIds = db.prepare(`SELECT id FROM order_items WHERE oid IN (${oph})`).all(...orderIds).map(r => r.id)
          if (itemIds.length) {
            db.prepare(`DELETE FROM tickets WHERE item IN (${itemIds.map(() => '?').join(',')})`).run(...itemIds)
          }
          db.prepare(`DELETE FROM refunds WHERE oid IN (${oph})`).run(...orderIds)
        }
        db.prepare(`DELETE FROM order_items WHERE show IN (${ph})`).run(...delIds)
        db.prepare(`DELETE FROM screening_seats WHERE show IN (${ph})`).run(...delIds)
        if (orderIds.length) {
          db.prepare(`DELETE FROM orders WHERE id IN (${orderIds.map(() => '?').join(',')})`).run(...orderIds)
        }
        db.prepare(`DELETE FROM screenings WHERE id IN (${ph})`).run(...delIds)
        deletedOrders = orderIds.length
      }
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
      const insShow = db.prepare('INSERT INTO screenings(id,movie,hall,start,end,price) VALUES(?,?,?,?,?,?)')
      const insSeats = db.prepare("INSERT INTO screening_seats(show,seat,state) SELECT ?,id,'可售' FROM seats WHERE hall=?")
      for (let i = 0; i < plans.length; i++) {
        const p = plans[i]
        const id = kept.length + i + 1
        insShow.run(id, p.movie.id, p.hall.id, p.start, p.end, p.price)
        insSeats.run(id, p.hall.id)
        inserted.push({ id, ...p })
      }
      db.exec('COMMIT')
    } catch (e) {
      try { db.exec('ROLLBACK') } catch {}
      throw e
    }

    console.log('随机排片完成')
    if (kept.length) console.log('  保留场次（编号已重置）：' + kept.map((s, idx) => '原 #' + s.id + ' → 新 #' + (idx + 1)).join('，'))
    console.log('  删除场次：' + delIds.length + ' 个' + (deletedOrders ? '（含关联订单 ' + deletedOrders + ' 笔）' : ''))
    console.log('  新建场次：' + inserted.length + ' 个')
    for (const s of inserted) {
      console.log('  #' + String(s.id).padEnd(4) + s.movie.title.padEnd(8, ' ') + ' ' + fmt(s.start) + '  ' + s.hall.cinemaName + ' · ' + s.hall.name + '  ¥' + (s.price / 100).toFixed(2))
    }
    const skippedRequired = required.filter(m => keptMovieIds.has(m.id))
    if (skippedRequired.length) console.log('  提示：' + skippedRequired.map(m => '《' + m.title + '》').join('、') + '已有保留场次，不再重复生成')
    if (extra.length < EXTRA_COUNT) console.log('  提示：除四部必排影片外，在映候选影片不足 8 部，仅补充了 ' + extra.length + ' 部')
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
