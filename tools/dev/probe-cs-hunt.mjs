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
const msgId = '7716803498856515606'

// 1) 完整原始 JSON（看有没有被忽略的字段）
const response = await service.request(shop, '/customer_service/202309/conversations/' + convId + '/messages', { query: { page_size: 10 } })
const messages = response?.data?.messages || []
console.log('=== 消息完整字段 ===')
for (const message of messages) {
  console.log(JSON.stringify(message, null, 1))
}

// 2) 不同 API 版本
console.log('')
console.log('=== 版本探测 ===')
const versions = ['202309', '202310', '202401', '202405', '202407', '202412', '202501', '202506', '202601']
for (const version of versions) {
  try {
    const data = await service.request(shop, '/customer_service/' + version + '/conversations/' + convId + '/messages', { query: { page_size: 5 } })
    const first = (data?.data?.messages || [])[0]
    console.log('✅', version, '-> 条数', (data?.data?.messages || []).length, '| 首条 type:', first?.type, '| content:', String(first?.content || '').slice(0, 90))
  } catch (error) {
    console.log('❌', version, '->', String(error.message).match(/code=\d+[^,]*/)?.[0] || String(error.message).slice(0, 60))
  }
}

// 3) 会话详情/其他可能的路径
console.log('')
console.log('=== 其他路径 ===')
for (const p of [
  '/customer_service/202309/conversations/' + convId,
  '/customer_service/202309/conversations/' + convId + '/detail',
  '/customer_service/202309/message/' + msgId,
  '/customer_service/202309/conversations/' + convId + '/message/' + msgId,
]) {
  try {
    const data = await service.request(shop, p)
    console.log('✅', p, '->', JSON.stringify(data?.data || {}).slice(0, 200))
  } catch (error) {
    console.log('❌', p, '->', String(error.message).match(/code=\d+/)?.[0] || '')
  }
}
store.close()
