import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
const orderId = process.argv[2] || '576997552939375428'

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    const payload = data?.data || {}
    const keys = Object.keys(payload)
    console.log('✅', label, '-> keys:', keys.join(','))
    const sample = JSON.stringify(payload).slice(0, 900)
    console.log('   样本:', sample)
    return payload
  } catch (error) {
    const code = String(error.message).match(/code=(\d+)/)?.[1] || ''
    const msg = String(error.message).slice(0, 110)
    console.log('❌', label, '-> code=' + code, '|', msg)
    return null
  }
}

console.log('订单:', orderId)
console.log('')

// 1) 退换货列表（几种方法/路径）
await probe('GET returns', '/return_refund/202309/returns', { query: { page_size: 10 } })
await probe('GET returns?order_id', '/return_refund/202309/returns', { query: { page_size: 10, order_id: orderId } })
await probe('POST returns/search', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10 } })
await probe('POST returns/search order', '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 10 }, body: { page_size: 10, order_id: orderId } })

// 2) 取消/退款
await probe('GET cancellations', '/return_refund/202309/cancellations', { query: { page_size: 10 } })
await probe('GET refunds', '/return_refund/202309/refunds', { query: { page_size: 10 } })

// 3) 订单详情里有没有 aftersale 字段
const detail = await probe('GET order detail', '/return_refund/202309/orders/' + orderId, {})
if (!detail) {
  await probe('POST order detail alt', '/order/202309/orders/' + orderId, { method: 'POST', body: { order_id: orderId } })
}
store.close()
