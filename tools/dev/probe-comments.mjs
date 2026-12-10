import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const videoId = process.argv[2] || '7716262498856406294'

// 先拿 cookie
const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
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
const msToken = (cookie.match(/msToken=([^;]+)/) || [])[1] || ''
console.log('cookie 就绪:', cookie.split('; ').length, '条 | msToken:', msToken ? '有' : '无')

const candidates = [
  'https://www.tiktok.com/api/comment/list/?aweme_id=' + videoId + '&count=20&cursor=0&aid=1988&msToken=' + encodeURIComponent(msToken),
  'https://www.tiktok.com/api/comment/list/?aweme_id=' + videoId + '&count=20&cursor=0&aid=1988',
  'https://www.tiktok.com/api/comment/list/?aweme_id=' + videoId + '&count=20&cursor=0&aid=1988&app_language=en&region=GB&msToken=' + encodeURIComponent(msToken),
]

for (const url of candidates) {
  try {
    const response = await httpRequest(url, {
      proxy, timeoutMs: 40000,
      headers: { 'user-agent': UA, referer: 'https://www.tiktok.com/', cookie, accept: 'application/json, text/plain, */*' },
    })
    const text = response.text || ''
    console.log('')
    console.log('状态', response.status, '| 长度', text.length, '| 前 120:', text.slice(0, 120).replace(/\s+/g, ' '))
    try {
      const json = JSON.parse(text)
      const comments = json.comments || []
      console.log('  comments:', comments.length, '| total:', json.total, '| has_more:', json.has_more)
      if (comments[0]) {
        console.log('  字段:', Object.keys(comments[0]).join(','))
        console.log('  样本:', JSON.stringify({
          text: comments[0].text,
          likes: comments[0].digg_count,
          user: comments[0].user && comments[0].user.unique_id,
          time: comments[0].create_time,
        }).slice(0, 300))
      }
    } catch { /* 非 JSON */ }
  } catch (error) {
    console.log('ERR', String(error.message).slice(0, 100))
  }
}
