import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 1) 看完整报错（找出必填字段）
try {
  await service.request(shop, '/affiliate_creator/202607/videos', { method: 'POST', body: {} })
} catch (error) {
  console.log('【发布接口完整报错】')
  console.log(String(error.message))
}

// 2) 探测上传文件接口（拿到 file_id 才能发布）
const uploadCandidates = [
  ['POST', '/product/202309/products/upload_files'],
  ['POST', '/affiliate_creator/202607/files'],
  ['POST', '/affiliate_creator/202607/videos/files'],
  ['POST', '/files/202309/files'],
  ['POST', '/api/v1/files/upload'],
]
console.log('\n【上传接口探测】')
for (const [method, apiPath] of uploadCandidates) {
  try {
    const data = await service.request(shop, apiPath, { method, query: {}, body: {} })
    console.log(`✅ ${apiPath} -> keys=${Object.keys(data?.data || {}).join(',')}`)
  } catch (error) {
    const message = String(error.message || error)
    const verdict = /Invalid path/i.test(message) ? '路径不存在'
      : /Invalid method/i.test(message) ? '✅ 存在（方法不对）'
      : /required|missing|Unexpected identifier/i.test(message) ? '✅ 存在（缺参数）'
      : '其他'
    console.log(`${verdict.padEnd(16)} ${apiPath} -> ${message.slice(0, 80)}`)
  }
}
store.close()
