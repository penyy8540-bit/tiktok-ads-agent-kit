import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const statements = await service.request(shop, '/finance/202309/statements', { query: { page_size: 5, sort_field: 'statement_time' } })
const list = statements?.data?.statements || []
console.log('结算单数:', list.length)
if (list[0]) {
  console.log('结算单字段:', Object.keys(list[0]).join(', '))
  console.log('第一个:', JSON.stringify(list[0]).slice(0, 400))
}

for (const statement of list.slice(0, 2)) {
  console.log('')
  console.log('=== 结算单', statement.id, '的流水 ===')
  try {
    const detail = await service.request(shop, '/finance/202501/statements/' + statement.id + '/statement_transactions', { query: { page_size: 10, sort_field: 'order_create_time' } })
    const transactions = detail?.data?.statement_transactions || []
    console.log('条数:', transactions.length, '| keys:', Object.keys(detail?.data || {}).join(','))
    if (transactions[0]) {
      console.log('顶层字段:', Object.keys(transactions[0]).join(', '))
      const fee = transactions[0].fee_tax_breakdown?.fee || transactions[0].fee || {}
      console.log('fee 字段:', Object.keys(fee).join(', '))
      console.log('完整样本:', JSON.stringify(transactions[0]).slice(0, 1600))
    }
  } catch (error) {
    console.log('失败:', String(error.message).slice(0, 160))
  }
}
store.close()
