import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 会话列表到底有多少个（翻页）
let token = ''
let total = 0
const all = []
for (let page = 0; page < 20; page += 1) {
  const response = await service.request(shop, '/customer_service/202309/conversations', {
    query: { page_size: 20, ...(token ? { page_token: token } : {}) },
  })
  const batch = response?.data?.conversations || []
  total += batch.length
  for (const conv of batch) all.push(conv)
  token = response?.data?.next_page_token || ''
  console.log('会话第', page + 1, '页:', batch.length, '条', token ? '(还有)' : '(完)')
  if (!token) break
}
console.log('会话总数:', total)

// 2) ddog476 的消息原文
const ddog = all.find((c) => (c.participants || []).some((p) => String(p.nickname || '').indexOf('ddog476') >= 0))
if (ddog) {
  const response = await service.request(shop, '/customer_service/202309/conversations/' + ddog.id + '/messages', { query: { page_size: 10 } })
  console.log('')
  console.log('=== ddog476 消息原文 ===')
  for (const message of response?.data?.messages || []) {
    console.log(JSON.stringify({ id: message.id, type: message.type, create_time: message.create_time, is_visible: message.is_visible, sender_role: message.sender?.role, content: message.content }))
  }
}

// 3) 各会话最后消息的角色分布（看有多少是只有我们发的）
const roleCount = {}
for (const conv of all) {
  const role = String(conv.latest_message?.sender?.role || 'NONE')
  roleCount[role] = (roleCount[role] || 0) + 1
}
console.log('')
console.log('最后一条消息的角色分布:', JSON.stringify(roleCount))
store.close()
