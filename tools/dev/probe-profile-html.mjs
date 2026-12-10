import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const handle = (process.argv[2] || 'midlifemum_finds').replace(/^@/, '')

const url = 'https://www.tiktok.com/@' + handle
const response = await httpRequest(url, { proxy, timeoutMs: 45000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' } })
console.log('主页状态:', response.status, '| HTML 长度:', response.text.length)

const html = response.text
// 1) 用户信息
const follower = (html.match(/"followerCount":(\d+)/) || [])[1]
const heart = (html.match(/"heartCount":(\d+)/) || [])[1]
const videoCount = (html.match(/"videoCount":(\d+)/) || [])[1]
const nickname = (html.match(/"nickname":"([^"]+)"/) || [])[1]
const secUid = (html.match(/"secUid":"([^"]+)"/) || [])[1]
console.log('昵称:', nickname, '| 粉丝:', follower, '| 获赞:', heart, '| 作品数:', videoCount)

// 2) 作品列表（HTML 里通常带 itemList / ItemModule）
const itemListMatch = html.match(/"itemList":\[(.*?)\],"hasMore"/s)
console.log('')
console.log('itemList 片段:', itemListMatch ? itemListMatch[1].slice(0, 200) : '未找到')

// 3) 尝试从 ItemModule 提取每个视频的 id + stats
const itemIds = [...html.matchAll(/"id":"(\d{18,20})","desc"/g)].map((m) => m[1])
console.log('匹配到的视频 id 数:', itemIds.length, itemIds.slice(0, 5).join(', '))

const playCounts = [...html.matchAll(/"playCount":(\d+)/g)].map((m) => Number(m[1]))
console.log('playCount 出现次数:', playCounts.length, playCounts.slice(0, 8).join(', '))
const diggCounts = [...html.matchAll(/"diggCount":(\d+)/g)].map((m) => Number(m[1]))
console.log('diggCount 出现次数:', diggCounts.length, diggCounts.slice(0, 8).join(', '))

// 4) 更稳的路径：script 标签里的 __UNIVERSAL_DATA
const universalIdx = html.indexOf('__UNIVERSAL_DATA_FOR_REHYDRATION__')
console.log('')
console.log('UNIVERSAL_DATA 位置:', universalIdx >= 0 ? universalIdx : '未找到')
if (universalIdx >= 0) {
  const snippet = html.slice(universalIdx, universalIdx + 300)
  console.log('片段:', snippet.replace(/\s+/g, ' ').slice(0, 300))
  for (const key of ['ItemModule', 'itemList', 'user-post', 'webapp.user-detail']) {
    console.log('  包含', key, ':', html.indexOf(key) >= 0)
  }
}
