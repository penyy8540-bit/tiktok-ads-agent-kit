import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const statements = await service.request(shop, '/finance/202309/statements', {
  query: { page_size: 10, sort_field: 'statement_time', sort_order: 'DESC' },
})
const list = statements?.data?.statements || []
console.log('结算单数:', list.length)
console.log('时间范围:', list[0] ? new Date(list[0].statement_time * 1000).toISOString().slice(0, 10) : '-', '~', list[list.length - 1] ? new Date(list[list.length - 1].statement_time * 1000).toISOString().slice(0, 10) : '-')

let affiliate = null
let adFee = null
let scanned = 0

for (const statement of list) {
  const detail = await service.request(shop, '/finance/202501/statements/' + statement.id + '/statement_transactions', {
    query: { page_size: 100, sort_field: 'order_create_time' },
  })
  const transactions = detail?.data?.transactions || []
  for (const transaction of transactions) {
    scanned += 1
    const fee = transaction.fee_tax_breakdown?.fee || {}
    if (!affiliate && Number(fee.affiliate_commission_amount || 0) > 0) affiliate = transaction
    if (!adFee && Number(fee.gmv_max_ad_fee_amount || 0) > 0) adFee = transaction
  }
  if (affiliate && adFee) break
}

console.log('扫描流水:', scanned, '| 找到达人佣金:', Boolean(affiliate), '| 找到 GMV Max 广告费:', Boolean(adFee))

const show = (label, transaction) => {
  if (!transaction) return
  console.log('')
  console.log('=== ' + label + ' ===')
  console.log('顶层字段:', Object.keys(transaction).join(', '))
  const fee = transaction.fee_tax_breakdown?.fee || {}
  console.log('fee 字段:', Object.keys(fee).join(', '))
  console.log('完整:', JSON.stringify(transaction, null, 1).slice(0, 2000))
}
show('达人佣金流水', affiliate)
show('GMV Max 广告费流水', adFee)
store.close()
