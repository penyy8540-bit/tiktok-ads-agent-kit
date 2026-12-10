import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 找最近一个有达人佣金的结算单
const statements = await service.request(shop, '/finance/202309/statements', { query: { page_size: 10, sort_field: 'statement_time', sort_order: 'DESC' } })
const list = statements?.data?.statements || []
console.log('结算单数量:', list.length)
let target = null
for (const statement of list) {
  const detail = await service.request(shop, '/finance/202501/statements/' + statement.id + '/statement_transactions', {
    query: { page_size: 20, sort_field: 'order_create_time' },
  })
  const transactions = detail?.data?.statement_transactions || []
  for (const transaction of transactions) {
    const fee = transaction.fee_tax_breakdown?.fee || {}
    if (Number(fee.affiliate_commission_amount || 0) > 0) {
      target = { statementId: statement.id, transaction }
      break
    }
  }
  if (target) break
}

if (!target) {
  console.log('没找到有达人佣金的流水')
  store.close()
  process.exit(0)
}

console.log('')
console.log('=== 有达人佣金的流水：顶层字段 ===')
console.log(Object.keys(target.transaction).join(', '))
console.log('')
console.log('=== 完整结构（截断 2500 字）===')
console.log(JSON.stringify(target.transaction, null, 1).slice(0, 2500))
store.close()
