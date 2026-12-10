import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA_APP = 'com.ss.android.ugc.trill/2613 (Linux; U; Android 10; en_US; Pixel 4; Build/QQ3A.200805.001; Cronet/58.0.2991.0)'
const handle = (process.argv[2] || 'midlifemum_finds').replace(/^@/, '')

// 1) 先拿 secUid（从主页 HTML）
const UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const profile = await httpRequest('https://www.tiktok.com/@' + handle, {
  proxy, timeoutMs: 40000, headers: { 'user-agent': UA_WEB, 'accept-language': 'en-US,en;q=0.9' },
})
const secUid = (profile.text.match(/"secUid":"([^"]+)"/) || [])[1] || ''
const userId = (profile.text.match(/"id":"(\d{15,20})","shortId"/) || [])[1] || ''
console.log('secUid:', secUid ? secUid.slice(0, 30) + '…' : '无', '| userId:', userId || '无')

const common = '&device_platform=android&aid=1180&app_name=trill&version_code=2613&version_name=26.1.3&os_version=10&device_type=Pixel 4&channel=googleplay&app_language=en&region=GB&language=en'

const candidates = [
  ['aweme/post', 'https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/aweme/post/?sec_user_id=' + encodeURIComponent(secUid) + '&count=10&max_cursor=0' + common],
  ['aweme/post (aliasg)', 'https://api22-normal-c-alisg.tiktokv.com/aweme/v1/aweme/post/?sec_user_id=' + encodeURIComponent(secUid) + '&count=10&max_cursor=0' + common],
  ['aweme/detail', 'https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/aweme/detail/?aweme_id=7716262498856406294' + common],
  ['user/detail app', 'https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/user/?sec_user_id=' + encodeURIComponent(secUid) + common],
]

for (const [label, url] of candidates) {
  try {
    const response = await httpRequest(url, { proxy, timeoutMs: 40000, headers: { 'user-agent': UA_APP, accept: 'application/json' } })
    const text = response.text || ''
    let parsed = null
    try { parsed = JSON.parse(text) } catch { /* ignore */ }
    const awemeList = parsed && (parsed.aweme_list || (parsed.user && parsed.user.aweme_list))
    console.log('')
    console.log('[' + label + '] 状态', response.status, '| 长度', text.length)
    if (awemeList) {
      console.log('  作品数:', awemeList.length, '| has_more:', parsed.has_more)
      const first = awemeList[0]
      if (first) {
        console.log('  样本:', JSON.stringify({
          id: first.aweme_id,
          desc: String(first.desc || '').slice(0, 40),
          plays: first.statistics && first.statistics.play_count,
          likes: first.statistics && first.statistics.digg_count,
          comments: first.statistics && first.statistics.comment_count,
          time: first.create_time,
        }))
      }
    } else {
      console.log('  前 150:', text.slice(0, 150).replace(/\s+/g, ' '))
    }
  } catch (error) {
    console.log('[' + label + '] ERR', String(error.message).slice(0, 90))
  }
}
