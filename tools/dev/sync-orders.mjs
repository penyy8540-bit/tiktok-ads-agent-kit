/**
 * 一次性把订单全量同步到本地 SQLite（与 panel 后台同步共用同一套逻辑）。
 * 用法：node tools/dev/sync-orders.mjs [days]
 */
import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'
import { classifyOrder, orderAmount, orderCurrency, orderStatusLabel, normalizeStatus } from '../../lib/order-analyze.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const days = Math.max(1, Number(process.argv[2] || 30))
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: (m) => console.log('[shop]', m) })
const shop = store.listShops()[0]
if (!shop) { console.log('没有授权店铺'); process.exit(1) }

const now = Math.floor(Date.now() / 1000)
const fromSec = now - days * 86400
let pageToken = ''
let synced = 0
let total = 0
for (let page = 0; page < 120; page += 1) {
  const response = await service.request(shop, '/order/202309/orders/search', {
    method: 'POST',
    query: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) },
    body: { create_time_ge: fromSec, create_time_lt: now },
  })
  const batch = response?.data?.orders || []
  total = Number(response?.data?.total_count) || total
  for (const raw of batch) {
    const lineItems = (raw.line_items || []).map((li) => ({ order_line_id: String(li.id || ''), product_name: li.product_name || '', seller_sku: li.seller_sku || '', sale_price: Number(li.sale_price) || 0, sku_image: li.sku_image || '', image: li.sku_image || '' }))
    const normalized = {
      order_id: String(raw.id || ''),
      order_status: normalizeStatus(raw.status),
      create_time: raw.create_time,
      update_time: raw.update_time,
      is_sample_order: Boolean(raw.is_sample_order),
      buyer_uid: String(raw.user_id || raw.buyer_email || ''),
      payment_info: { currency: String(raw.payment?.currency || 'GBP'), total_amount: Number(raw.payment?.total_amount) || 0 },
      payment_info_raw: raw.payment || null,
      order_line_list: lineItems,
      cancel_time: raw.cancel_time,
      cancellation_initiator: raw.cancellation_initiator,
      _display_status: raw.status || '',
    }
    const flags = classifyOrder(normalized)
    store.upsertOrder({
      order_id: normalized.order_id,
      shop_cipher: shop.shopCipher,
      status: normalized._display_status || orderStatusLabel(normalized.order_status),
      status_code: normalized.order_status,
      create_time: normalized.create_time,
      update_time: normalized.update_time,
      amount: orderAmount(normalized),
      currency: orderCurrency(normalized),
      sample: flags.sample,
      cancelled: flags.cancelled,
      affiliate: flags.affiliate,
      ad: flags.ad,
      product_name: lineItems[0]?.product_name || '',
      seller_sku: lineItems[0]?.seller_sku || '',
      buyer: normalized.buyer_uid,
      payment: normalized.payment_info_raw || null,
      image: lineItems[0]?.sku_image || lineItems[0]?.image || '',
    })
    store.saveOrderLines(normalized.order_id, lineItems, normalized.create_time)
    synced += 1
  }
  pageToken = response?.data?.next_page_token || ''
  if (!pageToken || batch.length < 100) break
  console.log(`[sync] 第 ${page + 1} 页，累计 ${synced}/${total}`)
}
console.log(`完成：${days} 天 ${synced} 单（官方 ${total}）`)
store.close()
