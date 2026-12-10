import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createVideoWatch } from '../../lib/video-watch.js'

const dataDir = path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-ads')
const VIDEO_ID = '9999999999999999999'

// 1) 造一个测试视频 + 按小时递增的快照
const db = new DatabaseSync(path.join(dataDir, 'video-watch.db'))
db.exec('PRAGMA busy_timeout = 15000')
const now = Math.floor(Date.now() / 1000)
const todayStart = (() => { const d = new Date(now * 1000); d.setHours(0, 0, 0, 0); return Math.floor(d.getTime() / 1000) })()

db.prepare('DELETE FROM video_snapshots WHERE video_id = ?').run(VIDEO_ID)
db.prepare('DELETE FROM watched_videos WHERE video_id = ?').run(VIDEO_ID)
db.prepare(`INSERT INTO watched_videos (video_id, url, title, author, author_url, thumbnail, kind, created_at, active, last_fetch_at, published_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(
  VIDEO_ID, 'https://www.tiktok.com/@test/video/' + VIDEO_ID, '测试视频', 'tester', '', '', 'owned', Date.now(), Date.now(), todayStart - 3 * 86400,
)

const insert = db.prepare(`INSERT INTO video_snapshots (video_id, ts, plays, likes, comments, shares, collects) VALUES (?, ?, ?, ?, ?, ?, 0)`)
// 每天 10 万，每小时约 4166；跨 5 天
let plays = 0
for (let day = 4; day >= 0; day -= 1) {
  for (let hour = 0; hour < 24; hour += 1) {
    const ts = todayStart - day * 86400 + hour * 3600
    if (ts > now) break
    plays += 4166
    insert.run(VIDEO_ID, ts, plays, Math.floor(plays / 100), Math.floor(plays / 1000), Math.floor(plays / 2000))
  }
}
db.close()

// 2) 用 status 验证分桶
const watcher = createVideoWatch({ dataDir, log: () => {} })
const hourly = watcher.status({ fromSec: todayStart, toSec: now, granularity: 'hour' })
const daily = watcher.status({ fromSec: todayStart - 6 * 86400, toSec: now, granularity: 'day' })

const hourlyVideo = hourly.videos.find((video) => video.videoId === VIDEO_ID)
const dailyVideo = daily.videos.find((video) => video.videoId === VIDEO_ID)

console.log('=== 按小时（今天）===')
console.log('总播放:', hourlyVideo.totalPlays, '| 发布至今:', Math.round((now - hourlyVideo.publishedAt) / 86400), '天')
console.log('桶数:', hourlyVideo.buckets.length, '| 区间新增:', hourlyVideo.rangeDelta)
console.log('前 5 个桶:', hourlyVideo.buckets.slice(0, 5).map((bucket) => bucket.label + '=' + bucket.delta).join(', '))
console.log('当前小时桶:', hourlyVideo.buckets.filter((bucket) => bucket.partial).map((bucket) => bucket.label + '=' + bucket.delta).join(', '))

console.log('')
console.log('=== 按天（近 7 天）===')
console.log('桶数:', dailyVideo.buckets.length, '| 区间新增:', dailyVideo.rangeDelta)
console.log('每天:', dailyVideo.buckets.map((bucket) => bucket.label + '=' + bucket.delta).join(', '))

// 3) 清理测试数据
const db2 = new DatabaseSync(path.join(dataDir, 'video-watch.db'))
db2.prepare('DELETE FROM video_snapshots WHERE video_id = ?').run(VIDEO_ID)
db2.prepare('DELETE FROM watched_videos WHERE video_id = ?').run(VIDEO_ID)
db2.close()
watcher.close()
console.log('')
console.log('测试数据已清理')
