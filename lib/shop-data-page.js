/**
 * 数据页：把 Shop API 拉回的真实数据渲染成表格（商品 / 结算单）。
 * 用于验证「数据能调回」，也作为后续导出功能的界面基础。
 */

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))

/** 时间是秒级时间戳或毫秒级，统一格式化成日期 */
const formatTime = (value) => {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return '-'
  const ms = number > 1e12 ? number : number * 1000
  return new Date(ms).toLocaleString('zh-CN')
}

const money = (value) => `$${Number(value || 0).toFixed(2)}`

const STYLE = `
:root{--bg:#0b0d12;--panel:#141824;--line:#242a3a;--ink:#e8ecf6;--muted:#8f97a8;--accent:#4f7cff;--ok:#39c07a;--bad:#e04a4a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.6 -apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:18px}
h1{font-size:18px;margin:0 0 10px}h2{font-size:13px;margin:0 0 10px;color:var(--muted);font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:14px}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-size:11.5px;font-weight:600}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,Consolas,monospace;font-size:11.5px}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;font-size:11px;border:1px solid rgba(57,192,122,.45);color:var(--ok)}
.tag.bad{border-color:rgba(224,74,74,.45);color:var(--bad)}
a{color:var(--accent);text-decoration:none}
`

/** @param {{ shop?: {sellerName?:string, shopId?:string}, products?: any[], statements?: any[], errors?: string[] }} data */
export function renderShopData({ shop = {}, products = [], statements = [], errors = [] } = {}) {
  const productRows = products.slice(0, 12).map((item) => {
    const skus = item.skus || []
    const firstSku = skus[0] || {}
    const price = firstSku.price?.sale_price ?? firstSku.price?.tax_exclusive_price ?? firstSku.price
    return `<tr>
      <td>${escapeHtml(item.title || item.product_name || '-')}</td>
      <td class="mono">${escapeHtml(String(item.id || '').slice(0, 16))}</td>
      <td class="mono">${escapeHtml(String(firstSku.seller_sku || ''))}</td>
      <td>${price ? money(typeof price === 'object' ? price.sale_price : price) : '-'}</td>
      <td>${escapeHtml(String(item.status || '-'))}</td>
    </tr>`
  }).join('')

  const statementRows = statements.slice(0, 8).map((item) => `<tr>
      <td class="mono">${escapeHtml(String(item.id || '').slice(0, 16))}</td>
      <td class="mono">${formatTime(item.statement_time || item.create_time)}</td>
      <td>${escapeHtml(String(item.payment_status || item.status || '-'))}</td>
      <td>${money(item.total_settlement_amount ?? item.net_sales_amount ?? item.total_revenue ?? 0)}</td>
    </tr>`).join('')

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>店铺数据</title><style>${STYLE}</style></head>
<body><div class="wrap">
  <h1>店铺数据（Shop Open API）</h1>
  <div class="row" style="margin-bottom:12px">
    <a href="/">总览</a><a href="/cs">客服工作台</a><a href="/data">店铺数据</a>
    <span class="tag">实时拉取</span>
    <span class="muted">店铺：${escapeHtml(shop.sellerName || 'SUPERLEX UK')} · shop_id ${escapeHtml(shop.shopId || '-')}</span>
    ${errors.length ? errors.map((e) => `<span class="tag bad">${escapeHtml(e.slice(0, 60))}</span>`).join('') : ''}
  </div>

  <div class="card">
    <h2>商品（最近 ${products.length} 个中的前 ${Math.min(products.length, 12)} 个）</h2>
    <table><thead><tr><th>商品名</th><th>商品 ID</th><th>SKU</th><th>价格</th><th>状态</th></tr></thead>
    <tbody>${productRows || '<tr><td colspan="5" class="muted">没有数据</td></tr>'}</tbody></table>
  </div>

  <div class="card">
    <h2>结算单（最近 ${statements.length} 条中的前 ${Math.min(statements.length, 8)} 条）</h2>
    <table><thead><tr><th>结算单 ID</th><th>时间</th><th>状态</th><th>结算金额</th></tr></thead>
    <tbody>${statementRows || '<tr><td colspan="4" class="muted">没有数据</td></tr>'}</tbody></table>
  </div>
</div></body></html>`
}
