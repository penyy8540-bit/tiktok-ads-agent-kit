import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import fs from 'node:fs'
import { httpRequest, parseProxy } from './transport.js'
import { scrapeCreatorVideos } from './tiktok-browser.js'

/**
 * TikTok 视频监控。
 *
 * 为什么不用官方 API：
 *   - Ads API 只给「广告投放」维度的数据，GMV Max 报表不支持视频维度；
 *   - TikTok Shop API 没有自然流量播放量；
 *   - 官方的视频详情接口需要签名，未开放。
 * 所以走 TikTok **公开页面**里内嵌的 JSON（__UNIVERSAL_DATA_FOR_REHYDRATION__），
 * 与卖家精灵一类工具的做法一致：读页面上的公开计数（播放/点赞/评论/分享/收藏）。
 */

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS watched_videos (
  video_id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT,
  author TEXT,
  author_url TEXT,
  thumbnail TEXT,
  kind TEXT DEFAULT 'unknown',
  created_at INTEGER,
  active INTEGER DEFAULT 1,
  last_error TEXT,
  last_fetch_at INTEGER
);
CREATE TABLE IF NOT EXISTS video_snapshots (
  video_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  plays INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  collects INTEGER DEFAULT 0,
  PRIMARY KEY (video_id, ts)
);
CREATE INDEX IF NOT EXISTS idx_video_snapshots_ts ON video_snapshots(ts);

