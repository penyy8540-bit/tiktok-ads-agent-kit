import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

const base64 = Buffer.from('fakevideo').toString('base64')

async function probe(label, apiPath, options) {
  try {
    const data = await service.request(shop, apiPath, options)
    console.log(`✅ ${label} -> ${JSON.stringify(data?.data || {}).slice(0, 200)}`)
  } catch (error) {
    const message = String(error.message || error)
    const verdict = /Invalid path/i.test(message) ? '路径不存在'
      : /deprecated/i.test(message) ? '已废弃'
      : /Invalid method/i.test(message) ? '方法不对'
      : /required|incorrect|Invalid|missing/i.test(message) ? '存在（参数不对）'
      : '其他'
    console.log(`${verdict.padEnd(14)} ${label} -> ${message.slice(0, 120)}`)
  }
}

// V2 候选：product/2023xx 系列
const candidates = [
  ['/product/202309/products/upload_files', { method: 'POST', query: { type: 1 }, body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/product/202309/images/upload_files', { method: 'POST', query: { type: 1 }, body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/product/202405/images/upload_files', { method: 'POST', query: { type: 1 }, body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/product/202409/images/upload_files', { method: 'POST', body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/product/202309/products/files/upload', { method: 'POST', body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/media/202309/upload', { method: 'POST', body: { file_data: base64, file_name: 'a.mp4' }, tokenInQuery: true }],
  ['/file/202309/upload', { method: 'POST', body: {}, tokenInQuery: true }],
]
for (const [apiPath, options] of candidates) await probe(`POST ${apiPath}`, apiPath, options)

// 也可能是 GET 拿上传凭证
for (const apiPath of ['/product/202309/products/upload_files', '/product/202309/images/upload_files']) {
  await probe(`GET ${apiPath}?type=1`, apiPath, { method: 'GET', query: { type: 1 }, tokenInQuery: true })
}
store.close()
