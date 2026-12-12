import fs from 'node:fs'
import path from 'node:path'
import { openStore } from '../../lib/shop-store.js'
import { createShopService } from '../../lib/shop-multi.js'

const dataDir = process.env.TIKTOK_SHOP_DATA_DIR || path.join(process.env.USERPROFILE || '.', '.dsh', 'plugin-data', 'tiktok-shop')
const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
const store = openStore(dataDir)
const service = createShopService({ config: { appKey: app.app_key, appSecret: app.app_secret, serviceId: app.service_id }, store, log: () => {} })
const shop = store.listShops()[0]

// 拿一个真实 return_id
const list = await service.request(shop, '/return_refund/202309/returns/search', { method: 'POST', query: { page_size: 3 }, body: { page_size: 3 } })
const first = (list?.data?.return_orders || [])[0]
const returnId = first?.return_id || ''
console.log('测试 return_id:', returnId)

const versions = ['202309', '202312', '202403', '202407', '202410', '202501']
const pathTemplates = [
  '/return_refund/{v}/returns/{id}',
  '/return_refund/{v}/return_orders/{id}',
  '/return_refund/{v}/returns/detail',
  '/return_refund/{v}/returns/record',
  '/return_refund/{v}/cancellations/{id}',
  '/return_refund/{v}/cancellations/detail',
]

for (const version of versions) {
  const results = []
  for (const template of pathTemplates) {
    const apiPath = template.replace('{v}', version).replace('{id}', returnId)
    for (const method of ['GET', 'POST']) {
      try {
        const response = await service.request(shop, apiPath, {
          method,
          query: method === 'GET' ? { return_id: returnId } : {},
          body: method === 'POST' ? { return_id: returnId } : undefined,
        })
        const keys = Object.keys(response?.data || {})
        results.push('✅ ' + method + ' ' + apiPath + ' keys=' + keys.join(','))
        break
      } catch (error) {
        const code = String(error.message).match(/code=(\d+)/)?.[1]
        if (code === '36009009') continue
        results.push('❌ ' + method + ' ' + apiPath.slice(0, 60) + ' code=' + code)
        break
      }
    }
  }
  if (results.length) {
    console.log('')
    console.log('版本', version + ':')
    for (const line of results) console.log('  ', line)
  }
}
store.close()
