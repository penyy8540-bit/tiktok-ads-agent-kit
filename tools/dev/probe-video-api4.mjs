import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    console.log(`✅ ${label}`)
    console.log('   ->', JSON.stringify(data?.data || {}).slice(0, 300))
    return data
  } catch (error) {
    console.log(`❌ ${label} -> ${String(error.message).slice(0, 180)}`)
    return null
  }
}

// 逐字段推进发布接口，找出完整必填字段（不会真的发布成功，因为 file_id 是假的）
console.log('【发布接口必填字段探测】')
const bodies = [
  { video_info: { file_id: 'test', title: 'probe' } },
  { video_info: { file_id: 'test', title: 'probe', privacy_level: 'PUBLIC_TO_EVERYONE' } },
]
for (const body of bodies) {
  await probe(`POST videos ${JSON.stringify(body).slice(0, 70)}`, '/affiliate_creator/202607/videos', { method: 'POST', body, shopScoped: false })
}

// 上传地址接口：type 取不同值
console.log('\n【upload_files?type=…】')
for (const type of [1, 2, 3]) {
  await probe(`GET upload_files type=${type}`, '/product/202309/products/upload_files', { method: 'GET', query: { type } })
}
store.close()
