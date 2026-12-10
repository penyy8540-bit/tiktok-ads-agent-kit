import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try { return await core.callTool(name, params) } catch (error) { return { error: String(error.message || error).slice(0, 200) } }
}
const advertiserId = '7626314210896789511'
const storeId = '7494178074073728795'

for (const [label, dimensions, start, end] of [
  ['advertiser + hour', ['advertiser_id', 'stat_time_hour'], '2026-12-09', '2026-12-09'],
  ['advertiser + day', ['advertiser_id', 'stat_time_day'], '2026-12-05', '2026-12-09'],
  ['adgroup + hour', ['adgroup_id', 'stat_time_hour'], '2026-12-09', '2026-12-09'],
]) {
  const response = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: [storeId], start_date: start, end_date: end,
    metrics: ['cost', 'orders'], dimensions, page_size: 30,
  })
  const rows = response?.data?.list || []
  const nonZero = rows.filter((row) => Number(row.metrics?.cost) > 0)
  console.log('=== ' + label + ' -> rows', rows.length, '| 有消耗的行', nonZero.length, response?.error ? ('ERR ' + response.error.slice(0, 100)) : '')
  for (const row of (nonZero.length ? nonZero : rows).slice(0, 5)) {
    console.log('   ', JSON.stringify(row.dimensions), '| cost', row.metrics?.cost, '| orders', row.metrics?.orders)
  }
}
