import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const unescape = (value) => String(value || '').split('\\u002F').join('/').split('\\/').join('/').split('\\u0026').join('&')
const matched = page.text.match(/"playAddr"\s*:\s*"([^"]+)"/)
const url = matched ? unescape(matched[1]) : ''
console.log('URL 长度:', url.length)

const out = process.env.TEMP + '\\mp4-test.mp4'
try { fs.rmSync(out, { force: true }) } catch {}
console.log('')
console.log('=== curl 直连 CDN ===')
const sw = Date.now()
try {
  const stdout = execFileSync('curl.exe', [
    '-sS', '-L', '--max-time', '90',
    '--proxy', 'http://127.0.0.1:7890',
    '-H', 'user-agent: ' + UA,
    '-H', 'referer: https://www.tiktok.com/',
    '-o', out,
    '-w', 'status=%{http_code} size=%{size_download} type=%{content_type}',
    url,
  ], { timeout: 120000, encoding: 'utf8' })
  console.log(stdout.trim(), '| 耗时', Date.now() - sw, 'ms')
  if (fs.existsSync(out)) {
    const stat = fs.statSync(out)
    const head = fs.readFileSync(out).slice(0, 16).toString('hex')
    console.log('文件大小:', stat.size, '| 前16字节:', head, '| 是 mp4:', head.includes('66747970'))
  }
} catch (error) {
  console.log('curl 失败:', String(error.message).slice(0, 160))
}
