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
const target = conversations.find((c) => (c.participants || []).some((p) => String(p.nickname || '').indexOf('ddog476') >= 0))
if (!target) {
  console.log('没找到 ddog476，列出所有买家昵称：')
  for (const c of conversations) {
    const buyer = (c.participants || []).find((p) => p.role === 'BUYER')
    console.log(' -', buyer?.nickname, '| 会话', c.id, '| 最后消息角色', c.latest_message?.sender?.role, '| 未读', c.unread_count)
  }
  process.exit(0)
}

console.log('=== ddog476 会话 ===')
console.log('会话 ID:', target.id)
console.log('未读:', target.unread_count, '| 可发送:', target.can_send_message)
console.log('参与者:', (target.participants || []).map((p) => p.role + ':' + p.nickname + '(user_id=' + p.user_id + ')').join(' / '))
console.log('最后消息:', JSON.stringify(target.latest_message).slice(0, 400))

async function tryQuery(label, query) {
  try {
    const response = await service.request(shop, '/customer_service/202309/conversations/' + target.id + '/messages', { query })
    const messages = response?.data?.messages || []
    const roles = messages.map((m) => String(m.sender?.role || '?'))
    console.log('✅', label, '-> 条数', messages.length, '| 角色', [...new Set(roles)].join(','), '| 有下一页', Boolean(response?.data?.next_page_token))
    return messages
  } catch (error) {
    console.log('❌', label, '->', String(error.message).slice(0, 120))
    return null
  }
}

await tryQuery('page_size=10', { page_size: 10 })
await tryQuery('page_size=20', { page_size: 20 })
await tryQuery('page_size=50', { page_size: 50 })
await tryQuery('带 sort_order=DESC', { page_size: 20, sort_order: 'DESC' })
await tryQuery('带 sort_order=ASC', { page_size: 20, sort_order: 'ASC' })

// 会话列表里的会话可能不止一个属于该买家
const buyerId = (target.participants || []).find((p) => p.role === 'BUYER')?.user_id
console.log('')
console.log('=== 同一买家的其他会话（user_id ' + buyerId + '）===')
for (const conv of conversations) {
  const other = (conv.participants || []).find((p) => p.role === 'BUYER')
  if (other && String(other.user_id) === String(buyerId)) {
    console.log(' - 会话', conv.id, '| 最后消息角色', conv.latest_message?.sender?.role, '| 内容', String(conv.latest_message?.content || '').slice(0, 120))
  }
}
store.close()
