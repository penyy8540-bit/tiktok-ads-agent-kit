import fs from 'node:fs'
import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})

/** 从 set-cookie 头里正确解析出多个 cookie（逗号分隔，且每个只取 name=value） */
function parseCookies(headerValue) {
  const raw = Array.isArray(headerValue) ? headerValue.join(', ') : String(headerValue || '')
  const out = []
  for (const part of raw.split(',')) {
    const first = part.split(';')[0].trim()
    if (/^[A-Za-z0-9_-]+=/.test(first)) out.push(first)
  }
  return out.join('; ')
}

const cookie = parseCookies(page.headers['set-cookie'])
console.log('cookie 条数:', cookie.split('; ').length)
console.log('cookie:', cookie.slice(0, 200))
console.log('')

const unescape = (value) => String(value || '').split('\\u002F').join('/').split('\\/').join('/').split('\\u0026').join('&')
const matched = page.text.match(/"playAddr"\s*:\s*"([^"]+)"/)
const url = matched ? unescape(matched[1]) : ''

const response = await httpRequest(url, {
  proxy, timeoutMs: 120000,
  headers: {
    'user-agent': UA,
    referer: 'https://www.tiktok.com/',
    cookie,
    accept: '*/*',
    'accept-encoding': 'identity',
    range: 'bytes=0-',
    'sec-fetch-dest': 'video',
    'sec-fetch-mode': 'no-cors',
    'sec-fetch-site': 'cross-site',
    origin: 'https://www.tiktok.com',
  },
})
const bytes = response.buffer ? response.buffer.length : 0
const head = response.buffer ? response.buffer.slice(0, 16).toString('hex') : ''
console.log('下载状态:', response.status, '| 字节:', bytes, '| type:', response.headers['content-type'])
console.log('前16字节:', head, '| 是 mp4:', head.includes('66747970'))
if (bytes > 100000) {
  fs.writeFileSync(process.env.TEMP + '\\mp4-ok.mp4', response.buffer)
  console.log('已保存测试文件:', process.env.TEMP + '\\mp4-ok.mp4')
}
