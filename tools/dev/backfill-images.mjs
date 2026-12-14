/**
 * 补齐历史订单的商品图 + 修复金额。
 *
 * 背景：
 *  1) ensureDayLoaded（按日期补拉）早期漏写 orders.image → 历史日期流水无图
 *  2) 上一版回填脚本漏了 payment_info → orderAmount() 取不到金额，把 11175 单
 *     的 amount 写成了 0，连带被 classifyOrder 误判成「寄样」
 *
 * 本脚本按天重拉，同时写全 image / payment / amount / 分类标记，把数据修正回来。
 *
 * 用法：node tools/dev/backfill-images.mjs [days]
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'
import { classifyOrder, orderAmount, orderCurrency, orderStatusLabel, normalizeStatus } from '../../lib/order-analyze.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const days = Math.max(1, Number(process.argv[2] || 30))
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
if (!shop) { console.log('没有授权店铺'); process.exit(1) }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function requestWithRetry(apiPath, options) {
  let lastError = null
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await service.request(shop, apiPath, options)
    } catch (error) {
      lastError = error
      await sleep(2000 * (attempt + 1))
    }
  }
  throw lastError
}

// 找出「缺图」或「金额被写坏（=0 但实际有付款）」的日期
const db = new DatabaseSync(path.join(dataDir, 'shop.db'))
db.exec('PRAGMA busy_timeout = 15000')
const since = Math.floor(Date.now() / 1000) - days * 86400
const rows = db.prepare(`
  SELECT date(create_time, 'unixepoch', '+8 hours') AS day,
         COUNT(*) AS total,
         SUM(CASE WHEN COALESCE(image, '') != '' THEN 1 ELSE 0 END) AS with_img,
         SUM(CASE WHEN COALESCE(amount, 0) = 0 THEN 1 ELSE 0 END) AS zero_amount
  FROM orders WHERE create_time >= ?
  GROUP BY day ORDER BY day ASC
`).all(since)
db.close()

const targets = rows.filter((row) => Number(row.with_img) < Number(row.total) || Number(row.zero_amount) > 0)
console.log('需要修复的天数:', targets.length, '/ 共', rows.length, '天')
for (const row of targets) {
  console.log('  ', row.day, '| 缺图', Number(row.total) - Number(row.with_img), '| 金额0', Number(row.zero_amount))
}

let fixed = 0
for (const target of targets) {
  const day = String(target.day)
  const dayStartTs = Math.floor(new Date(day + 'T00:00:00+08:00').getTime() / 1000)
  const dayEndTs = dayStartTs + 86400
  let pageToken = ''
  let dayFixed = 0
  for (let page = 0; page < 20; page += 1) {
    const response = await requestWithRetry('/order/202309/orders/search', {
      method: 'POST',
      query: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) },
      body: { create_time_ge: dayStartTs, create_time_lt: dayEndTs },
    })
    const batch = response?.data?.orders || []
    for (const raw of batch) {
      const lineItems = (raw.line_items || []).map((li) => ({
        order_line_id: String(li.id || ''),
        product_name: li.product_name || '',
        seller_sku: li.seller_sku || '',
        sale_price: Number(li.sale_price) || 0,
        sku_image: li.sku_image || '',
        image: li.sku_image || '',
      }))
      const payment = raw.payment || {}
      const normalized = {
        order_id: String(raw.id || ''),
        order_status: normalizeStatus(raw.status),
        create_time: raw.create_time,
        update_time: raw.update_time,
        is_sample_order: Boolean(raw.is_sample_order),
        buyer_uid: String(raw.user_id || ''),
        // 关键：payment_amount 必须给 orderAmount() 用，否则金额会变 0
        payment_info: {
          currency: String(payment.currency || 'GBP'),
          total_amount: Number(payment.total_amount) || 0,
        },
        payment_info_raw: payment,
        order_line_list: lineItems,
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
        payment: payment,
        image: lineItems[0]?.sku_image || '',
      })
      store.saveOrderLines(normalized.order_id, lineItems, normalized.create_time)
      dayFixed += 1
    }
    pageToken = response?.data?.next_page_token || ''
    if (!pageToken || batch.length < 100) break
  }
  fixed += dayFixed
  console.log('  ', day, '修复', dayFixed, '单')
}
console.log('合计修复订单:', fixed)
store.close()
