import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const returnId = '4035310238723513156'
const orderId = '576997552939375428'

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    const payload = data?.data || {}
    const text = JSON.stringify(payload)
    const hasNote = /customer_?note|remark|buyer_?message|comment_text|description/i.test(text)
    console.log('✅', label, '| keys:', Object.keys(payload).join(','), '| 含备注字段:', hasNote ? 'YES' : 'no')
    if (hasNote) {
      const matched = text.match(/"(customer_?note|remark|buyer_?message|comment_text|description)"\s*:\s*"([^"]{5,400})"/gi) || []
      for (const item of matched.slice(0, 5)) console.log('   ', item.slice(0, 300))
    }
    return payload
  } catch (error) {
    console.log('❌', label, '->', String(error.message).match(/code=\d+[^.]{0,60}/)?.[0] || '')
    return null
  }
}

console.log('=== 1) search 带 return_ids / order_ids ===')
await probe('search return_ids', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10, return_ids: [returnId] } })
await probe('search order_ids', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10, order_ids: [orderId] } })
await probe('search return_id+order_id', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10, return_id: returnId, order_id: orderId } })

console.log('')
console.log('=== 2) 各种详情路径猜测 ===')
const paths = [
  '/return_refund/202309/returns/get',
  '/return_refund/202309/returns/info',
  '/return_refund/202309/returns/query',
  '/return_refund/202309/returns/search/detail',
  '/return_refund/202309/return/detail',
  '/return_refund/202309/return_orders/detail',
  '/return_refund/202309/returns/records',
  '/return_refund/202309/returns/detail_info',
  '/return_refund/202309/returns/evidence',
]
for (const apiPath of paths) {
  await probe('POST ' + apiPath, apiPath, { method: 'POST', query: { return_id: returnId }, body: { return_id: returnId, return_ids: [returnId] } })
}

console.log('')
console.log('=== 3) 退换货列表：换 sort/字段扩展 ===')
await probe('search sort', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10, sort_field: 'create_time', sort_order: 'DESC' } })
store.close()
