/**
 * 定时发布任务（本地调度）。
 *
 * TikTok Shop 的发布接口没有「预约时间」参数——只能在调用那一刻发布。
 * 所以定时发布的正确做法是：本地排队 + 到点调用 API。这里负责任务表与调度。
 *
 * 状态机：pending → running → published | failed（可 cancel）
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS video_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT,
  product_id TEXT,
  product_title TEXT,
  file_path TEXT,
  file_name TEXT,
  scheduled_at INTEGER,
  timezone TEXT,
  status TEXT DEFAULT 'pending',
  dry_run INTEGER DEFAULT 0,
  video_id TEXT,
  file_id TEXT,
  error TEXT,
  attempts INTEGER DEFAULT 0,
  created_at INTEGER,
  updated_at INTEGER,
  published_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_video_tasks_due ON video_tasks(status, scheduled_at);
`

/** 某时区在某时刻的 UTC 偏移（分钟，东区为正） */
export function tzOffsetMinutes(timeZone, date) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]))
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  )
  return (asUtc - date.getTime()) / 60000
}

/**
 * 把「某时区的墙上时间」换算成 epoch 毫秒。
 * @param {string} dateStr 2026-12-03
 * @param {string} timeStr 10:30
 * @param {string} timeZone Europe/London
 */
export function zonedTimeToEpoch(dateStr, timeStr, timeZone) {
  const [year, month, day] = String(dateStr).split('-').map(Number)
  const [hour, minute] = String(timeStr).split(':').map(Number)
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) {
    throw new Error('时间格式不对：需要 YYYY-MM-DD + HH:mm')
  }
  const naive = Date.UTC(year, month - 1, day, hour, minute, 0)
  // 两轮校正：先按目标时刻的偏移算，再用算出来的时刻重新取偏移（跨越夏令时也正确）
  let epoch = naive - tzOffsetMinutes(timeZone, new Date(naive)) * 60000
  epoch = naive - tzOffsetMinutes(timeZone, new Date(epoch)) * 60000
  return epoch
}

export function openVideoStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const file = path.join(dataDir, 'shop.db')
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)

  const map = (row) => ({
    id: row.id,
    title: row.title,
    productId: row.product_id,
    productTitle: row.product_title,
    filePath: row.file_path,
    fileName: row.file_name,
    scheduledAt: row.scheduled_at,
    timezone: row.timezone,
    status: row.status,
    dryRun: Boolean(row.dry_run),
    videoId: row.video_id || '',
    fileId: row.file_id || '',
    error: row.error || '',
    attempts: row.attempts,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  })

  const createTask = ({ title, productId = '', productTitle = '', filePath, fileName = '', scheduledAt, timezone = 'Europe/London', dryRun = false }) => {
    if (!title) throw new Error('缺少视频标题')
    if (!filePath) throw new Error('缺少视频文件路径')
    if (!Number.isFinite(Number(scheduledAt))) throw new Error('缺少定时时间')
    const result = db.prepare(`
      INSERT INTO video_tasks (title, product_id, product_title, file_path, file_name, scheduled_at, timezone, status, dry_run, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(String(title), String(productId), String(productTitle), String(filePath), String(fileName), Number(scheduledAt), String(timezone), dryRun ? 1 : 0, Date.now(), Date.now())
    return getTask(Number(result.lastInsertRowid))
  }

  const getTask = (id) => {
    const row = db.prepare('SELECT * FROM video_tasks WHERE id = ?').get(Number(id))
    return row ? map(row) : null
  }

  const listTasks = (limit = 50) =>
    db.prepare('SELECT * FROM video_tasks ORDER BY scheduled_at DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 50))).map(map)

  /** 到点且未执行的任务（只取一条，串行发布避免风控） */
  const dueTask = (now = Date.now()) => {
    const row = db.prepare("SELECT * FROM video_tasks WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 1").get(now)
    return row ? map(row) : null
  }

  const markRunning = (id) => db.prepare("UPDATE video_tasks SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status IN ('pending','failed')").run(Date.now(), Number(id))

  const markPublished = (id, { videoId = '', fileId = '' } = {}) =>
    db.prepare("UPDATE video_tasks SET status = 'published', video_id = ?, file_id = ?, published_at = ?, updated_at = ?, error = '' WHERE id = ?")
      .run(String(videoId), String(fileId), Date.now(), Date.now(), Number(id))

  const markFailed = (id, error) =>
    db.prepare("UPDATE video_tasks SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(String(error).slice(0, 500), Date.now(), Number(id))

  const cancelTask = (id) => db.prepare("UPDATE video_tasks SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('pending','failed')").run(Date.now(), Number(id))

  const resetTask = (id) => db.prepare("UPDATE video_tasks SET status = 'pending', error = '', updated_at = ? WHERE id = ?").run(Date.now(), Number(id))

  return { file, createTask, getTask, listTasks, dueTask, markRunning, markPublished, markFailed, cancelTask, resetTask, close: () => db.close() }
}
