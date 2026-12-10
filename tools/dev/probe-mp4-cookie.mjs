import { httpRequest, parseProxy } from '../../lib/transport.js'
import { execFileSync } from 'node:child_process'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

// 1) 先看系统有没有 yt-dlp / ffmpeg
for (const tool of ['yt-dlp', 'yt-dlp.exe', 'youtube-dl']) {
  try {
    const out = execFileSync(tool, ['--version'], { timeout: 15000, encoding: 'utf8' }).trim()
    console.log(tool, '可用:', out)
  } catch { console.log(tool, '不可用') }
}

// 2) 用页面 cookie 再试 playAddr
const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const setCookie = page.headers['set-cookie']
const cookieList = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : [])
const cookie = cookieList.map((item) => String(item).split(';')[0]).join('; ')
console.log('')
console.log('拿到 cookie 数:', cookieList.length, '| 片段:', cookie.slice(0, 120))

const unescape = (value) => String(value || '').split('\\u002F').join('/').split('\\/').join('/').split('\\u0026').join('&')
const matched = page.text.match(/"playAddr"\s*:\s*"([^"]+)"/)
const url = matched ? unescape(matched[1]) : ''
console.log('playAddr:', url.slice(0, 120))

if (url) {
  for (const [label, headers] of [
    ['cookie + referer', { 'user-agent': UA, referer: 'https://www.tiktok.com/', cookie, 'accept': '*/*', 'accept-language': 'en-US,en;q=0.9' }],
    ['cookie only', { 'user-agent': UA, cookie }],
  ]) {
    try {
      const response = await httpRequest(url, { proxy, timeoutMs: 60000, headers })
      console.log(label, '-> 状态', response.status, '| 字节', response.buffer ? response.buffer.length : 0, '| type', response.headers['content-type'])
    } catch (error) {
      console.log(label, '-> ERR', String(error.message).slice(0, 100))
    }
  }
}

// 3) 试 downloadAddr
const dl = page.text.match(/"downloadAddr"\s*:\s*"([^"]+)"/)
if (dl) {
  const dlUrl = unescape(dl[1])
  try {
    const response = await httpRequest(dlUrl, { proxy, timeoutMs: 60000, headers: { 'user-agent': UA, referer: 'https://www.tiktok.com/', cookie } })
    console.log('downloadAddr -> 状态', response.status, '| 字节', response.buffer ? response.buffer.length : 0)
  } catch (error) { console.log('downloadAddr -> ERR', String(error.message).slice(0, 100)) }
}
