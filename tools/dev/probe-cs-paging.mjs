import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const list = await service.request(shop, '/customer_service/202309/conversations', { query: { page_size: 20 } })
const conversations = list?.data?.conversations || []
console.log('会话数:', conversations.length)

// 找消息最多的会话
let target = null
for (const conv of conversations) {
  try {
    const page = await service.request(shop, '/customer_service/202309/conversations/' + conv.id + '/messages', { query: { page_size: 10 } })
    const messages = page?.data?.messages || []
    const hasToken = Boolean(page?.data?.next_page_token)
    if (!target || messages.length >= (target.count || 0)) {
      target = { id: conv.id, count: messages.length, hasToken, nickname: (conv.participants || []).find((p) => p.role === 'BUYER')?.nickname }
    }
  } catch { /* ignore */ }
}
console.log('目标会话:', target)

// 逐页跟进，看 next_page_token 是往前还是往后
let token = ''
const seen = []
for (let page = 0; page < 8; page += 1) {
  const response = await service.request(shop, '/customer_service/202309/conversations/' + target.id + '/messages', {
    query: { page_size: 10, ...(token ? { page_token: token } : {}) },
  })
  const messages = response?.data?.messages || []
  const times = messages.map((m) => Number(m.create_time)).sort((a, b) => a - b)
  const roles = messages.map((m) => String(m.sender?.role || ''));
  console.log('第' + (page + 1) + '页: 条数=' + messages.length + ' 时间范围=' +
    (times.length ? new Date(times[0] * 1000).toISOString().slice(11, 19) + '~' + new Date(times[times.length - 1] * 1000).toISOString().slice(11, 19) : '-') +
    ' 角色=' + [...new Set(roles)].join(',') + ' 有下一页=' + Boolean(response?.data?.next_page_token))
  for (const message of messages) seen.push(message.id)
  token = response?.data?.next_page_token || ''
  if (!token) break
}
console.log('累计不重复消息:', new Set(seen).size, '/ 总计', seen.length)
store.close()
