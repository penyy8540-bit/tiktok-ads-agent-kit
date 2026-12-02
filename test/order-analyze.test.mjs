import test from 'node:test'
import assert from 'node:assert/strict'
import {
  orderStatusLabel, orderStatusGroup, classifyOrder, shouldInclude,
  orderAmount, orderCurrency, convertAmount, DEFAULT_RATES, bucketOrders, summarizeOrders,
} from '../lib/order-analyze.js'
import { generateDemoOrders } from '../lib/order-demo.js'

test('order status labels and groups', () => {
  assert.equal(orderStatusLabel(140), '已取消')
  assert.equal(orderStatusLabel(111), '待发货')
  assert.equal(orderStatusGroup(140), 'cancelled')
  assert.equal(orderStatusGroup(130), 'completed')
  // 对齐 TikTok 后台订单页分组
  assert.equal(orderStatusGroup(111), 'awaiting_shipment')
  assert.equal(orderStatusGroup(112), 'awaiting_shipment')
  assert.equal(orderStatusGroup(121), 'shipped')
  assert.equal(orderStatusGroup(122), 'shipped')
  assert.equal(orderStatusGroup(100), 'processing')
  assert.equal(orderStatusGroup(105), 'processing')
})

test('classifyOrder detects sample / cancelled / affiliate / ad', () => {
  assert.deepEqual(classifyOrder({ order_status: 140, is_sample_order: true }), {
    cancelled: true, sample: true, affiliate: false, ad: false, normal: false,
  })
  assert.equal(classifyOrder({ order_status: 130, is_affiliate_order: true }).affiliate, true)
  assert.equal(classifyOrder({ order_status: 130, channel: 'ads' }).ad, true)
  assert.equal(classifyOrder({ order_status: 130, commission_rate: 5 }).affiliate, true)
  assert.equal(classifyOrder({ order_status: 130 }).normal, true)
})

test('is_refundable_sample is NOT a sample order (real-data calibrated)', () => {
  // 实测 600 单：is_refundable_sample 55 单命中，但都是金额 20+ 的普通订单；
  // 真正的寄样是 is_sample_order / 金额 0（各 11 单，三者完全一致）
  const normalWithRefundableFlag = { order_status: 122, is_refundable_sample: true, payment: { total_amount: 20.61 } }
  assert.equal(classifyOrder(normalWithRefundableFlag).sample, false)
  assert.equal(classifyOrder(normalWithRefundableFlag).normal, true)

  const zeroAmountSample = { order_status: 130, payment: { total_amount: 0 } }
  assert.equal(classifyOrder(zeroAmountSample).sample, true)

  // 未付款订单金额为 0，但不算寄样
  const unpaid = { order_status: 100, payment: { total_amount: 0 } }
  assert.equal(classifyOrder(unpaid).sample, false)
})

test('shouldInclude respects exclusion toggles', () => {
  const sample = { order_status: 130, is_sample_order: true }
  const cancelled = { order_status: 140 }
  const normal = { order_status: 130 }
  const all = { normal: true, sample: true, cancelled: true, ad: true, affiliate: true }
  assert.equal(shouldInclude(sample, all), true)
  assert.equal(shouldInclude(sample, { ...all, sample: false }), false)
  assert.equal(shouldInclude(cancelled, { ...all, cancelled: false }), false)
  assert.equal(shouldInclude(normal, { ...all, normal: false }), false)
  assert.equal(shouldInclude(normal, all), true)
})

test('union semantics: dual-type order stays visible if any tag still checked', () => {
  const both = { order_status: 130, is_affiliate_order: true, is_ads_order: true }
  const all = { normal: true, sample: true, cancelled: true, ad: true, affiliate: true }
  assert.equal(shouldInclude(both, all), true)
  // 取消勾「广告」，但「达人」还勾着 → 仍显示（用户诉求）
  assert.equal(shouldInclude(both, { ...all, ad: false }), true)
  // 取消勾「达人」，但「广告」还勾着 → 仍显示
  assert.equal(shouldInclude(both, { ...all, affiliate: false }), true)
  // 两个都取消 → 隐藏
  assert.equal(shouldInclude(both, { ...all, ad: false, affiliate: false }), false)
})

test('currency conversion and amounts', () => {
  assert.equal(orderAmount({ payment_info: { total_amount: 12.5 } }), 12.5)
  assert.equal(orderCurrency({ payment_info: { currency: 'USD' } }), 'USD')
  assert.ok(Math.abs(convertAmount(10, 'GBP', 'USD') - 12.7) < 0.01)
  assert.equal(convertAmount(12.7, 'USD', 'GBP', DEFAULT_RATES) > 9.9, true)
})

test('bucketOrders groups by day/week/month', () => {
  const orders = [
    { create_time: 1701388800, payment_info: { total_amount: 10, currency: 'GBP' } }, // 2023-12-01
    { create_time: 1701475200, payment_info: { total_amount: 20, currency: 'GBP' } }, // 2023-12-02
    { create_time: 1701476200, payment_info: { total_amount: 5, currency: 'GBP' } },
  ]
  const days = bucketOrders(orders, 'day')
  assert.equal(days.length, 2)
  assert.equal(days[1].count, 2)
  assert.equal(days[1].amount, 25)
  const months = bucketOrders(orders, 'month')
  assert.equal(months.length, 1)
  assert.equal(months[0].key, '2023-12')
})

test('summarizeOrders aggregates counts and GMV', () => {
  const orders = [
    { order_status: 130, payment_info: { total_amount: 30, currency: 'GBP' } },
    { order_status: 140, payment_info: { total_amount: 10, currency: 'GBP' } },
  ]
  const summary = summarizeOrders(orders, DEFAULT_RATES, 'GBP')
  assert.equal(summary.count, 2)
  assert.equal(summary.amount, 40)
  assert.equal(summary.avg, 20)
  assert.equal(summary.byStatus.cancelled, 1)
})

test('demo orders are deterministic and well-formed', () => {
  const from = Date.UTC(2026, 10, 1)
  const to = Date.UTC(2026, 11, 1)
  const first = generateDemoOrders({ fromMs: from, toMs: to, count: 200 })
  const second = generateDemoOrders({ fromMs: from, toMs: to, count: 200 })
  assert.equal(first.length, 200)
  assert.equal(first[0].order_id, second[0].order_id)
  assert.ok(first.every((order) => order.order_status && order.payment_info?.total_amount > 0))
})
