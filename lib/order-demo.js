/**
 * 演示订单数据生成（确定性，用于订单权限未开通时展示 UI 结构）。
 *
 * 真实接口：POST /order/202309/orders/search + /api/orders/detail/query，
 * 需要 seller.order_info scope；当前未获批，先用这套演示数据。
 */
import { ORDER_STATUS } from './order-analyze.js'

/** 确定性伪随机（mulberry32），同一 seed 每次结果一致，方便截图/测试复现 */
export function seededRandom(seed) {
  let value = seed >>> 0
  return () => {
    value |= 0
    value = (value + 0x6D2B79F5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PRODUCTS = [
  ['SUPERLEX Viral CleanTok 9 in 1 Handheld', 'SSV004UK', 98.9],
  ['SUPERLEX 1.8L Soup Maker 1000W', 'SSO001SSUK', 119.9],
  ['SUPERLEX Handheld Garment Steamer', 'SGS003UK', 86.0],
  ['SUPERLEX 2600W Steam Iron', 'SSI004UK', 90.0],
  ['SUPERLEX Cordless Kettle 1.7L', 'KCA0103UK', 64.5],
  ['SUPERLEX Mini Blender 500W', 'KCA0101UK', 52.0],
]

const BUYERS = ['buyer_uk_7781', 'buyer_uk_3312', 'buyer_de_1105', 'buyer_uk_9920', 'buyer_uk_4417']

/** 生成 [fromMs, toMs] 区间内的演示订单 */
export function generateDemoOrders({ fromMs, toMs, count = 180, seed = 42 } = {}) {
  const rand = seededRandom(seed)
  const span = toMs - fromMs
  const orders = []
  for (let i = 0; i < count; i += 1) {
    const product = PRODUCTS[Math.floor(rand() * PRODUCTS.length)]
    const createTime = Math.floor((fromMs + rand() * span) / 1000)
    // 状态分布：正常为主，少量取消 / 待发货
    const roll = rand()
    let status = 130 // 已完成
    if (roll < 0.12) status = 140 // 取消
    else if (roll < 0.2) status = 111 // 待发货
    else if (roll < 0.3) status = 122 // 已送达
    else if (roll < 0.38) status = 121 // 运输中

    const isSample = rand() < 0.08
    const isAffiliate = rand() < 0.18
    const isAd = rand() < 0.15

    const quantity = 1 + Math.floor(rand() * 2)
    const total = product[2] * quantity

    orders.push({
      order_id: `57${String(600000000000000000 + i)}`,
      order_status: status,
      create_time: createTime,
      paid_time: createTime + 60,
      update_time: createTime + 3600,
      is_sample_order: isSample,
      is_affiliate_order: isAffiliate,
      is_ads_order: isAd,
      buyer_uid: BUYERS[Math.floor(rand() * BUYERS.length)],
      seller_note: isSample ? '寄样' : '',
      payment_info: { currency: 'GBP', total_amount: Number(total.toFixed(2)) },
      order_line_list: [{
        order_line_id: `5770${i}`,
        product_id: `1730${i}`,
        product_name: product[0],
        seller_sku: product[1],
        sku_name: 'UK / Standard',
        sale_price: product[2],
        quantity,
      }],
    })
  }
  return orders.sort((left, right) => right.create_time - left.create_time)
}
