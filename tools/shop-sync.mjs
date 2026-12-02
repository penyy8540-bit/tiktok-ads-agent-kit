/**
 * 用已保存的令牌补全店铺信息（shop_cipher / shop_id）。
 * 新版 Partner Center 的 token 响应不再直接返回 shop_cipher，必须调 /authorization/202309/shops。
 *
 * 用法：node tools/shop-sync.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../lib/shop-store.js'
import { createShopService } from '../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh', 'plugin-data', 'tiktok-shop')

let app = { app_key: '', app_secret: '', service_id: '' }
try {
  app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
} catch {
  console.log(`缺少 ${path.join(dataDir, 'app.json')}`)
  process.exit(1)
}

const store = openStore(dataDir)
const service = createShopService({
  config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id, proxySetting: 'auto' },
  store,
  log: (message) => console.log(`[shop] ${message}`),
})

// 清掉早期插入的模拟店铺
for (const shop of store.listShops()) {
  if (String(shop.shopCipher).startsWith('MOCK_') || shop.accessToken === 'mock-token') {
    store.deleteShop(shop.shopCipher)
    console.log(`已删除模拟店铺：${shop.sellerName}`)
  }
}

const shops = store.listShops()
console.log(`待同步店铺：${shops.length}`)
let synced = 0
for (const shop of shops) {
  try {
    const saved = await service.syncAuthorizedShops(shop)
    synced = saved.length
    for (const item of saved) {
      console.log(`✅ ${item.sellerName || '(空)'} | shop_id: ${item.shopId} | cipher: ${(item.shopCipher || '').slice(0, 14)}…`)
    }
  } catch (error) {
    console.log(`❌ 同步失败：${error.message}`)
  }
}

const finalList = store.listShops()
console.log(`\n最终店铺（${finalList.length}）：`)
for (const shop of finalList) {
  console.log(` - ${shop.sellerName || '(空)'} / ${shop.shopId || '-'} / cipher ${(shop.shopCipher || '').slice(0, 12)}… / 到期 ${shop.accessExpireAt ? new Date(shop.accessExpireAt).toLocaleString('zh-CN') : '-'}`)
}
if (!synced && finalList.length === 0) console.log('（没有店铺，需要先完成一次商家授权）')
store.close()
