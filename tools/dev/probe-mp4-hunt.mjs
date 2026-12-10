import { httpRequest, parseProxy } from '../../lib/transport.js'

const proxy = parseProxy('http://127.0.0.1:7890')
const videoId = process.argv[2] || '7716262498856406294'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

async function get(url, headers = {}) {
  return httpRequest(url, { proxy, timeoutMs: 40000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...headers } })
}

// 1) 页面 HTML 里找 playAddr / downloadAddr / BitrateInfo
const page = await get('https://www.tiktok.com/@i/video/' + videoId)
console.log('页面状态:', page.status, '长度:', page.text.length)
for (const key of ['playAddr', 'downloadAddr', 'play_addr', 'BitrateInfo', 'bitrateInfo', 'main_url']) {
  const index = page.text.indexOf(key)
  console.log('  ' + key + ':', index >= 0 ? ('找到 @' + index + ' -> ' + page.text.slice(index, index + 180).replace(/\s+/g, ' ')) : '未找到')
}
const mp4Matches = page.text.match(/https?:[^"'\\ ]{20,}?\.mp4[^"'\\ ]*/g) || []
console.log('  直接出现的 mp4 链接数:', mp4Matches.length)
if (mp4Matches[0]) console.log('   样例:', mp4Matches[0].slice(0, 200))

// 2) 移动端 feed 接口
const mobile = 'https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/feed/?aweme_id=' + videoId + '&version_code=262&app_name=musical_ly&device_platform=android'
const feed = await get(mobile)
console.log('')
console.log('移动接口状态:', feed.status, '长度:', feed.text.length)
console.log('  内容前 200 字:', feed.text.slice(0, 200).replace(/\s+/g, ' '))

// 3) 试试官方 embed 页
const embed = await get('https://www.tiktok.com/embed/v2/' + videoId, { referer: 'https://www.tiktok.com/' })
console.log('')
console.log('embed 状态:', embed.status, '长度:', embed.text.length)
const embedMp4 = embed.text.match(/https?:[^"'\\ ]{20,}?\.mp4[^"'\\ ]*/g) || []
console.log('  embed 里 mp4 数:', embedMp4.length, embedMp4[0] ? embedMp4[0].slice(0, 160) : '')
