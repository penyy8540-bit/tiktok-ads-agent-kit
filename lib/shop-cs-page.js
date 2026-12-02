/**
 * 客服工作台页面（自包含 HTML，便于截图与后续扩展）。
 *
 * 注意：真实消息需要 seller.customer_service scope；此处没有真实数据时用演示数据，
 * 页面顶部会明确标注「演示数据」，避免误认为已接通。
 */

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))

const STYLE = `
:root{--bg:#0b0d12;--panel:#141824;--line:#242a3a;--ink:#e8ecf6;--muted:#8f97a8;--accent:#4f7cff;--ok:#39c07a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.6 -apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:18px}
h1{font-size:18px;margin:0 0 10px}h2{font-size:13px;margin:0 0 10px;color:var(--muted);font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--muted)}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;font-size:11px;border:1px solid rgba(57,192,122,.45);color:var(--ok)}
.tag.warn{border-color:rgba(231,163,60,.5);color:#ffd694}
a{color:var(--accent);text-decoration:none}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
textarea{width:100%;background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px;font:12.5px/1.6 inherit}
`

/** @param {{ messages?: Array<{direction?:string,content?:string,createTime?:number}>, demo?: boolean }} options */
export function renderCsWorkbench({ messages = [], demo = true } = {}) {
  const conversations = [
    { id: 'conv-8891', buyer: 'buyer_uk_7781', unread: 2, last: '我的订单还没发货，能帮我看下吗？', minutesAgo: 4, order: '5771234567890' },
    { id: 'conv-8892', buyer: 'buyer_uk_3312', unread: 0, last: '这个榨汁机可以洗吗？', minutesAgo: 26, order: '' },
    { id: 'conv-8893', buyer: 'buyer_de_1105', unread: 1, last: 'Wie lange dauert der Versand nach Berlin?', minutesAgo: 55, order: '' },
  ]
  const thread = messages.length
    ? messages.slice().reverse()
    : [
      { direction: 'in', content: 'Hi, my order 5771234567890 has not been shipped yet. Could you check?', minutesAgo: 8 },
      { direction: 'out', content: 'Hi! Thanks for reaching out — let me check the fulfilment status for you.', minutesAgo: 6 },
      { direction: 'in', content: 'Sure, thank you 🙂', minutesAgo: 4 },
    ]
  const draft = 'Hi! I checked order 5771234567890: it is packed and will be handed to the carrier today. Tracking usually updates within 24 hours. Sorry for the wait!'

  const conversationRows = conversations.map((item, index) => `
    <div style="padding:9px 8px;border-bottom:1px solid var(--line);${index === 0 ? 'background:rgba(79,124,255,.12);border-radius:8px' : ''}">
      <div class="row" style="justify-content:space-between"><b>${escapeHtml(item.buyer)}</b>${item.unread ? `<span class="tag">${item.unread} 未读</span>` : ''}</div>
      <div class="muted" style="font-size:12px">${escapeHtml(item.last)}</div>
      <div class="mono">${item.minutesAgo} 分钟前${item.order ? ` · 订单 ${item.order}` : ''}</div>
    </div>`).join('')

  const threadRows = thread.map((message) => {
    const at = message.createTime ? new Date(message.createTime) : new Date(Date.now() - (message.minutesAgo || 0) * 60_000)
    const mine = message.direction === 'out'
    return `
      <div style="margin:8px 0;display:flex;${mine ? 'justify-content:flex-end' : ''}">
        <div style="max-width:78%;padding:8px 11px;border-radius:10px;border:1px solid var(--line);background:${mine ? 'rgba(79,124,255,.18)' : 'var(--panel)'}">
          <div style="font-size:12.5px">${escapeHtml(message.content || '')}</div>
          <div class="mono" style="margin-top:2px">${at.toLocaleTimeString('zh-CN')} · ${mine ? '我方回复' : '买家'}</div>
        </div>
      </div>`
  }).join('')

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>客服工作台</title><style>${STYLE}</style></head>
<body><div class="wrap">
  <h1>客服工作台</h1>
  <div class="row" style="margin-bottom:12px">
    <a href="/">总览</a><a href="/cs">客服工作台</a>
    ${demo ? '<span class="tag warn">演示数据（真实消息需 seller.customer_service scope）</span>' : '<span class="tag">实时</span>'}
    <span class="muted">店铺：SUPERLEX UK · 时区 Europe/London</span>
  </div>

  <div style="display:grid;grid-template-columns:300px 1fr;gap:14px">
    <div class="card">
      <h2>会话（${conversations.length}）</h2>
      ${conversationRows}
    </div>

    <div class="card">
      <h2>会话：buyer_uk_7781 <span class="muted">· 订单 5771234567890</span></h2>
      <div style="max-height:250px;overflow:auto;padding:4px 2px">${threadRows}</div>

      <h2 style="margin-top:16px">AI 回复草稿 <span class="muted">（人工确认后发送）</span></h2>
      <textarea rows="4">${escapeHtml(draft)}</textarea>
      <div class="row" style="margin-top:9px">
        <button>确认并发送</button>
        <button class="ghost">重新生成</button>
        <button class="ghost">转人工</button>
        <span class="muted" style="font-size:11.5px">置信度 0.82 · 命中知识库：物流时效 / 订单状态</span>
      </div>

      <h2 style="margin-top:16px">买家信息</h2>
      <div class="row" style="font-size:12px">
        <span>买家：<b>buyer_uk_7781</b></span>
        <span>最近订单：<b class="mono">5771234567890</b></span>
        <span>状态：<b>待发货</b></span>
        <span>历史会话：<b>2</b></span>
      </div>
    </div>
  </div>
</div></body></html>`
}
