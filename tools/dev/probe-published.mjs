import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const text = page.text
for (const pattern of ['createTime', 'create_time', 'publishTime', 'timestamp']) {
  const index = text.indexOf('"' + pattern + '"')
  const bare = text.indexOf(pattern + '":')
  const at = index >= 0 ? index : bare
  console.log(pattern, '->', at >= 0 ? text.slice(at, at + 90).replace(/\s+/g, ' ') : '未找到')
}
// 统计 playCount 附近，确认取到的是哪个视频的数据
const playIdx = text.indexOf('"playCount"')
console.log('')
console.log('playCount 附近:', playIdx >= 0 ? text.slice(playIdx - 200, playIdx + 80).replace(/\s+/g, ' ') : '无')
