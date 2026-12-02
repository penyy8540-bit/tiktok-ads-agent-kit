/**
 * 订单分析纯逻辑（无副作用，可单测）。
 *
 * 兼容两套字段：
 *  - V2 真实接口 /order/202309/orders/search：{ id, status(string), payment{currency,total_amount},
 *    line_items[], is_sample_order, order_type, user_id, create_time, ... }
 *  - 演示数据（lib/order-demo.js）：{ order_id, order_status(int), payment_info, order_line_list, ... }
 *
 * 状态统一成 int（沿用 TikTok Shop 枚举），字符串也归一：
 *   UNPAID=100 ON_HOLD=105 AWAITING_SHIPMENT=111 AWAITING_COLLECTION=112 PARTIALLY_SHIPPING=114
 *   IN_TRANSIT=121 DELIVERED=122 COMPLETED=130 CANCELLED=140
 */

const STRING_STATUS = {
  UNPAID: 100,
  ON_HOLD: 105,
  AWAITING_SHIPMENT: 111,
  AWAITING_COLLECTION: 112,
  PARTIALLY_SHIPPING: 114,
  IN_TRANSIT: 121,
  DELIVERED: 122,
  COMPLETED: 130,
  CANCELLED: 140,
}

export const ORDER_STATUS = {
  100: '未付款',
  105: '处理中',
  111: '待发货',
  112: '待揽收',
  114: '部分发货',
  121: '运输中',
  122: '已送达',
  130: '已完成',
  140: '已取消',
}

/** 状态归一：int 直接返回，字符串查表，未知给 0 */
export function normalizeStatus(value) {
  if (value == null) return 0
  const num = Number(value)
  if (Number.isFinite(num) && String(value).trim() !== '' && !/[a-zA-Z]/.test(String(value))) return num
  const key = String(value).toUpperCase()
  return STRING_STATUS[key] ?? 0
}

export function orderStatusLabel(value) {
  const code = normalizeStatus(value)
  return ORDER_STATUS[code] || `状态${value}`
}

/**
 * 状态归组，与 TikTok 后台订单页一致：
 *   处理中 = 未付款/ON_HOLD
 *   待发货 = 待发货/待揽收
 *   已发货 = 部分发货/运输中/已送达
 *   已完成 = COMPLETED
 *   已取消 = CANCELLED
 */
export function orderStatusGroup(value) {
  const code = normalizeStatus(value)
  if (code === 140) return 'cancelled'
  if (code === 130) return 'completed'
  if (code === 100 || code === 105) return 'processing'
  if (code === 111 || code === 112) return 'awaiting_shipment'
  if (code === 114 || code === 121 || code === 122) return 'shipped'
  return 'other'
}

/** 订单 id：id ?? order_id */
export function orderId(order) {
  return String(order?.id ?? order?.order_id ?? '')
}

/** 下单时间（秒）：create_time ?? paid_time ?? update_time ?? createTime */
export function orderTime(order) {
  return Number(order?.create_time ?? order?.paid_time ?? order?.update_time ?? order?.createTime ?? 0)
}

export function orderAmount(order) {
  const payment = order?.payment ?? order?.payment_info ?? order
  const value = Number(payment?.total_amount ?? order?.total_amount ?? 0)
  return Number.isFinite(value) ? value : 0
}

export function orderCurrency(order) {
  const payment = order?.payment ?? order?.payment_info ?? {}
  return String(payment?.currency || order?.currency || 'GBP').toUpperCase()
}

export function orderBuyer(order) {
  return String(order?.user_id || order?.buyer_uid || order?.buyer_email || '')
}

