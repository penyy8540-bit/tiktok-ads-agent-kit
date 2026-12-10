import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const text = 'why do my eggs always stick even with oil'

async function tryTranslate(label, url, headers) {
  try {
    const response = await httpRequest(url, { proxy, timeoutMs: 25000, headers })
    const body = response.text || ''
    console.log('[' + label + '] 状态', response.status, '| 长度', body.length)
    console.log('   前 220:', body.slice(0, 220).replace(/\s+/g, ' '))
    return body
  } catch (error) {
    console.log('[' + label + '] ERR', String(error.message).slice(0, 100))
    return ''
  }
}

// 1) Google 免费翻译接口
const google = await tryTranslate(
  'google gtx',
  'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=' + encodeURIComponent(text),
  { 'user-agent': UA, accept: 'application/json' },
)
if (google) {
  try {
    const parsed = JSON.parse(google)
    console.log('   译:', parsed && parsed[0] ? parsed[0].map((seg) => seg[0]).join('') : '(解析失败)')
  } catch { /* ignore */ }
}

console.log('')
// 2) TikTok 自己的评论翻译接口
await tryTranslate(
  'tiktok translate',
  'https://www.tiktok.com/api/comment/translate/?aid=1988&text=' + encodeURIComponent(text) + '&target_language=zh-Hans',
  { 'user-agent': UA, referer: 'https://www.tiktok.com/', accept: 'application/json' },
)
