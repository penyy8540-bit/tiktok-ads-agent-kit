import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try { return await core.callTool(name, params) } catch (error) { return { error: String(error.message || error).slice(0, 260) } }
}
const advertiserId = '7626314210896789511'
const day = process.argv[2] || '2026-12-09'

// 1) 拿 stores
const stores = await call('gmv_max_store_list_get', { advertiser_id: advertiserId })
const storeList = stores?.data?.store_list || []
console.log('店铺数:', storeList.length)
const storeIds = storeList.map((s) => String(s.store_id))
console.log('store_ids:', storeIds.join(','))

// 2) 基础报表（验证可用字段）
const base = await call('gmv_max_report_get', {
  advertiser_id: advertiserId, store_ids: storeIds, start_date: day, end_date: day,
  metrics: ['cost', 'orders', 'gross_revenue'], dimensions: ['advertiser_id'], page_size: 10,
})
console.log('')
console.log('=== 基础报表 ===')
console.log(JSON.stringify(base).slice(0, 700))

// 3) 试各种维度
console.log('')
console.log('=== 维度探测 ===')
for (const dimensions of [['item_id'], ['video_id'], ['ad_id'], ['campaign_id'], ['stat_time_hour'], ['creative_id']]) {
  const response = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: storeIds, start_date: day, end_date: day,
    metrics: ['cost'], dimensions, page_size: 5,
  })
  const rows = response?.data?.list || []
  const errorText = response?.error || ''
  console.log(dimensions.join(','), '->', errorText ? ('ERR ' + errorText.slice(0, 120)) : ('rows ' + rows.length + (rows[0] ? ' | ' + JSON.stringify(rows[0]).slice(0, 200) : '')))
}

// 4) 试视频类指标
console.log('')
console.log('=== 指标探测 ===')
for (const metric of ['video_play_actions', 'product_impressions', 'impressions', 'clicks', 'ctr', 'live_views', 'video_views_p25']) {
  const response = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: storeIds, start_date: day, end_date: day,
    metrics: ['cost', metric], dimensions: ['advertiser_id'], page_size: 3,
  })
  const rows = response?.data?.list || []
  console.log(metric, '->', response?.error ? ('ERR ' + String(response.error).slice(0, 110)) : (rows[0] ? JSON.stringify(rows[0].metrics || rows[0]).slice(0, 220) : 'rows 0'))
}