/** 订单类型标签（实时数据的排除分类） */
export function classifyOrder(order) {
  const status = normalizeStatus(order?.status ?? order?.order_status)
  const has = (value) => value === true || value === 1 || value === '1' || value === 'true'
  const orderType = String(order?.order_type || '').toUpperCase()
  // 寄样判定（实测校准）：
  //   is_sample_order 与「金额=0」完全一致（600 单样本：11 / 11 / 11）
  //   is_refundable_sample 与寄样无关（55 单命中，且都是金额 20+ 的普通订单），不能用
  //   兜底：金额为 0 且不是未付款/挂起状态
  // 只在「订单确实带支付信息」时才用金额兜底（测试夹具/未加载详情时金额缺失不算 0）
  const hasPayment = Boolean(order?.payment || order?.payment_info)
  const zeroAmount = hasPayment && orderAmount(order) === 0
    && normalizeStatus(order?.status ?? order?.order_status) !== 100
    && normalizeStatus(order?.status ?? order?.order_status) !== 105
  const sample = has(order?.is_sample_order)
    || orderType === 'SELLER_FUND_FREE_SAMPLE'
    || orderType === 'SAMPLE'
    || zeroAmount
  const cancelled = status === 140 || Boolean(order?.cancel_time || order?.cancellation_initiator || order?.cancel_reason)
  const affiliate = has(order?.is_affiliate_order)
    || has(order?.is_creator_order)
    || Boolean(order?.affiliate_id)
    || Boolean(order?.creator_id)
    || Number(order?.commission_rate) > 0
  const ad = has(order?.is_ads_order)
    || has(order?.is_ad_order)
    || order?.traffic_source === 'ads'
    || order?.channel === 'ads'
    || order?.channel === 'ad'
    || order?.ad_tag === 'ads'
  return {
    cancelled,
    sample,
    affiliate,
    ad,
    normal: !cancelled && !sample && !affiliate && !ad,
  }
}

/**
 * 是否命中实时数据的排除条件。filters 各 boolean，true = 展示。
 *
 * 语义是「并集」：一个订单可能同时是达人 + 广告（当成一个组合类型）。
 * 只要它所属的任一种类型仍被勾选，就显示；只有它所属的所有类型都被取消勾选才隐藏。
 * 例：达人+广告订单，取消勾「广告」但「达人」还勾着 → 仍然显示。
 */
export function shouldInclude(order, filters = {}) {
  const flags = classifyOrder(order)
  const special = ['sample', 'cancelled', 'ad', 'affiliate'].filter((type) => flags[type])
  if (special.length) {
    return special.some((type) => filters[type] !== false)
  }
  // 不属于任何特殊类型 → 普通订单
  return filters.normal !== false
}

/** 内嵌汇率（相对 GBP 的近似值，后续接实时汇率或手动覆盖） */
export const DEFAULT_RATES = { GBP: 1, USD: 1.27, EUR: 1.17, CNY: 9.15 }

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

/** 按粒度分桶（日/周/月/年）。返回 [{ key, amount, count }] 升序 */
export function bucketOrders(orders, granularity = 'day') {
  const picker = { day: dayKey, week: weekKey, month: monthKey, year: yearKey }[granularity] || dayKey
  const buckets = new Map()
  for (const order of orders) {
    const sec = orderTime(order)
    if (!Number.isFinite(sec) || sec <= 0) continue
    const ms = sec > 1e12 ? sec : sec * 1000
    const key = picker(ms)
    const amount = orderAmount(order)
    const existing = buckets.get(key) || { key, amount: 0, count: 0 }
    existing.amount += amount
    existing.count += 1
    buckets.set(key, existing)
  }
  return [...buckets.values()].sort((left, right) => (left.key < right.key ? -1 : 1))
}

/** 汇总（订单数 / GMV / 客单价 / 状态计数） */
export function summarizeOrders(orders, rates = DEFAULT_RATES, currency = 'GBP') {
  const summary = { count: orders.length, amount: 0, avg: 0, currency, byStatus: {} }
  for (const order of orders) {
    summary.amount += convertAmount(orderAmount(order), orderCurrency(order), currency, rates)
    const group = orderStatusGroup(order?.status ?? order?.order_status)
    summary.byStatus[group] = (summary.byStatus[group] || 0) + 1
  }
  summary.avg = summary.count ? summary.amount / summary.count : 0
  return summary
}

/** 取订单首个商品行（line_items / order_line_list） */
export function firstLineItem(order) {
  const lines = order?.line_items || order?.order_line_list || []
  return lines[0] || {}
}
