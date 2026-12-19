#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')

const uid = () => crypto.randomBytes(16).toString('hex')
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const shuffle = arr => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function usage() {
  console.log(`用法：node scripts/random-orders.cjs [--count 数量] [--db 数据库路径]
  npm run random-orders
  npm run random-orders -- --count 8

说明：
  - 随机挑选未来场次与现有顾客账号生成订单，默认 5 笔，数量范围 1~50
  - 订单状态按权重随机：已支付 / 待支付 / 已取消 / 已退款
  - 自动挑选可售座位并同步座位状态、票券、退款记录，不产生重复座位`)
}

function parseArgs(argv) {
  const opts = { count: 5, db: null, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') { opts.help = true; continue }
    if (a === '--count' || a === '-n') {
      const v = argv[++i]
      if (!v) throw Error('--count 缺少数量')
      opts.count = +v
      continue
    }
    if (a.startsWith('--count=')) { opts.count = +a.slice(8); continue }
    if (a === '--db') {
      const v = argv[++i]
      if (!v) throw Error('--db 缺少路径')
      opts.db = v
      continue
    }
    if (a.startsWith('--db=')) { opts.db = a.slice(5); continue }
    throw Error('未知参数：' + a)
  }
  if (!Number.isInteger(opts.count) || opts.count < 1 || opts.count > 50) throw Error('--count 需为 1~50 的整数')
  return opts
}

function pickState() {
  const r = Math.random() * 100
  if (r < 55) return '已支付'
  if (r < 75) return '待支付'
  if (r < 90) return '已取消'
  return '已退款'
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) { usage(); return }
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

    const users = db.prepare("SELECT id,name FROM users WHERE role='顾客' ORDER BY id").all()
    if (!users.length) throw Error('数据库中没有顾客账号，请先在网站注册一个顾客账号')
    const now = Date.now()
    const minStart = now + 60 * 60000
    const shows = db.prepare(`SELECT s.id,s.movie,s.hall,s.start,s.price,m.title,h.name hallName,c.name cinemaName
      FROM screenings s JOIN movies m ON m.id=s.movie JOIN halls h ON h.id=s.hall JOIN cinemas c ON c.id=h.cinema
      WHERE s.start>? AND m.status='在映' ORDER BY s.id`).all(minStart)
    if (!shows.length) throw Error('没有可用的未来场次（需开场前 1 小时以上且在映），请先执行随机排片或添加排片')

    const seatStmt = db.prepare("SELECT ss.seat,x.label FROM screening_seats ss JOIN seats x ON x.id=ss.seat WHERE ss.show=? AND ss.state='可售' ORDER BY x.label")
    const used = new Map()
    for (const s of shows) {
      s.available = seatStmt.all(s.id).map(r => ({ seat: r.seat, label: r.label }))
      used.set(s.id, new Set())
    }

    const plans = []
    for (let i = 0; i < opts.count; i++) {
      const candidates = shows.filter(s => s.available.some(x => !used.get(s.id).has(x.seat)))
      if (!candidates.length) throw Error('可售座位不足，无法生成 ' + opts.count + ' 笔订单')
      const show = candidates[randInt(0, candidates.length - 1)]
      const free = show.available.filter(x => !used.get(show.id).has(x.seat))
      shuffle(free)
      const n = randInt(1, Math.min(4, free.length))
      const seats = free.slice(0, n)
      for (const x of seats) used.get(show.id).add(x.seat)
      const user = users[randInt(0, users.length - 1)]
      const state = pickState()
      let created, paid = null, untilTime = null, refundTime = null
      if (state === '待支付') {
        created = now - randInt(0, 120000)
        untilTime = created + 300000
      } else if (state === '已支付') {
        created = now - randInt(3600000, 3 * 86400000)
        paid = created + randInt(30000, 600000)
        untilTime = created + 300000
      } else if (state === '已取消') {
        created = now - randInt(3600000, 3 * 86400000)
        untilTime = created + 300000
      } else {
        created = now - randInt(6 * 3600000, 3 * 86400000)
        paid = created + randInt(30000, 600000)
        untilTime = created + 300000
        refundTime = paid + randInt(300000, 7200000)
      }
      plans.push({
        id: uid(),
        user,
        show,
        seats,
        state,
        created,
        paid,
        untilTime,
        refundTime,
        total: show.price * seats.length,
      })
    }

    const counts = { '已支付': 0, '待支付': 0, '已取消': 0, '已退款': 0 }
    db.exec('BEGIN IMMEDIATE')
    try {
      const insOrder = db.prepare('INSERT INTO orders(id,user,show,total,state,created,untilTime,paid) VALUES(?,?,?,?,?,?,?,?)')
      const insItem = db.prepare('INSERT INTO order_items(oid,show,seat,price) VALUES(?,?,?,?)')
      const insTicket = db.prepare('INSERT INTO tickets(id,item,issued,valid) VALUES(?,?,?,?)')
      const insRefund = db.prepare('INSERT INTO refunds(id,oid,total,created) VALUES(?,?,?,?)')
      const lockSeat = db.prepare("UPDATE screening_seats SET state='已锁定',owner=?,untilTime=? WHERE show=? AND seat=? AND state='可售'")
      const sellSeat = db.prepare("UPDATE screening_seats SET state='已售',owner=?,untilTime=NULL WHERE show=? AND seat=? AND state='可售'")
      for (const p of plans) {
        insOrder.run(p.id, p.user.id, p.show.id, p.total, p.state, p.created, p.untilTime, p.paid)
        for (const s of p.seats) {
          const itemId = Number(insItem.run(p.id, p.show.id, s.seat, p.show.price).lastInsertRowid)
          if (p.state === '待支付') {
            if (lockSeat.run(p.id, p.untilTime, p.show.id, s.seat).changes !== 1) throw Error('座位锁定失败：#' + p.show.id + ' ' + s.label)
          } else if (p.state === '已支付') {
            if (sellSeat.run(p.id, p.show.id, s.seat).changes !== 1) throw Error('座位售出失败：#' + p.show.id + ' ' + s.label)
            insTicket.run(uid(), itemId, p.paid, 1)
          } else if (p.state === '已退款') {
            insTicket.run(uid(), itemId, p.paid, 0)
          }
        }
        if (p.state === '已退款') insRefund.run(uid(), p.id, p.total, p.refundTime)
        counts[p.state]++
      }
      db.exec('COMMIT')
    } catch (e) {
      try { db.exec('ROLLBACK') } catch {}
      throw e
    }

    console.log('随机订单生成完成（' + plans.length + ' 笔）')
    for (const p of plans) {
      console.log('  #' + p.id.slice(0, 8) + '  ' + p.user.name + '  《' + p.show.title + '》  场次 #' + p.show.id + '  ' + p.seats.map(x => x.label).join('/') + '  ¥' + (p.total / 100).toFixed(2) + '  ' + p.state)
    }
    console.log('  统计：' + Object.keys(counts).map(k => k + ' ' + counts[k] + ' 笔').join('，'))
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