CREATE TABLE IF NOT EXISTS video_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
`

/** 从各种形式的输入里解析出 video_id */
export function parseVideoInput(input) {
  const text = String(input || '').trim()
  if (!text) return null
  const matched = text.match(/tiktok\.com\/(?:@[^/\s]+\/)?(?:video|photo)\/(\d{6,})/i)
  if (matched) return { videoId: matched[1], url: text.startsWith('http') ? text : 'https://' + text }
  if (/^\d{12,25}$/.test(text)) {
    return { videoId: text, url: 'https://www.tiktok.com/@i/video/' + text }
  }
  return null
}

/** 从页面 HTML 里抽统计数字（TikTok 把首屏数据放在 __UNIVERSAL_DATA_FOR_REHYDRATION__ 里） */
export function parseStatsFromHtml(html) {
  const pick = (key) => {
    const matched = String(html || '').match(new RegExp('"' + key + '":\\s*(\\d+)'))
    return matched ? Number(matched[1]) : 0
  }
  const stats = {
    plays: pick('playCount'),
    likes: pick('diggCount'),
    comments: pick('commentCount'),
    shares: pick('shareCount'),
    collects: pick('collectCount'),
  }
  const titleMatch = String(html || '').match(/"desc":"((?:[^"\\]|\\.)*)"/)
  const authorMatch = String(html || '').match(/"uniqueId":"([^"]+)"/)
  const thumbMatch = String(html || '').match(/"originCover":"((?:[^"\\]|\\.)*)"/) || String(html || '').match(/"cover":"((?:[^"\\]|\\.)*)"/)
  const createMatch = String(html || '').match(/"createTime":"(\d{9,})"/) || String(html || '').match(/"create_time":(\d{9,})/)
  const unescape = (value) => String(value || '').replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\\//g, '/').replace(/\\"/g, '"')
  return {
    stats,
    publishedAt: createMatch ? Number(createMatch[1]) : 0,
    title: unescape(titleMatch ? titleMatch[1] : '').slice(0, 200),
    author: authorMatch ? authorMatch[1] : '',
    thumbnail: unescape(thumbMatch ? thumbMatch[1] : ''),
  }
}

export function createVideoWatch({ dataDir, log = () => {}, proxy = null }) {
  fs.mkdirSync(dataDir, { recursive: true })
  const videoDir = path.join(dataDir, 'videos')
  fs.mkdirSync(videoDir, { recursive: true })
  // 懒加载：只有真正用到素材监控时才打开数据库。
  // 插件 apply 阶段不建库文件，否则测试/进程退出时临时目录会因句柄未释放而删不掉。
  let db = null
  const ensureDb = () => {
    if (db) return db
    db = new DatabaseSync(path.join(dataDir, 'video-watch.db'))
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA busy_timeout = 15000')
    db.exec(SCHEMA)
    try { db.exec('ALTER TABLE watched_videos ADD COLUMN published_at INTEGER DEFAULT 0') } catch { /* 已存在 */ }
    try { db.exec('ALTER TABLE watched_videos ADD COLUMN group_id INTEGER DEFAULT 0') } catch { /* 已存在 */ }
    return db
  }

  // httpRequest 需要已解析的代理对象（字符串不会被内部转换）
  let parsedProxy = null
  try { parsedProxy = parseProxy(proxy) } catch { parsedProxy = null }
  if (!parsedProxy) log('[video-watch] 未配置代理，TikTok 可能无法直连')

  const request = async (url, options = {}) => httpRequest(url, {
    proxy: parsedProxy,
    timeoutMs: 30000,
    headers: {
      'user-agent': USER_AGENT,
      'accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9',
      ...(options.headers || {}),
    },
    ...options,
  })

  /**
   * 中文翻译。TikTok 的 /api/comment/translate 返回 "url doesn't match"，
   * 改用 Google 免费接口（需要代理）。
   */
  async function translateToChinese(input) {
    const text = String(input || '').trim().slice(0, 1500)
    if (!text) return ''
    // 已经基本是中文就不翻
    if (/^[\u4e00-\u9fa5\s\d\p{P}]+$/u.test(text)) return text
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=' + encodeURIComponent(text)
    const response = await httpRequest(url, {
      proxy: parsedProxy,
      timeoutMs: 20000,
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    })
    if (response.status !== 200) throw new Error('翻译接口返回 HTTP ' + response.status)
    let payload = null
    try { payload = JSON.parse(response.text) } catch { throw new Error('翻译结果解析失败') }
    const segments = (payload && payload[0]) || []
    return segments.map((segment) => (segment && segment[0]) || '').join('').trim()
  }

  /** 分组列表（带视频数量） */
  function listGroups() {
    const rows = ensureDb().prepare('SELECT id, name, created_at FROM video_groups ORDER BY created_at ASC').all()
    const counts = ensureDb().prepare('SELECT group_id, COUNT(*) AS n FROM watched_videos GROUP BY group_id').all()
    const countMap = new Map(counts.map((row) => [Number(row.group_id) || 0, Number(row.n) || 0]))
    return rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      createdAt: Number(row.created_at) || 0,
      count: countMap.get(Number(row.id)) || 0,
    }))
  }

  /** 新建分组（重名直接返回已有的） */
  function createGroup(nameInput) {
    const name = String(nameInput || '').trim().slice(0, 40)
    if (!name) throw new Error('分组名不能为空')
    const existing = ensureDb().prepare('SELECT id, name FROM video_groups WHERE name = ?').get(name)
    if (existing) return { id: Number(existing.id), name: String(existing.name), existed: true }
    const result = ensureDb().prepare('INSERT INTO video_groups (name, created_at) VALUES (?, ?)').run(name, Date.now())
    return { id: Number(result.lastInsertRowid), name, existed: false }
  }

  function renameGroup(id, nameInput) {
    const groupId = Number(id) || 0
    const name = String(nameInput || '').trim().slice(0, 40)
    if (!groupId || !name) throw new Error('参数不完整')
    ensureDb().prepare('UPDATE video_groups SET name = ? WHERE id = ?').run(name, groupId)
    return { id: groupId, name }
  }

  /** 删除分组：组内视频回到「未分组」 */
  function deleteGroup(id) {
    const groupId = Number(id) || 0
    if (!groupId) return { removed: 0 }
    ensureDb().prepare('UPDATE watched_videos SET group_id = 0 WHERE group_id = ?').run(groupId)
    const result = ensureDb().prepare('DELETE FROM video_groups WHERE id = ?').run(groupId)
    return { removed: Number(result.changes) || 0 }
  }

  /** 把视频移入分组（groupId=0 表示移出分组） */
  function assignVideoGroup(videoId, groupId) {
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    if (!id) throw new Error('缺少 videoId')
    const target = Number(groupId) || 0
    if (target) {
      const exists = ensureDb().prepare('SELECT id FROM video_groups WHERE id = ?').get(target)
      if (!exists) throw new Error('分组不存在')
    }
    ensureDb().prepare('UPDATE watched_videos SET group_id = ? WHERE video_id = ?').run(target, id)
    return { videoId: id, groupId: target }
  }

  /** 已下载的本地视频路径（没有则 null） */
  function localFile(videoId) {
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    if (!id) return null
    const file = path.join(videoDir, id + '.mp4')
    try { return fs.existsSync(file) && fs.statSync(file).size > 1024 ? file : null } catch { return null }
  }

  /**
   * 从 TikTok 公开接口取 mp4 直链。
   * 优先移动端 feed 接口（结构稳定），失败再退回页面 HTML 里的 playAddr。
   */
  /**
   * 解析视频直链 + 必要的 cookie。
   *
   * 实测要点（2026-12 验证）：
   *  - playAddr 在页面 HTML 里，用 \u002F 转义，且 URL 不带 .mp4 后缀
   *  - CDN 会校验 tt_chain_token / msToken / ttwid / tt_csrf_token 四个 cookie，
   *    少了任何一个都返回 403 Access Denied
   *  - 请求需要 referer + range 头，返回 206 + video/mp4
   */
  async function resolveVideoSource(videoId) {
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    const unescape = (value) => String(value || '')
      .split('\\u002F').join('/')
      .split('\\/').join('/')
      .split('\\u0026').join('&')
      .split('&amp;').join('&')

    const parseCookies = parseCookieHeader

    const pickUrl = (html) => {
      const body = String(html || '')
      for (const key of ['playAddr', 'downloadAddr', 'play_addr', 'download_addr']) {
        const matched = body.match(new RegExp('"' + key + '"\\s*:\\s*"([^"]+)"'))
        if (matched && matched[1]) {
          const url = unescape(matched[1])
          if (/^https?:/.test(url)) return url
          if (url.startsWith('/')) return 'https://www.tiktok.com' + url
        }
      }
      return ''
    }

    try {
      const page = await request('https://www.tiktok.com/@i/video/' + id)
      if (page.status === 200 && page.text) {
        const url = pickUrl(page.text)
        if (url) return { url, cookie: parseCookies(page.headers && page.headers['set-cookie']) }
      }
    } catch { /* 换下一种方式 */ }

    try {
      const mobile = 'https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/feed/?aweme_id=' + id + '&version_code=262&app_name=musical_ly&device_platform=android'
      const response = await request(mobile)
      if (response.status === 200 && response.text) {
        const url = pickUrl(response.text)
        if (url) return { url, cookie: parseCookies(response.headers && response.headers['set-cookie']) }
      }
    } catch { /* 忽略 */ }

    return { url: '', cookie: '' }
  }

  // TikTok 页面 cookie 10 分钟内可复用，避免每次取评论/下载都重新拉整页（省 5-6 秒）
  let cookieCache = { at: 0, value: '', videoId: '' }
  const COOKIE_TTL = 10 * 60 * 1000

  /** 取得可用 cookie（缓存优先） */
  async function ensureCookie(videoId) {
    if (cookieCache.value && Date.now() - cookieCache.at < COOKIE_TTL) return cookieCache.value
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    const page = await request('https://www.tiktok.com/@i/video/' + id)
    const value = parseCookieHeader(page.headers && page.headers['set-cookie'])
    if (value) cookieCache = { at: Date.now(), value, videoId: id }
    return value
  }

  /** set-cookie 头是逗号拼接的多条 cookie，逐个取 name=value */
  function parseCookieHeader(headerValue) {
    const raw = Array.isArray(headerValue) ? headerValue.join(', ') : String(headerValue || '')
    const parts = []
    for (const piece of raw.split(',')) {
      const first = piece.split(';')[0].trim()
      if (/^[A-Za-z0-9_-]+=/.test(first)) parts.push(first)
    }
    return parts.join('; ')
  }

  /**
   * 拉取视频评论（TikTok 公开评论接口，每页 20 条）。
   * cursor 从 0 开始，按已取条数递增。
   */
  async function fetchComments(videoId, { cursor = 0, count = 20 } = {}) {
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    if (!id) throw new Error('缺少 videoId')
    const cookie = await ensureCookie(id)
    if (!cookie) throw new Error('拿不到 TikTok cookie（请检查代理）')
    const msToken = (cookie.match(/msToken=([^;]+)/) || [])[1] || ''
    const url = 'https://www.tiktok.com/api/comment/list/?aweme_id=' + id +
      '&count=' + Math.max(1, Math.min(50, Number(count) || 20)) +
      '&cursor=' + Math.max(0, Number(cursor) || 0) +
      '&aid=1988&app_language=en&region=GB' +
      (msToken ? '&msToken=' + encodeURIComponent(msToken) : '')
    const response = await request(url, {
      headers: { referer: 'https://www.tiktok.com/', accept: 'application/json, text/plain, */*', ...(cookie ? { cookie } : {}) },
    })
    if (response.status !== 200) throw new Error('评论接口返回 HTTP ' + response.status)
    let payload = null
    try { payload = JSON.parse(response.text) } catch { throw new Error('评论接口返回的不是 JSON') }
    const list = payload.comments || []
    return {
      videoId: id,
      total: Number(payload.total) || 0,
      hasMore: Boolean(payload.has_more),
      cursor: Math.max(0, Number(cursor) || 0) + list.length,
      comments: list.map((item) => ({
        id: String(item.cid || ''),
        text: String(item.text || ''),
        likes: Number(item.digg_count) || 0,
        createTime: Number(item.create_time) || 0,
        replies: Number(item.reply_comment_total) || 0,
        user: {
          uniqueId: String(item.user && item.user.unique_id || ''),
          nickname: String(item.user && item.user.nickname || ''),
          avatar: String(item.user && item.user.avatar_thumb && (item.user.avatar_thumb.url_list || [])[0] || ''),
        },
      })),
    }
  }

  /** 把视频下载到本地（用于离线播放 / 不依赖网络加载） */
  async function downloadVideo(videoId, { force = false } = {}) {
    const id = String(videoId || '').replace(/[^0-9]/g, '')
    if (!id) throw new Error('缺少 videoId')
    const existing = localFile(id)
    if (existing && !force) return { videoId: id, file: existing, skipped: true }

    const source = await resolveVideoSource(id)
    if (!source.cookie) {
      try { source.cookie = await ensureCookie(id) } catch { /* 忽略 */ }
    }
    if (!source.url) throw new Error('没拿到视频直链（视频可能已删除或需要登录）')

    const response = await httpRequest(source.url, {
      proxy: parsedProxy,
      timeoutMs: 180000,
      headers: {
        'user-agent': USER_AGENT,
        referer: 'https://www.tiktok.com/',
        accept: '*/*',
        'accept-encoding': 'identity',
        ...(source.cookie ? { cookie: source.cookie } : {}),
        range: 'bytes=0-',
        'sec-fetch-dest': 'video',
        'sec-fetch-mode': 'no-cors',
        'sec-fetch-site': 'cross-site',
        origin: 'https://www.tiktok.com',
      },
    })
    if (response.status !== 200 && response.status !== 206) {
      throw new Error('CDN 拒绝下载（HTTP ' + response.status + '），该视频可能限制了下载')
    }
    const body = response.buffer
    if (!body || body.length < 10240) throw new Error('下载内容过小，可能不是有效视频')
    const head = body.slice(0, 12).toString('hex')
    if (!head.includes('66747970')) throw new Error('下载内容不是 mp4（可能是错误页）')

    const file = path.join(videoDir, id + '.mp4')
    fs.writeFileSync(file, body)
    log('[video-watch] 已下载 ' + id + ' (' + Math.round(body.length / 1024) + ' KB)')
    return { videoId: id, file, bytes: body.length }
  }

  /** 拉取一个视频的实时数据 */
  async function fetchVideo(url) {
    const parsed = parseVideoInput(url)
    if (!parsed) throw new Error('链接解析失败：需要形如 https://www.tiktok.com/@账号/video/123456 的地址')
    let target = parsed.url
    // 短链先跟随跳转拿到真实地址
    for (let hop = 0; hop < 3; hop += 1) {
      const response = await request(target)
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location
        if (!location) break
        target = location.startsWith('http') ? location : new URL(location, target).toString()
        continue
      }
      if (response.status !== 200) throw new Error('页面返回 HTTP ' + response.status)
      const { stats, title, author, thumbnail, publishedAt } = parseStatsFromHtml(response.text)
      const reParsed = parseVideoInput(target) || parsed
      return { videoId: reParsed.videoId, url: target, stats, title, author, thumbnail, publishedAt }
    }
    throw new Error('短链跳转失败')
  }

  const upsertVideo = (payload, kind) => {
    const existing = ensureDb().prepare('SELECT kind FROM watched_videos WHERE video_id = ?').get(payload.videoId)
    const finalKind = kind || (existing && existing.kind) || 'unknown'
    ensureDb().prepare(`
      INSERT INTO watched_videos (video_id, url, title, author, author_url, thumbnail, kind, created_at, active, last_fetch_at, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(video_id) DO UPDATE SET
        url = excluded.url,
        title = CASE WHEN excluded.title != '' THEN excluded.title ELSE watched_videos.title END,
        author = CASE WHEN excluded.author != '' THEN excluded.author ELSE watched_videos.author END,
        thumbnail = CASE WHEN excluded.thumbnail != '' THEN excluded.thumbnail ELSE watched_videos.thumbnail END,
        kind = excluded.kind,
        active = 1,
        last_fetch_at = excluded.last_fetch_at,
        published_at = CASE WHEN excluded.published_at > 0 THEN excluded.published_at ELSE watched_videos.published_at END
    `).run(payload.videoId, payload.url, payload.title || '', payload.author || '', payload.author_url || '', payload.thumbnail || '', finalKind, Date.now(), Date.now(), Number(payload.publishedAt) || 0)
  }

  const insertSnapshot = (videoId, stats) => {
    const ts = Math.floor(Date.now() / 1000)
    ensureDb().prepare(`
      INSERT INTO video_snapshots (video_id, ts, plays, likes, comments, shares, collects)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(videoId, ts, stats.plays || 0, stats.likes || 0, stats.comments || 0, stats.shares || 0, stats.collects || 0)
    return ts
  }

  /** 添加一个视频（立刻抓一次作为基线） */
  async function addVideo({ url, kind = 'unknown', download = false } = {}) {
    const payload = await fetchVideo(url)
    upsertVideo(payload, kind)
    insertSnapshot(payload.videoId, payload.stats)
    log('[video-watch] 新增 ' + payload.videoId + ' 播放 ' + payload.stats.plays)
    let downloadResult = null
    if (download) {
      try { downloadResult = await downloadVideo(payload.videoId) } catch (error) { downloadResult = { error: String(error.message || error) } }
    }
    return {
      videoId: payload.videoId,
      title: payload.title,
      author: payload.author,
      stats: payload.stats,
      download: downloadResult,
    }
  }

  /** 刷新全部（或单个）视频 */
  async function refresh({ videoId = '' } = {}) {
    const rows = videoId
      ? ensureDb().prepare('SELECT video_id, url FROM watched_videos WHERE video_id = ?').all(String(videoId))
      : ensureDb().prepare('SELECT video_id, url FROM watched_videos WHERE active = 1 ORDER BY created_at DESC').all()
    let ok = 0
    const errors = []
    for (const row of rows) {
      try {
        const payload = await fetchVideo(row.url)
        upsertVideo(payload, '')
        insertSnapshot(row.video_id, payload.stats)
        ensureDb().prepare('UPDATE watched_videos SET last_error = NULL WHERE video_id = ?').run(row.video_id)
        ok += 1
      } catch (error) {
        const message = String(error.message || error).slice(0, 200)
        errors.push({ videoId: row.video_id, error: message })
        ensureDb().prepare('UPDATE watched_videos SET last_error = ? WHERE video_id = ?').run(message, row.video_id)
      }
    }
    return { refreshed: ok, failed: errors.length, errors }
  }

  /** 列表 + 时间序列 + 增量（1 小时 / 24 小时） */
  /**
   * 把稀疏快照变成「每个时间桶的播放增量」。
   * 取桶边界最近的已知值做差，得到「这一小时/这一天新增了多少播放」。
   */
  function buildBuckets(series, fromSec, toSec, granularity) {
    const step = granularity === 'day' ? 86400 : (granularity === 'minute' ? 60 : 3600)
    if (!series.length) return []
    // 第一条快照的时间 = 监控起点；起点之前的时间桶是「没监控」，不是「0 播放」
    const monitoredSince = Number(series[0].ts) || 0
    const points = series.map((row) => ({ ts: Number(row.ts), plays: Number(row.plays) || 0 }))
    const valueAt = (ts) => {
      // 最后一个 <= ts 的快照值；没有就用最早的值
      let value = points[0].plays
      for (const point of points) {
        if (point.ts <= ts) value = point.plays
        else break
      }
      return value
    }
    // 按天时以传入的起点（前端算出的本地零点）为锚，避免 UTC 边界把一天切歪；
    // 按分钟时直接用起点，按小时时对齐到整点
    const aligned = granularity === 'day'
      ? fromSec
      : (granularity === 'minute' ? fromSec : Math.floor(fromSec / 3600) * 3600)
    const buckets = []
    for (let start = aligned; start < toSec; start += step) {
      const end = start + step
      const delta = Math.max(0, valueAt(Math.min(end, toSec)) - valueAt(Math.min(start, toSec)))
      const date = new Date(start * 1000)
      const label = granularity === 'day'
        ? (date.getMonth() + 1) + '/' + date.getDate()
        : (granularity === 'minute'
          ? String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
          : String(date.getHours()).padStart(2, '0') + ':00')
      buckets.push({
        start,
        end,
        label,
        delta,
        total: valueAt(Math.min(end, toSec)),
        partial: end > toSec,
        monitored: monitoredSince > 0 && end > monitoredSince,
      })
    }
    return buckets
  }

  function status({ hours = 24, fromSec = 0, toSec = 0, granularity = 'hour' } = {}) {
    const nowSec = Math.floor(Date.now() / 1000)
    const hasRange = Number(fromSec) > 0 && Number(toSec) > Number(fromSec)
    const since = hasRange ? Number(fromSec) : nowSec - Math.max(1, Math.min(8760, Number(hours) || 24)) * 3600
    const until = hasRange ? Number(toSec) : nowSec
    const grain = granularity === 'day' ? 'day' : (granularity === 'minute' ? 'minute' : 'hour')
    const videos = ensureDb().prepare('SELECT * FROM watched_videos ORDER BY created_at DESC').all()
    const list = videos.map((video) => {
      const latest = ensureDb().prepare('SELECT * FROM video_snapshots WHERE video_id = ? ORDER BY ts DESC LIMIT 1').get(video.video_id)
      const baseline1h = ensureDb().prepare('SELECT * FROM video_snapshots WHERE video_id = ? AND ts <= ? ORDER BY ts DESC LIMIT 1')
        .get(video.video_id, nowSec - 3600)
      const baseline24h = ensureDb().prepare('SELECT * FROM video_snapshots WHERE video_id = ? AND ts <= ? ORDER BY ts DESC LIMIT 1')
        .get(video.video_id, nowSec - 86400)
      const series = ensureDb().prepare('SELECT ts, plays, likes, comments FROM video_snapshots WHERE video_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC')
        .all(video.video_id, since, until)
      // 计算增量需要更早的基线点，所以单独取一份完整序列
      const allSeries = ensureDb().prepare('SELECT ts, plays, likes, comments FROM video_snapshots WHERE video_id = ? ORDER BY ts ASC')
        .all(video.video_id)
      const plays = latest ? Number(latest.plays) || 0 : 0
      const publishedAt = Number(video.published_at) || (allSeries.length ? Number(allSeries[0].ts) : 0)
      const buckets = buildBuckets(allSeries.map((row) => ({ ts: row.ts, plays: row.plays })), since, until, grain)
      const monitoredSince = allSeries.length ? Number(allSeries[0].ts) : 0
      const rangeDelta = buckets.reduce((sum, bucket) => sum + (bucket.monitored ? bucket.delta : 0), 0)
      return {
        videoId: video.video_id,
        url: video.url,
        title: video.title || '',
        author: video.author || '',
        thumbnail: video.thumbnail || '',
        kind: video.kind || 'unknown',
        groupId: Number(video.group_id) || 0,
        local: Boolean(localFile(video.video_id)),
        lastError: video.last_error || '',
        lastFetchAt: Number(video.last_fetch_at) || 0,
        publishedAt,
        monitoredSince,
        totalPlays: plays,
        rangeDelta,
        buckets,
        granularity: grain,
        latest: latest ? {
          ts: Number(latest.ts),
          plays,
          likes: Number(latest.likes) || 0,
          comments: Number(latest.comments) || 0,
          shares: Number(latest.shares) || 0,
          collects: Number(latest.collects) || 0,
        } : null,
        delta1h: baseline1h ? plays - (Number(baseline1h.plays) || 0) : null,
        delta24h: baseline24h ? plays - (Number(baseline24h.plays) || 0) : null,
        series: series.map((row) => ({ ts: Number(row.ts), plays: Number(row.plays) || 0, likes: Number(row.likes) || 0, comments: Number(row.comments) || 0 })),
      }
    })
    return { videos: list, count: list.length, granularity: grain, groups: listGroups() }
  }

  /**
   * 抓取达人主页的作品列表（用真浏览器截 TikTok 自己的带签名响应）。
   * 只返回预览，不落库；由 importCreatorVideos 决定导入哪些。
   */
  async function scrapeCreator(handle, { maxScrolls = 3, proxy = '' } = {}) {
    // 注意：parseProxy 返回的 host 可能已经带端口，直接再拼 :port 会得到
    // http://127.0.0.1:7890:7890 这种非法地址，Chrome 会直接报 chrome-error
    const proxyUrl = (() => {
      const raw = String(proxy || '').trim()
      if (/^https?:\/\//.test(raw)) return raw
      if (!parsedProxy) return ''
      const host = String(parsedProxy.host || '').trim()
      const port = Number(parsedProxy.port) || 0
      if (!host) return ''
      if (host.includes(':')) return 'http://' + host
      return 'http://' + host + (port ? ':' + port : '')
    })()
    return await scrapeCreatorVideos(handle, { maxScrolls, proxy: proxyUrl, log })
  }

  /**
   * 把选中的作品批量写入监控，并用抓到的数据作为第一条基线快照，
   * 这样导入当天就有播放量基线，后续刷新即可算增量。
   */
  function importCreatorVideos(handle, items = []) {
    const account = String(handle || '').replace(/^@/, '')
    let imported = 0
    for (const item of items) {
      const videoId = String(item.videoId || '').replace(/[^0-9]/g, '')
      if (!videoId) continue
      const url = item.url || ('https://www.tiktok.com/@' + account + '/video/' + videoId)
      upsertVideo({
        videoId,
        url,
        title: item.desc || '',
        author: account,
        thumbnail: item.cover || '',
        publishedAt: Number(item.createTime) || 0,
      }, 'creator')
      insertSnapshot(videoId, {
        plays: Number(item.plays) || 0,
        likes: Number(item.likes) || 0,
        comments: Number(item.comments) || 0,
        shares: Number(item.shares) || 0,
        collects: 0,
      })
      imported += 1
    }
    log('[video-watch] 达人人主页导入 ' + imported + ' 个作品 (@' + account + ')')
    return { imported, handle: account }
  }

  const removeVideo = (videoId) => {
    const id = String(videoId || '').trim()
    if (!id) return 0
    ensureDb().prepare('DELETE FROM video_snapshots WHERE video_id = ?').run(id)
    const result = ensureDb().prepare('DELETE FROM watched_videos WHERE video_id = ?').run(id)
    return Number(result.changes) || 0
  }

  const close = () => { try { if (db) db.close() } catch { /* ignore */ } db = null }

  return { addVideo, refresh, status, removeVideo, fetchVideo, close, downloadVideo, localFile, fetchComments, scrapeCreator, importCreatorVideos, translateToChinese, listGroups, createGroup, renameGroup, deleteGroup, assignVideoGroup }
}
