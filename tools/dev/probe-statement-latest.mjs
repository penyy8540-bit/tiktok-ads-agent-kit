import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 最近结算单列表（看状态和日期）
const listResponse = await service.request(shop, '/finance/202309/statements', {
  query: { page_size: 20, sort_field: 'statement_time', sort_order: 'DESC' },
})
const statements = listResponse?.data?.statements || []
console.log('=== 最近 10 个结算单 ===')
for (const statement of statements.slice(0, 10)) {
  console.log(
    'id=' + statement.id,
    '| statement_time=' + new Date(Number(statement.statement_time) * 1000).toISOString().slice(0, 10),
    '| status=' + (statement.status || '-'),
    '| payment_status=' + (statement.payment_status || '-'),
    '| amount=' + statement.settlement_amount,
  )
}

// 2) 最新结算单的逐单流水，看订单日期范围
if (statements[0]) {
  const newest = statements[0]
  const response = await service.request(shop, '/finance/202501/statements/' + newest.id + '/statement_transactions', {
    query: { page_size: 100, sort_field: 'order_create_time' },
  })
  const transactions = response?.data?.transactions || []
  const times = transactions.map((t) => Number(t.order_create_time || t.create_time || 0)).filter(Boolean).sort((a, b) => a - b)
  console.log('')
  console.log('=== 最新结算单 ' + newest.id + ' 的交易 ===')
  console.log('本页交易数:', transactions.length, '| total_count:', response?.data?.total_count)
  if (times.length) {
    console.log('订单时间范围:', new Date(times[0] * 1000).toISOString().slice(0, 16), '~', new Date(times[times.length - 1] * 1000).toISOString().slice(0, 16))
    const days = [...new Set(times.map((t) => new Date(t * 1000).toISOString().slice(0, 10)))].sort()
    console.log('覆盖日期:', days.join(', '))
  }
  // 检查今天/昨天是否有带佣金的单
  const today = Date.now() / 1000 - 86400
  let recentAffiliate = 0
  for (const transaction of transactions) {
    const fee = transaction?.fee_tax_breakdown?.fee || {}
    const ts = Number(transaction.order_create_time || 0)
    if (ts > today && (Number(fee.affiliate_commission_amount) || Number(fee.affiliate_ads_commission_amount))) recentAffiliate += 1
  }
  console.log('近 24h 内带佣金的单（本页）:', recentAffiliate)
}
store.close()
