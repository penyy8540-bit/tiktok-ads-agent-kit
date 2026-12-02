/**
 * 探测 TikTok Shop「视频发布」相关接口是否存在（只读/无副作用）。
 * 目的：确认 creator.video.write 这个 scope 对应哪些可用端点。
 */
import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]
console.log('店铺:', shop.sellerName)

const candidates = [
  ['GET', '/affiliate_creator/202607/videos'],
  ['POST', '/affiliate_creator/202607/videos'],
  ['GET', '/affiliate_creator/202607/videos/upload'],
  ['POST', '/affiliate_creator/202607/videos/upload'],
  ['GET', '/content/202607/videos'],
  ['POST', '/content/202607/videos'],
  ['GET', '/content/202309/videos'],
  ['POST', '/creator/202607/videos'],
  ['GET', '/product/202309/products/video/upload'],
]

for (const [method, apiPath] of candidates) {
  try {
    const data = await service.request(shop, apiPath, { method, query: { page_size: 5 }, body: method === 'POST' ? {} : null })
    console.log(`✅ ${method} ${apiPath} -> code=0 keys=${Object.keys(data?.data || {}).join(',')}`)
  } catch (error) {
    const message = String(error.message || error)
    // 36009009 = Invalid path（不存在）；36009010 = Invalid method（存在但方法不对）
    const verdict = /Invalid path/i.test(message) ? '路径不存在'
      : /Invalid method/i.test(message) ? '✅ 路径存在（方法不对）'
      : /105002|not been granted|scope/i.test(message) ? '✅ 路径存在（缺权限）'
      : /required|missing/i.test(message) ? '✅ 路径存在（缺参数）'
      : '其他错误'
    console.log(`${verdict.padEnd(18)} ${method} ${apiPath} -> ${message.slice(0, 90)}`)
  }
}
store.close()
