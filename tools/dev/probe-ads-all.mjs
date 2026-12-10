import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try { return await core.callTool(name, params) } catch (error) { return { error: String(error.message || error).slice(0, 220) } }
}

const day = '2026-12-09'
const auth = await call('auth_advertiser_get', {})
const advertisers = auth?.data?.list || []
console.log('广告户数:', advertisers.length)

for (const advertiser of advertisers) {
  const id = String(advertiser.advertiser_id)
  const name = advertiser.advertiser_name
  // 普通广告（非 GMV Max）素材级数据
  const response = await call('report_integrated_get', {
    advertiser_id: id, report_type: 'BASIC', data_level: 'AUCTION_AD',
    dimensions: ['ad_id'], metrics: ['spend', 'video_play_actions', 'impressions', 'clicks', 'complete_payment'],
    start_date: day, end_date: day, page_size: 5,
  })
  const rows = response?.data?.list || []
  console.log(name, '(' + id + ') ->', response?.error ? ('ERR ' + response.error.slice(0, 90)) : ('素材行数 ' + rows.length + (rows[0] ? ' | 示例 ' + JSON.stringify(rows[0]).slice(0, 240) : '')))
}
