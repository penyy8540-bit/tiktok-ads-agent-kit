import { normalizeConfig } from '../../lib/config.js'
import { createVideoWatch } from '../../lib/video-watch.js'
import { httpRequest, parseProxy } from '../../lib/transport.js'

const settings = normalizeConfig({ proxy: 'auto' })
const watcher = createVideoWatch({ dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads', proxy: 'http://127.0.0.1:7890', log: (m) => console.log('[vw]', m) })

const videoId = process.argv[2] || '7106594312292453675'

// 1) 试 embed 页面能否拿到 playAddr
for (const url of [
  'https://www.tiktok.com/embed/v2/' + videoId,
  'https://www.tiktok.com/embed/' + videoId,
  'https://m.tiktok.com/v/' + videoId + '.html',
]) {
  try {
    const response = await httpRequest(url, { proxy: parseProxy('http://127.0.0.1:7890'), timeoutMs: 25000, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36' } })
    const text = response.text || ''
    const mp4 = String(text).match(/https?:\\?\/\\?\/[^"'\s]+?\.mp4[^"'\s]*/g) || []
    const playAddr = String(text).match(/"(?:playAddr|downloadAddr|play_url)"\s*:\s*"([^"]+)"/)
    console.log(url.slice(0, 60), '-> 长度', String(text).length, '| mp4 链接数', mp4.length, '| playAddr', playAddr ? playAddr[1].slice(0, 80) : '无')
    if (mp4[0]) console.log('   样例:', mp4[0].slice(0, 160))
  } catch (error) {
    console.log(url.slice(0, 60), '-> ERR', String(error.message).slice(0, 90))
  }
}
try { watcher.close() } catch {}
