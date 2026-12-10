import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

function parseCookies(headerValue) {
  const raw = Array.isArray(headerValue) ? headerValue.join(', ') : String(headerValue || '')
  const out = []
  for (const part of raw.split(',')) {
    const first = part.split(';')[0].trim()
    if (/^[A-Za-z0-9_-]+=/.test(first)) out.push(first)
  }
  return out.join('; ')
}

// 先从一个视频页拿 cookie
const videoId = process.argv[2] || '7716262498856406294'
const page = await httpRequest('https://www.tiktok.com/@i/video/' + videoId, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
})
const cookie = parseCookies(page.headers['set-cookie'])
const msToken = (cookie.match(/msToken=([^;]+)/) || [])[1] || ''
const author = (page.text.match(/"uniqueId":"([^"]+)"/) || [])[1] || ''
const secUid = (page.text.match(/"secUid":"([^"]+)"/) || [])[1] || ''
console.log('作者:', author, '| secUid:', secUid ? secUid.slice(0, 24) + '…' : '未拿到')

const base = { 'user-agent': UA, referer: 'https://www.tiktok.com/', accept: 'application/json, text/plain, */*', cookie }

async function probe(label, url) {
  try {
    const response = await httpRequest(url, { proxy, timeoutMs: 40000, headers: base })
    const text = response.text || ''
    let parsed = null
    try { parsed = JSON.parse(text) } catch { /* ignore */ }
    const keys = parsed ? Object.keys(parsed).slice(0, 8).join(',') : ''
    console.log('')
    console.log('[' + label + '] 状态', response.status, '| 长度', text.length, '| keys:', keys || text.slice(0, 80).replace(/\s+/g, ' '))
    return parsed
  } catch (error) {
    console.log('[' + label + '] ERR', String(error.message).slice(0, 90))
    return null
  }
}

// 1) 达人详情
const userDetail = await probe('user/detail', 'https://www.tiktok.com/api/user/detail/?uniqueId=' + encodeURIComponent(author) + '&aid=1988' + (msToken ? '&msToken=' + encodeURIComponent(msToken) : ''))
if (userDetail && userDetail.userInfo && userDetail.userInfo.user) {
  const user = userDetail.userInfo.user
  console.log('  昵称:', user.nickname, '| 粉丝:', user.followerCount, '| 作品数:', user.videoCount, '| 获赞:', user.heartCount)
  if (user.secUid) console.log('  secUid:', user.secUid.slice(0, 30) + '…')
}

// 2) 达人作品列表
if (secUid) {
  const items = await probe('post/item_list', 'https://www.tiktok.com/api/post/item_list/?secUid=' + encodeURIComponent(secUid) + '&count=10&cursor=0&aid=1988' + (msToken ? '&msToken=' + encodeURIComponent(msToken) : ''))
  if (items && items.itemList) {
    console.log('  作品数:', items.itemList.length, '| 有更多:', items.hasMore)
    const first = items.itemList[0]
    if (first) {
      console.log('  样本:', JSON.stringify({
        id: first.id,
        desc: String(first.desc || '').slice(0, 50),
        plays: first.stats && first.stats.playCount,
        likes: first.stats && first.stats.diggCount,
        comments: first.stats && first.stats.commentCount,
        createTime: first.createTime,
      }))
    }
  }
}

// 3) 评论回复
const replies = await probe('comment/reply', 'https://www.tiktok.com/api/comment/list/reply/?aweme_id=' + videoId + '&comment_id=0&count=5&cursor=0&aid=1988')
if (replies) console.log('  comments keys:', Object.keys(replies).slice(0, 6).join(','))

// 4) 搜索（通常需要签名）
await probe('search/general', 'https://www.tiktok.com/api/search/general/full/?keyword=omelette&aid=1988&count=5&cursor=0')
