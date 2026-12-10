import { normalizeConfig } from '../../lib/config.js'
import { createAdsCore } from '../../lib/core.js'

const settings = normalizeConfig({ proxy: 'auto', dataDir: process.env.USERPROFILE + '/.dsh/plugin-data/tiktok-ads' })
const core = createAdsCore({ settings, log: () => {} })
const call = async (name, params) => {
  try { return await core.callTool(name, params) } catch (error) { return { error: String(error.message || error).slice(0, 160) } }
}

const auth = await call('auth_advertiser_get', {})
const advertisers = auth?.data?.list || []

for (const advertiser of advertisers) {
  const advertiserId = String(advertiser.advertiser_id)
  const storeResponse = await call('gmv_max_store_list_get', { advertiser_id: advertiserId })
  const storeIds = (storeResponse?.data?.store_list || []).filter((s) => s.is_gmv_max_available).map((s) => String(s.store_id))
  if (!storeIds.length) { console.log(advertiser.advertiser_name, '-> 无 GMV Max 店铺'); continue }

  // 总额（无时间维度）
  const total = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: storeIds, start_date: '2026-12-08', end_date: '2026-12-09',
    metrics: ['cost', 'orders'], dimensions: ['advertiser_id'], page_size: 5,
  })
  const totalCost = (total?.data?.list || []).reduce((sum, row) => sum + Number(row.metrics?.cost || 0), 0)

  // 按天
  const daily = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: storeIds, start_date: '2026-12-05', end_date: '2026-12-09',
    metrics: ['cost', 'orders'], dimensions: ['advertiser_id', 'stat_time_day'], page_size: 20,
  })
  const dailyRows = (daily?.data?.list || []).map((row) => row.dimensions?.stat_time_day + '=' + row.metrics?.cost)

  // 按小时
  const hourly = await call('gmv_max_report_get', {
    advertiser_id: advertiserId, store_ids: storeIds, start_date: '2026-12-09', end_date: '2026-12-09',
    metrics: ['cost'], dimensions: ['advertiser_id', 'stat_time_hour'], page_size: 30,
  })
  const hourlyNonZero = (hourly?.data?.list || []).filter((row) => Number(row.metrics?.cost) > 0).length

  console.log(advertiser.advertiser_name.slice(0, 22), '| 总额(12-08~09):', totalCost.toFixed(2), '| 按天:', dailyRows.slice(0, 5).join(','), '| ' + (daily.error || '') , '| 按小时有值行:', hourlyNonZero)
}
