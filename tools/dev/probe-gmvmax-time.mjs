import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try { return await core.callTool(name, params) } catch (error) { return { error: String(error.message || error).slice(0, 220) } }
}
const advertiserId = '7626314210896789511'
const storeId = '7494178074073728795'

for (const [label, dimensions, start, end] of [
  ['日维度 campaign+day', ['campaign_id', 'stat_time_day'], '2026-12-04', '2026-12-09'],
  ['小时维度 campaign+hour', ['campaign_id', 'stat_time_hour'], '2026-12-09', '2026-12-09'],
  ['店铺 + day', ['store_id', 'stat_time_day'], '2026-12-06', '2026-12-09'],
]) {
  const response = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: [storeId], start_date: start, end_date: end,
    metrics: ['cost', 'orders', 'gross_revenue'], dimensions, page_size: 20,
  })
  const rows = response?.data?.list || []
  console.log('=== ' + label + ' ->', response?.error ? ('ERR ' + response.error.slice(0, 140)) : ('rows ' + rows.length))
  for (const row of rows.slice(0, 4)) console.log('   ', JSON.stringify(row).slice(0, 220))
}
