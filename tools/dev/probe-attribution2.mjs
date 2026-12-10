import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const statements = await service.request(shop, '/finance/202309/statements', { query: { page_size: 30, sort_field: 'statement_time', sort_order: 'DESC' } })
const list = statements?.data?.statements || []
console.log('结算单:', list.length)

let sampleKeys = null
let affiliateHits = 0
let adFeeHits = 0
let scanned = 0
let example = null

for (const statement of list) {
  let token = ''
  for (let page = 0; page < 3; page += 1) {
    const detail = await service.request(shop, '/finance/202501/statements/' + statement.id + '/statement_transactions', {
      query: { page_size: 100, sort_field: 'order_create_time', ...(token ? { page_token: token } : {}) },
    })
    const transactions = detail?.data?.statement_transactions || []
    if (!sampleKeys && transactions[0]) {
      sampleKeys = Object.keys(transactions[0])
      console.log('')
      console.log('=== 流水顶层字段 ===')
      console.log(sampleKeys.join(', '))
      const fee = transactions[0].fee_tax_breakdown?.fee || {}
      console.log('=== fee 字段 ===')
      console.log(Object.keys(fee).join(', '))
      console.log('样本:', JSON.stringify(transactions[0]).slice(0, 1200))
    }
    for (const transaction of transactions) {
      scanned += 1
      const fee = transaction.fee_tax_breakdown?.fee || {}
      const affiliate = Number(fee.affiliate_commission_amount || 0)
      const adFee = Number(fee.gmv_max_ad_fee_amount || 0)
      if (affiliate > 0) { affiliateHits += 1; if (!example) example = transaction }
      if (adFee > 0) adFeeHits += 1
    }
    token = detail?.data?.next_page_token || ''
    if (!token) break
  }
  if (affiliateHits > 0 && adFeeHits > 0) break
}

console.log('')
console.log('扫描流水:', scanned, '| 有达人佣金:', affiliateHits, '| 有 GMV Max 广告费:', adFeeHits)
if (example) {
  console.log('')
  console.log('=== 达人佣金流水完整结构 ===')
  console.log(JSON.stringify(example, null, 1).slice(0, 2200))
}
store.close()
