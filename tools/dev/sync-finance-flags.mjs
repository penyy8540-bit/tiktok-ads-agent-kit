import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 网络抖动重试
const request = async (apiPath, options) => {
  let lastError
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try { return await service.request(shop, apiPath, options) } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)))
    }
  }
  throw lastError
}

// 1) 拉结算单
const statements = []
let token = ''
for (let page = 0; page < 2; page += 1) {
  const response = await request('/finance/202309/statements', {
    query: { page_size: 50, sort_field: 'statement_time', sort_order: 'DESC', ...(token ? { page_token: token } : {}) },
  })
  const list = response?.data?.statements || []
  statements.push(...list)
  token = response?.data?.next_page_token || ''
  if (!token || list.length < 50) break
}
console.log('结算单:', statements.length)

// 2) 逐单流水，提取达人/广告归属
const flags = []
let scanned = 0
let affiliateCount = 0
let adCount = 0
let bothCount = 0
const commissionSamples = []
for (const statement of statements.slice(0, 10)) {
  let pageToken = ''
  for (let page = 0; page < 20; page += 1) {
    const response = await request('/finance/202501/statements/' + statement.id + '/statement_transactions', {
      query: { page_size: 100, sort_field: 'order_create_time', ...(pageToken ? { page_token: pageToken } : {}) },
    })
    const list = response?.data?.transactions || []
    for (const transaction of list) {
      scanned += 1
      const fee = transaction?.fee_tax_breakdown?.fee || {}
      const affiliateCommission = Number(fee.affiliate_commission_amount || 0)
      const affiliateAdsCommission = Number(fee.affiliate_ads_commission_amount || 0)
      const gmvMaxFee = Number(fee.gmv_max_ad_fee_amount || 0)
      const affiliate = affiliateCommission !== 0 || affiliateAdsCommission !== 0
      const ad = gmvMaxFee !== 0 || affiliateAdsCommission !== 0
      if (affiliate) affiliateCount += 1
      if (ad) adCount += 1
      if (affiliate && ad) bothCount += 1
      if (affiliate && commissionSamples.length < 5) {
        commissionSamples.push({
          orderId: String(transaction.order_id),
          time: new Date(Number(transaction.order_create_time) * 1000).toISOString().slice(0, 19),
          affiliateCommission, affiliateAdsCommission, gmvMaxFee,
          revenue: transaction.revenue_amount,
          supplementary: transaction.supplementary_component || '',
        })
      }
      if ((affiliate || ad) && transaction.order_id) flags.push({ orderId: String(transaction.order_id), affiliate, ad })
    }
    pageToken = response?.data?.next_page_token || ''
    if (!pageToken || list.length < 100) break
  }
}

console.log('扫描流水:', scanned, '| 达人单:', affiliateCount, '| 广告单:', adCount, '| 达人+广告:', bothCount)
console.log('')
console.log('=== 达人单样本（看有没有达人/素材线索）===')
for (const sample of commissionSamples) console.log(JSON.stringify(sample))

// 3) 写回本地标记
const changed = store.markOrderFlags(flags)
console.log('')
console.log('写入标记:', flags.length, '| 实际更新订单:', changed)
const stats = store.listOrders({ limit: 100 })
void stats
store.close()
