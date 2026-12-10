import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const text = page.text
const unescape = (value) => String(value || '').split('\\u002F').join('/').split('\\/').join('/').split('\\u0026').join('&')
const matched = text.match(/"playAddr"\s*:\s*"([^"]+)"/)
console.log('playAddr 原始:', matched ? matched[1].slice(0, 140) : '无')
const url = matched ? unescape(matched[1]) : ''
console.log('playAddr 反转义:', url.slice(0, 160))

if (url) {
  for (const [label, headers] of [
    ['裸请求', { 'user-agent': UA }],
    ['带 referer', { 'user-agent': UA, referer: 'https://www.tiktok.com/' }],
    ['带 range', { 'user-agent': UA, referer: 'https://www.tiktok.com/', range: 'bytes=0-' }],
  ]) {
    try {
      const response = await httpRequest(url, { proxy, timeoutMs: 60000, headers })
      const bytes = response.buffer ? response.buffer.length : 0
      console.log(label, '-> 状态', response.status, '| 字节', bytes, '| content-type:', response.headers['content-type'], '| 前16字节:', response.buffer ? response.buffer.slice(0, 16).toString('hex') : '-')
      if (response.status >= 300 && response.status < 400) console.log('   location:', response.headers.location)
    } catch (error) {
      console.log(label, '-> ERR', String(error.message).slice(0, 120))
    }
  }
}
