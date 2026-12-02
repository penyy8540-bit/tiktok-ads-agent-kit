/**
 * 订单分析纯逻辑（无副作用，可单测）。
 *
 * 依据 TikTok Shop「Get Order List / Get Order Detail」接口的字段：
 *  - order_status 枚举：100 未付款 / 105 ON_HOLD / 111 待发货 / 112 待揽收 /
 *    114 部分发货 / 121 运输中 / 122 已送达 / 130 已完成 / 140 已取消
 *  - is_sample_order(bool)：寄样订单
 *  - 广告 / 达人 归属：标准订单接口没有固定字段，这里做「多字段探测」，
 *    命中任一即判定，后续拿到真实订单样本再校准
 */

export const ORDER_STATUS = {
  100: '未付款',
  105: 'ON_HOLD',
  111: '待发货',
  112: '待揽收',
  114: '部分发货',
  121: '运输中',
  122: '已送达',
  130: '已完成',
  140: '已取消',
}

/** 状态归组（用于订单页顶部 tab 计数） */
export function orderStatusGroup(code) {
  const status = Number(code)
  if (status === 140) return 'cancelled'
  if (status === 100) return 'unpaid'
  if (status === 105) return 'on_hold'
  if (status === 130) return 'completed'
  if (status >= 111 && status <= 122) return 'active' // 待发货~已送达
  return 'other'
}

export function orderStatusLabel(code) {
  return ORDER_STATUS[Number(code)] || `状态${code}`
}

/** 订单分类标签（用于实时数据的排除勾选） */
export function classifyOrder(order) {
  const status = Number(order.order_status)
  const has = (value) => value === true || value === 1 || value === '1' || value === 'true'
  const affiliate = has(order.is_affiliate_order)
    || has(order.is_creator_order)
    || Boolean(order.affiliate_id)
    || Boolean(order.creator_id)
    || Number(order.commission_rate) > 0
  const ad = has(order.is_ads_order)
    || has(order.is_ad_order)
    || order.traffic_source === 'ads'
    || order.channel === 'ads'
    || order.channel === 'ad'
    || order.ad_tag === 'ads'
  return {
    cancelled: status === 140,
    sample: has(order.is_sample_order),
    affiliate,
    ad,
    normal: status !== 140 && !has(order.is_sample_order) && !affiliate && !ad,
  }
}

/**
 * 是否命中实时数据的排除条件。
 * filters: { normal, sample, cancelled, ad, affiliate } 各自 boolean，true = 展示
 */
export function shouldInclude(order, filters = {}) {
  const flags = classifyOrder(order)
  if (flags.cancelled && filters.cancelled === false) return false
  if (flags.sample && filters.sample === false) return false
  if (flags.ad && filters.ad === false) return false
  if (flags.affiliate && filters.affiliate === false) return false
  if (flags.normal && filters.normal === false) return false
  return true
}

export function orderAmount(order) {
  const value = Number(order.payment_info?.total_amount ?? order.total_amount ?? 0)
  return Number.isFinite(value) ? value : 0
}

export function orderCurrency(order) {
  return String(order.payment_info?.currency || order.currency || 'GBP').toUpperCase()
}

/** 内嵌汇率（相对 GBP 的近似值，用于「先做一版」，后续接实时汇率或手动覆盖） */
export const DEFAULT_RATES = {
  GBP: 1,
  USD: 1.27,
  EUR: 1.17,
  CNY: 9.15,
}

export function convertAmount(amount, from, to, rates = DEFAULT_RATES) {
  const value = Number(amount) || 0
  const base = rates[from] || rates.GBP || 1
  const target = rates[to] || rates.GBP || 1
  if (!base || !target) return value
  return value / base * target
}

const pad = (value) => String(value).padStart(2, '0')
const dayKey = (ms) => {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const weekKey = (ms) => {
  const date = new Date(ms)
  const day = date.getUTCDay() === 0 ? 7 : date.getUTCDay()
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day + 1))
  return dayKey(monday.getTime())
}
const monthKey = (ms) => {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}
const yearKey = (ms) => `${new Date(ms).getFullYear()}`

/**
 * 按粒度把订单分桶（日/周/月/年）。
 * 返回按 key 升序的 [{ key, label, orders, amount, count }]
 */
export function bucketOrders(orders, granularity = 'day') {
  const picker = { day: dayKey, week: weekKey, month: monthKey, year: yearKey }[granularity] || dayKey
  const buckets = new Map()
  for (const order of orders) {
    const ms = Number(order.create_time || order.paid_time || order.update_time) * (Number(order.create_time) > 1e12 ? 1 : 1000)
    if (!Number.isFinite(ms) || ms <= 0) continue
    const key = picker(ms)
    const amount = orderAmount(order)
    const existing = buckets.get(key) || { key, amount: 0, count: 0 }
    existing.amount += amount
    existing.count += 1
    buckets.set(key, existing)
  }
  return [...buckets.values()].sort((left, right) => (left.key < right.key ? -1 : 1))
}

/** 汇总（总订单 / GMV / 客单价 / 各状态计数） */
export function summarizeOrders(orders, rates = DEFAULT_RATES, currency = 'GBP') {
  const summary = {
    count: orders.length,
    amount: 0,
    avg: 0,
    currency,
    byStatus: {},
  }
  for (const order of orders) {
    summary.amount += convertAmount(orderAmount(order), orderCurrency(order), currency, rates)
    const group = orderStatusGroup(order.order_status)
    summary.byStatus[group] = (summary.byStatus[group] || 0) + 1
  }
  summary.avg = summary.count ? summary.amount / summary.count : 0
  return summary
}
