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
    console.log(`✅ ${label} -> keys=${Object.keys(data?.data || {}).join(',')}`)
    return data
  } catch (error) {
    console.log(`❌ ${label} -> ${String(error.message).slice(0, 200)}`)
    return null
  }
}

// 1) 发布接口：不带 shop_cipher（应用级）
console.log('【1】POST /affiliate_creator/202607/videos（不带 shop_cipher）')
await probe('发布(空 body)', '/affiliate_creator/202607/videos', { method: 'POST', body: {}, shopScoped: false })

// 2) 带部分参数，看下一步缺什么
console.log('\n【2】带 video_info.file_id 试')
await probe('发布(file_id)', '/affiliate_creator/202607/videos', {
  method: 'POST',
  shopScoped: false,
  body: { video_info: { file_id: 'test-file-id' } },
})

// 3) 上传接口：product/202309/products/upload_files 用 GET？
console.log('\n【3】GET /product/202309/products/upload_files')
await probe('upload_files GET', '/product/202309/products/upload_files', { method: 'GET' })

// 4) 其它可能的文件上传路径
console.log('\n【4】其它上传候选')
for (const apiPath of ['/affiliate_creator/202607/upload', '/affiliate_creator/202607/videos/upload_file', '/files/upload', '/common/202309/files']) {
  await probe(`POST ${apiPath}`, apiPath, { method: 'POST', body: {}, shopScoped: false })
}
store.close()
