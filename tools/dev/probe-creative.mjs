import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try {
    const result = await core.callTool(name, params)
    return result
  } catch (error) {
    return { error: String(error.message || error).slice(0, 300) }
  }
}

const advertiserId = '7626314210896789511'
const day = process.argv[2] || '2026-12-09'

console.log('=== 1) gmv_max_report_get 是否支持 item_id 维度 ===')
console.log(JSON.stringify(await call('gmv_max_report_get', {
  advertiser_id: advertiserId, start_date: day, end_date: day,
  metrics: ['cost'], dimensions: ['item_id'], page_size: 10,
})).slice(0, 600))

console.log('')
console.log('=== 2) report_integrated_get AUCTION_AD + item_id ===')
console.log(JSON.stringify(await call('report_integrated_get', {
  advertiser_id: advertiserId, report_type: 'BASIC', data_level: 'AUCTION_AD',
  dimensions: ['ad_id'], metrics: ['spend', 'impressions', 'clicks'], start_date: day, end_date: day,
})).slice(0, 600))

console.log('')
console.log('=== 3) identity_get ===')
console.log(JSON.stringify(await call('identity_get', { advertiser_id: advertiserId })).slice(0, 800))

console.log('')
console.log('=== 4) 按小时（stat_time_hour）播放量 ===')
console.log(JSON.stringify(await call('report_integrated_get', {
  advertiser_id: advertiserId, report_type: 'BASIC', data_level: 'AUCTION_ADVERTISER',
  dimensions: ['advertiser_id', 'stat_time_hour'], metrics: ['spend', 'video_play_actions'], start_date: day, end_date: day,
})).slice(0, 600))
