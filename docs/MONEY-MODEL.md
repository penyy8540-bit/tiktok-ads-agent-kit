# 金额口径说明（重要）

> 与店主确认过的业务口径。所有涉及「销售额 / GMV / 商家收入」的计算都必须遵守本文。

## 1. 商家收入 = 买家实付 + 平台折扣

**TikTok Shop 的平台折扣（平台补贴）属于商家收入，不是商家让利。**

买家少付的那部分，由平台补给商家。所以：

```
商家实际收入 = 买家实付（total_amount） + TikTok Shop 平台折扣
             = total_amount + platform_discount + shipping_fee_platform_discount
```

### 实例（真实订单 577002423324809307）

| 项目 | 金额 |
|---|---|
| 商品原价 | £69.90 |
| 商家出资的单品折扣 | −£47.00 |
| **TikTok Shop 商品折扣（平台补贴）** | **−£4.99** |
| 商品实付价 | £17.91 |
| 运费原价 | £3.99 |
| 商家运费折扣 | −£3.99 |
| TikTok Shop 运费折扣 | −£0.00 |
| 运费实付价 | £0.00 |
| **买家实付合计** | **£17.91** |
| **商家收入 = 17.91 + 4.99** | **£22.90** |

⚠️ 如果把 GMV 当成「买家实付」，就会**低估商家收入**。平台补贴那部分必须加回来。

## 2. 订单接口字段对照

TikTok Shop V2 订单接口 `payment` 对象直接提供这些字段（无需自己推算）：

| 卖家中心显示 | API 字段 |
|---|---|
| 商品原价 | `payment.original_total_product_price` |
| 商家出资的单品折扣 | `payment.seller_discount` |
| TikTok Shop 商品折扣 | `payment.platform_discount` |
| 商品实付价 | `payment.sub_total` |
| 运费原价 | `payment.original_shipping_fee` |
| 商家运费折扣 | `payment.shipping_fee_seller_discount` |
| TikTok Shop 运费折扣 | `payment.shipping_fee_platform_discount` |
| 运费实付价 | `payment.shipping_fee` |
| 买家实付合计 | `payment.total_amount` |

核对公式：

```
sub_total = original_total_product_price − seller_discount − platform_discount
total_amount = sub_total + shipping_fee
```

## 3. 结算单里的对应关系

财务结算接口 `statement_transactions` 的 `fee_tax_breakdown.fee` 里：

```
settlement_amount = user_pay + platform_promotion + shipping_fee_subsidy − refund
                  − payment_fee − platform_commission − flat_fee − sales_fee
                  − affiliate_commission − vat − shipping_fee − small_order_fee + 调整项
```

- `user_pay` = 买家实付
- `platform_promotion` = 平台补贴（就是上面说的平台折扣）
- `affiliate_commission` = 达人佣金（≠ 0 说明是达人订单）
- `affiliate_ads_commission` = 广告带来的达人佣金（≠ 0 说明既是达人又是广告）
- `gmv_max_ad_fee_amount` = GMV Max 广告费（≠ 0 说明是广告订单）

## 4. 代码里的落点

| 位置 | 作用 |
|---|---|
| `lib/shop-store.js` `orders.payment_json` | 保存完整 `payment` 明细，供详情弹窗还原拆分 |
| `lib/dashboard.js` `rtShowOrderDetail()` | 实时页点击订单 → 弹窗显示拆分 + **商家收入** |
| `lib/panel.js` `normalizeRealOrder()` | 保留 `payment_info_raw`（原始 payment 对象） |

## 5. 展示原则

1. **GMV / 销售额**：默认展示**买家实付**（与卖家中心订单页「全部」一致），另在详情弹窗里给出「商家收入」。
2. **SKU 销售金额**：用订单行 `sale_price`（已扣商家折扣与平台折扣后的单价），与订单 `sub_total` 口径一致。
3. 任何新增报表，若要回答「我赚了多少」，必须用**商家收入**口径（含平台补贴）。
