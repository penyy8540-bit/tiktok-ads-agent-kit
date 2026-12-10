import { scrapeCreatorVideos } from '../../lib/tiktok-browser.js'

const handle = process.argv[2] || 'midlifemum_finds'
const started = Date.now()
const tick = setInterval(() => {
  console.log('[t+' + Math.round((Date.now() - started) / 1000) + 's] 仍在运行…')
}, 5000)

try {
  const result = await scrapeCreatorVideos(handle, {
    proxy: 'http://127.0.0.1:7890',
    maxScrolls: 3,
    port: 9555,
    log: (message) => console.log(message),
  })
  console.log('')
  console.log('达人信息:', result.userInfo ? JSON.stringify(result.userInfo) : '未取到')
  console.log('作品数:', result.items.length)
  for (const item of result.items.slice(0, 6)) {
    console.log('  ', item.videoId, '| 播放', item.plays, '| 赞', item.likes, '| 评论', item.comments, '|', String(item.desc || '').slice(0, 34))
  }
} catch (error) {
  console.log('失败:', error.message)
} finally {
  clearInterval(tick)
}
