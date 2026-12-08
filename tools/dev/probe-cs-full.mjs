import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const convId = '7716801622500229398'

// 完整 JSON，不做任何截断
const response = await service.request(shop, '/customer_service/202309/conversations/' + convId + '/messages', { query: { page_size: 10 } })
console.log('===== 完整原始返回 =====')
console.log(JSON.stringify(response, null, 2).slice(0, 3000))

// 该买家在整个会话列表里到底有几个会话
const buyerUserId = '7495620308561398120'
let token = ''
const seen = new Set()
const mine = []
let pages = 0
for (let page = 0; page < 30; page += 1) {
  const data = await service.request(shop, '/customer_service/202309/conversations', {
    query: { page_size: 20, ...(token ? { page_token: token } : {}) },
  })
  const batch = data?.data?.conversations || []
  pages += 1
  for (const conv of batch) {
    if (seen.has(conv.id)) continue
    seen.add(conv.id)
    const buyer = (conv.participants || []).find((p) => p.role === 'BUYER')
    if (buyer && String(buyer.user_id) === buyerUserId) {
      mine.push({ id: conv.id, latestRole: conv.latest_message?.sender?.role, latestTime: conv.latest_message?.create_time, content: String(conv.latest_message?.content || '').slice(0, 100) })
    }
  }
  token = data?.data?.next_page_token || ''
  if (!token) break
}
console.log('')
console.log('会话去重总数:', seen.size, '| 翻了', pages, '页')
console.log('该买家(user_id ' + buyerUserId + ')的会话数:', mine.length)
for (const conv of mine) console.log('  -', JSON.stringify(conv))
store.close()
