import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 会话列表完整结构
const list = await service.request(shop, '/customer_service/202309/conversations', { query: { page_size: 5 } })
const conversations = list?.data?.conversations || []
console.log('=== 会话数:', conversations.length, '| next_page_token:', list?.data?.next_page_token ? '有' : '无')
const first = conversations[0]
if (first) {
  console.log('=== 会话字段 ===')
  console.log(Object.keys(first).join(', '))
  console.log(JSON.stringify(first, null, 1).slice(0, 1600))
}

// 2) 消息接口
const conversationId = first?.id
if (conversationId) {
  console.log('')
  console.log('=== 消息接口探测（会话 ' + conversationId + '）===')
  const candidates = [
    ['GET', '/customer_service/202309/messages', { query: { conversation_id: conversationId, page_size: 10 } }],
    ['GET', '/customer_service/202309/conversations/' + conversationId + '/messages', { query: { page_size: 10 } }],
    ['POST', '/customer_service/202309/conversations/message/list', { method: 'POST', body: { conversation_id: conversationId, page_size: 10 } }],
  ]
  for (const [method, p, opts] of candidates) {
    try {
      const d = await service.request(shop, p, { method, ...opts })
      const keys = Object.keys(d?.data || {})
      const msgs = d?.data?.messages || d?.data?.message_list || []
      console.log('✅', method, p, '-> keys:', keys.join(','), '| 消息数:', msgs.length)
      if (msgs[0]) {
        console.log('   消息字段:', Object.keys(msgs[0]).join(', '))
        console.log('   样本:', JSON.stringify(msgs[0]).slice(0, 700))
      }
    } catch (e) {
      console.log('❌', method, p, '->', String(e.message).slice(0, 130))
    }
  }
}
store.close()
