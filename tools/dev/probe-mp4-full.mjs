import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const text = page.text
const unescape = (value) => String(value || '').split('\\u002F').join('/').split('\\/').join('/').split('\\u0026').join('&').split('&amp;').join('&')

const play = text.match(/"playAddr"\s*:\s*"([^"]+)"/)
const full = play ? unescape(play[1]) : ''
console.log('playAddr 长度:', full.length)
console.log('完整 URL:', full)
console.log('')

// bitrateInfo 里的 UrlList
const bitrateBlock = text.match(/"bitrateInfo"\s*:\s*(\[.*?\])\s*,\s*"/)
if (bitrateBlock) {
  console.log('bitrateInfo 片段:', bitrateBlock[1].slice(0, 900))
} else {
  const idx = text.indexOf('"bitrateInfo"')
  console.log('bitrateInfo 附近:', idx >= 0 ? text.slice(idx, idx + 900) : '无')
}
console.log('')

// 精确请求完整 URL，带各种头
const cookieHeader = (() => {
  const raw = page.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : [])
  return list.map((item) => String(item).split(';')[0]).join('; ')
})()

for (const [label, headers] of [
  ['full+referer+cookie', { 'user-agent': UA, referer: 'https://www.tiktok.com/', cookie: cookieHeader, accept: '*/*', 'accept-encoding': 'identity' }],
  ['full+browserlike', { 'user-agent': UA, referer: 'https://www.tiktok.com/', cookie: cookieHeader, accept: '*/*', 'accept-encoding': 'identity', 'sec-fetch-dest': 'video', 'sec-fetch-mode': 'no-cors', 'sec-fetch-site': 'cross-site', origin: 'https://www.tiktok.com' }],
]) {
  try {
    const response = await httpRequest(full, { proxy, timeoutMs: 60000, headers })
    console.log(label, '-> 状态', response.status, '| 字节', response.buffer ? response.buffer.length : 0, '| type', response.headers['content-type'])
  } catch (error) {
    console.log(label, '-> ERR', String(error.message).slice(0, 110))
  }
}
