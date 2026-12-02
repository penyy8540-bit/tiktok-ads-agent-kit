#!/usr/bin/env node
/**
 * TikTok Shop 只读探测：验证「这个应用 + 这个店铺」到底能调回哪些数据。
 *
 * 只调用读接口（店铺/商品/订单/结算/客服会话），不做任何写操作。
 *
 * 用法：
 *   node tools/shop-probe.mjs                 # 用已授权的店铺逐一探测
 *   node tools/shop-probe.mjs --days 30       # 订单探测窗口
 *
 * 凭证来源（任一）：
 *   - 环境变量 TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET / TIKTOK_SHOP_SERVICE_ID
 *   - 文件 %USERPROFILE%\.dsh\plugin-data\tiktok-shop\app.json  {app_key, app_secret, service_id}
 */
import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../lib/shop-store.js'
import { createShopService } from '../lib/shop-multi.js'
import { listConversations } from '../lib/shop-cs.js'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : fallback
}

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh', 'plugin-data', 'tiktok-shop')

function loadAppConfig() {
  if (process.env.TIKTOK_SHOP_APP_KEY && process.env.TIKTOK_SHOP_APP_SECRET) {
    return {
      appKey: process.env.TIKTOK_SHOP_APP_KEY,
      appSecret: process.env.TIKTOK_SHOP_APP_SECRET,
      serviceId: process.env.TIKTOK_SHOP_SERVICE_ID || '',
    }
  }
  const file = path.join(dataDir, 'app.json')
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {
      appKey: parsed.app_key || parsed.appKey || '',
      appSecret: parsed.app_secret || parsed.appSecret || '',
      serviceId: parsed.service_id || parsed.serviceId || '',
    }
  } catch {
    return { appKey: '', appSecret: '', serviceId: '' }
  }
}

const config = loadAppConfig()
const store = openStore(dataDir)
const service = createShopService({ config, store, log: () => {} })
const days = Math.max(1, Number(flag('days', '7')))
const now = Math.floor(Date.now() / 1000)
const timeFrom = now - days * 86400

const pad = (value, width) => String(value).padEnd(width).slice(0, width)

const probes = [
  {
    name: '店铺列表',
    scope: '（基础）',
    run: async (shop) => service.fetchAuthorizedShops(shop),
    summarize: (data) => {
      const list = data?.data?.shops || data?.data?.list || []
      return `${list.length} 个店铺`
    },
  },
  {
    name: '商品列表',
    scope: 'product',
    run: async (shop) => service.request(shop, '/product/202309/products/search', {
      method: 'POST',
      query: { page_size: 10 },
      body: {},
    }),
    summarize: (data) => {
      const list = data?.data?.products || []
      const first = list[0]
      return `${list.length} 个商品${first ? `，示例：${String(first.id || first.product_id || '').slice(0, 12)}` : ''}`
    },
  },
  {
    name: '订单列表',
    scope: 'order',
    run: async (shop) => service.request(shop, '/order/202309/orders/search', {
      method: 'POST',
      query: { page_size: 10 },
      body: { create_time_ge: timeFrom, create_time_lt: now },
    }),
    summarize: (data) => {
      const list = data?.data?.orders || []
      const first = list[0]
      return `${list.length} 个订单${first ? `，示例：${String(first.id || '').slice(0, 14)}` : ''}`
    },
  },
  {
    name: '结算单',
    scope: 'finance',
    run: async (shop) => service.request(shop, '/finance/202309/statements', {
      query: { page_size: 10, sort_field: 'statement_time', sort_order: 'DESC' },
    }),
    summarize: (data) => `${(data?.data?.statements || []).length} 条结算单`,
  },
  {
    name: '客服会话（可选）',
    scope: 'seller.customer_service',
    optional: true,
    run: async (shop) => listConversations(service, shop, { pageSize: 5 }),
    summarize: (data) => `${(data?.data?.conversations || data?.data?.list || []).length} 个会话`,
  },
]

async function main() {
  console.log('TikTok Shop 只读探测')
  console.log(`数据目录：${dataDir}`)
  console.log(`应用凭证：${config.appKey ? `已配置（${config.appKey.slice(0, 6)}…）` : '❌ 未配置'}`)

  if (!config.appKey || !config.appSecret) {
    console.log('\n缺少应用凭证。两种填法：')
    console.log('  1) 环境变量 TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET')
    console.log(`  2) 文件 ${path.join(dataDir, 'app.json')}：{"app_key":"…","app_secret":"…","service_id":"…"}`)
    process.exitCode = 1
    return
  }

  const shops = store.listShops()
  if (!shops.length) {
    console.log('\n还没有授权店铺。先启动控制台（node tools/shop-server.mjs）→ 生成授权链接 → 在浏览器里授权。')
    process.exitCode = 1
    return
  }

  for (const shop of shops) {
    console.log(`\n=== 店铺：${shop.sellerName || shop.shopCipher} / ${shop.shopId || '-'} ===`)
    console.log(`${pad('接口', 12)}${pad('需要 scope', 24)}${pad('结果', 10)}说明`)
    console.log('-'.repeat(90))
    let okCount = 0
    let required = 0
    for (const probe of probes) {
      if (!probe.optional) required += 1
      try {
        const data = await probe.run(shop)
        okCount += 1
        console.log(`${pad(probe.name, 12)}${pad(probe.scope, 24)}${pad('✅ 可用', 10)}${probe.summarize(data)}`)
      } catch (error) {
        const message = String(error.message || error)
        const scopeHint = /scope|permission|unauthorized|403|105002/i.test(message) ? '（scope 未开通/未授权）' : ''
        // 可选接口（如客服消息）没申请不算失败，只标注跳过
        const mark = probe.optional ? '— 跳过' : '❌ 失败'
        console.log(`${pad(probe.name, 12)}${pad(probe.scope, 24)}${pad(mark, 10)}${message.slice(0, 90)}${scopeHint}`)
      }
    }
    console.log('-'.repeat(90))
    console.log(`可用接口：${okCount}/${probes.length}（必选 ${required} 个，可选 ${probes.length - required} 个）`)
  }
}

main()
  .catch((error) => {
    console.error('探测异常：', error.message)
    process.exitCode = 1
  })
  .finally(() => {
    try { store.close() } catch { /* ignore */ }
  })
