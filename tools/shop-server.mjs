#!/usr/bin/env node
/**
 * TikTok Shop 本地控制台（8787）：
 *   1. 接收 OAuth 回调（/callback）→ 换令牌 → 存 SQLite
 *   2. 接收 Webhook 推送（/webhook）→ 验签 → 落库（3 秒内返回 200）
 *   3. 轮询客服会话/消息（/api/poll，定时任务）
 *   4. 一个总览页（/）：店铺、令牌状态、最近消息、webhook 日志
 *
 * 用法：
 *   node tools/shop-server.mjs                       # 默认 8787
 *   node tools/shop-server.mjs --port 8787 --poll 60  # 每 60 秒轮询一次
 *
 * 环境变量：TIKTOK_SHOP_APP_KEY / _APP_SECRET / _SERVICE_ID / _REDIRECT_URI / _DATA_DIR / _PROXY
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openStore } from '../lib/shop-store.js'
import { createShopService } from '../lib/shop-multi.js'
import { pollShop } from '../lib/shop-cs.js'
import { renderCsWorkbench } from '../lib/shop-cs-page.js'
import { matchKnowledge, listKnowledge } from '../lib/shop-knowledge.js'
import { sendText, listMessages as listCsMessages } from '../lib/shop-cs.js'
import { renderShopData } from '../lib/shop-data-page.js'
import { renderVideoPage } from '../lib/shop-video-page.js'
import { openVideoStore, zonedTimeToEpoch } from '../lib/video-tasks.js'
import { runVideoTask } from '../lib/video-publish.js'

const argv = process.argv.slice(2)
const flag = (name, fallback = '') => {
  const index = argv.indexOf(`--${name}`)
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : fallback
}

const PORT = Number(flag('port', process.env.TIKTOK_SHOP_SERVER_PORT || '8787'))
const POLL_SECONDS = Number(flag('poll', process.env.TIKTOK_SHOP_POLL_SECONDS || '0'))
const dataDir = process.env.TIKTOK_SHOP_DATA_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh', 'plugin-data', 'tiktok-shop')

/** 凭证优先级：环境变量 > 数据目录下的 app.json（方便不设环境变量） */
function loadAppConfig() {
  const envConfig = {
    appKey: process.env.TIKTOK_SHOP_APP_KEY || '',
    appSecret: process.env.TIKTOK_SHOP_APP_SECRET || '',
    serviceId: process.env.TIKTOK_SHOP_SERVICE_ID || '',
  }
  if (envConfig.appKey && envConfig.appSecret) return { ...envConfig, source: 'env' }
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
    return {
      appKey: parsed.app_key || parsed.appKey || '',
      appSecret: parsed.app_secret || parsed.appSecret || '',
      serviceId: parsed.service_id || parsed.serviceId || '',
      source: 'app.json',
    }
  } catch {
    return { appKey: '', appSecret: '', serviceId: '', source: 'none' }
  }
}

const appConfig = loadAppConfig()
const config = {
  appKey: appConfig.appKey,
  appSecret: appConfig.appSecret,
  serviceId: appConfig.serviceId,
  redirectUri: process.env.TIKTOK_SHOP_REDIRECT_URI || `http://127.0.0.1:${PORT}/callback`,
  proxySetting: process.env.TIKTOK_SHOP_PROXY || 'auto',
}

const log = (message) => console.log(`[shop] ${new Date().toLocaleTimeString('zh-CN')} ${message}`)
const store = openStore(dataDir)
const videoStore = openVideoStore(dataDir)

/** 执行一条任务（串行，失败记录原因） */
async function executeVideoTask(task) {
  const shop = store.listShops()[0]
  if (!shop) { videoStore.markFailed(task.id, '还没有授权店铺'); return }
  if (!config.appKey || !config.appSecret) { videoStore.markFailed(task.id, '缺少应用凭证'); return }
  videoStore.markRunning(task.id)
  try {
    const result = await runVideoTask(service, shop, task, { log })
    if (result.status === 'simulated') {
      videoStore.markPublished(task.id, { videoId: '', fileId: result.fileId })
      log(`[video] 任务 #${task.id} 演练完成（file_id=${result.fileId}）`)
    } else {
      videoStore.markPublished(task.id, { videoId: result.videoId, fileId: result.fileId })
      log(`[video] 任务 #${task.id} 已发布（video_id=${result.videoId || '异步处理中'}）`)
    }
  } catch (error) {
    videoStore.markFailed(task.id, error.message)
    log(`[video] 任务 #${task.id} 失败：${error.message}`)
  }
}

/** 每 30 秒检查到点任务（串行，一次只发一条，避免风控） */
function startVideoScheduler(intervalSeconds = 30) {
  setInterval(async () => {
    try {
      const task = videoStore.dueTask()
      if (!task) return
      log(`[video] 到点任务 #${task.id}：${task.title}`)
      await executeVideoTask(task)
    } catch (error) {
      log(`[video] 调度异常：${error.message}`)
    }
  }, Math.max(10, intervalSeconds) * 1000)
  log(`定时发布调度器已启动：每 ${Math.max(10, intervalSeconds)} 秒检查一次`)
}
const service = createShopService({ config, store, log })

const readBody = (request) => new Promise((resolve, reject) => {
  const chunks = []
  let size = 0
  request.on('data', (chunk) => {
    size += chunk.length
    if (size > 5 * 1024 * 1024) { reject(new Error('请求体过大')); request.destroy(); return }
    chunks.push(chunk)
  })
  request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  request.on('error', reject)
})

const json = (response, status, payload) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}

const html = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
  response.end(body)
}

const page = (title, body) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>${title}</title>
<style>
:root{--bg:#0b0d12;--panel:#141824;--line:#242a3a;--ink:#e8ecf6;--muted:#8f97a8;--accent:#4f7cff;--ok:#39c07a;--bad:#e04a4a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.6 -apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:18px}
h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:0 0 10px;color:var(--muted);font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:14px}
.kv{display:flex;gap:18px;flex-wrap:wrap;font-size:12.5px}
.kv b{color:var(--ink)}.muted{color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:11.5px}
.tag{display:inline-block;padding:1px 7px;border-radius:6px;font-size:11px;border:1px solid var(--line)}
.tag.ok{color:var(--ok);border-color:rgba(57,192,122,.4)}.tag.bad{color:var(--bad);border-color:rgba(224,74,74,.4)}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
input{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font-size:12.5px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.mono{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--muted)}
a{color:var(--accent)}
</style></head><body><div class="wrap">${body}</div></body></html>`

async function dashboard() {
  const status = service.status()
  const messages = store.listMessages({ limit: 30 })
  const webhooks = store.listWebhookLogs(10)
  const shops = status.shops
  const configured = status.configured
  return page('TikTok Shop 控制台', `
<h1>TikTok Shop 控制台</h1>
<div class="row" style="margin-bottom:10px"><a href="/">总览</a> <a href="/cs">客服工作台</a></div><div class="muted">数据目录：<span class="mono">${dataDir}</span></div>

<div class="card">
  <h2>应用配置</h2>
  <div class="kv">
    <span>App Key：<b>${configured ? status.appKey : '<span class="tag bad">未配置</span>'}</b></span>
    <span>Service ID：<b>${status.serviceId || '<span class="muted">未填</span>'}</b></span>
    <span>回调地址：<b class="mono">${status.redirectUri || '-'}</b></span>
    <span>端口：<b>${PORT}</b></span>
  </div>
  ${configured ? '' : '<div class="muted" style="margin-top:8px">设置环境变量 <span class="mono">TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET</span> 后重启本服务</div>'}
</div>

<div class="card">
  <h2>店铺（${shops.length}）</h2>
  <div class="row" style="margin-bottom:10px">
    <button id="btnAuth">生成授权链接</button>
    <button class="ghost" id="btnPoll">立即轮询一次</button>
    <button class="ghost" id="btnSeed">插入模拟数据</button>
    <span class="muted" id="hint"></span>
  </div>
  ${shops.length ? `<table><thead><tr><th>店铺</th><th>shop_cipher</th><th>状态</th><th>令牌到期</th><th>最近轮询</th></tr></thead><tbody>
  ${shops.map((shop) => `<tr>
    <td>${shop.sellerName || '-'}<div class="mono">${shop.shopId || ''}</div></td>
    <td class="mono">${(shop.shopCipher || '').slice(0, 18)}…</td>
    <td><span class="tag ok">已授权</span>${shop.lastError ? `<div class="mono" style="color:var(--bad)">${shop.lastError}</div>` : ''}</td>
    <td class="mono">${shop.accessExpireAt ? new Date(shop.accessExpireAt).toLocaleString('zh-CN') : '-'}</td>
    <td class="mono">${shop.lastPollAt ? new Date(shop.lastPollAt).toLocaleString('zh-CN') : '-'}</td>
  </tr>`).join('')}</tbody></table>` : '<div class="muted">还没有授权店铺</div>'}
</div>

<div class="card">
  <h2>最近消息（${messages.length}）</h2>
  ${messages.length ? `<table><thead><tr><th>时间</th><th>方向</th><th>会话</th><th>内容</th></tr></thead><tbody>
  ${messages.map((message) => `<tr>
    <td class="mono">${new Date(message.createTime).toLocaleString('zh-CN')}</td>
    <td>${message.direction === 'out' ? '回复' : '买家'}</td>
    <td class="mono">${(message.conversationId || '').slice(-10)}</td>
    <td>${escapeHtml((message.content || '').slice(0, 120))}</td>
  </tr>`).join('')}</tbody></table>` : '<div class="muted">还没有消息（授权后点「立即轮询一次」）</div>'}
</div>

<div class="card">
  <h2>Webhook 日志（最近 ${webhooks.length} 条）</h2>
  ${webhooks.length ? `<table><thead><tr><th>时间</th><th>事件</th><th>验签</th><th>摘要</th></tr></thead><tbody>
  ${webhooks.map((row) => `<tr>
    <td class="mono">${new Date(row.received_at).toLocaleString('zh-CN')}</td>
    <td>${escapeHtml(row.event_type || '-')}</td>
    <td>${row.verified ? '<span class="tag ok">通过</span>' : '<span class="tag bad">失败</span>'}</td>
    <td class="mono">${escapeHtml(String(row.payload || '').slice(0, 100))}</td>
  </tr>`).join('')}</tbody></table>` : '<div class="muted">还没有收到推送；本地调试可填 webhook 地址 http://127.0.0.1:' + PORT + '/webhook</div>'}
</div>

<script>
const hint = document.getElementById('hint');
const call = async (url, options) => {
  const response = await fetch(url, options);
  return response.json();
};
document.getElementById('btnAuth')?.addEventListener('click', async () => {
  const data = await call('/api/authorize');
  if (data.url) { window.open(data.url, '_blank'); hint.textContent = '已打开授权页，完成后回到本页刷新'; }
  else hint.textContent = data.error || '生成失败';
});
document.getElementById('btnPoll')?.addEventListener('click', async () => {
  hint.textContent = '轮询中…';
  const data = await call('/api/poll', { method: 'POST' });
  hint.textContent = data.ok ? \`轮询完成：新增 \${data.saved} 条消息\` : ('失败：' + (data.error || ''));
  setTimeout(() => location.reload(), 900);
});
document.getElementById('btnSeed')?.addEventListener('click', async () => {
  const data = await call('/mock/seed', { method: 'POST' });
  hint.textContent = data.ok ? '已插入模拟数据' : ('失败：' + (data.error || ''));
  setTimeout(() => location.reload(), 700);
});
</script>`)
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://127.0.0.1:${PORT}`)
  try {
    if (url.pathname === '/' && request.method === 'GET') return html(response, 200, await dashboard())

    if (url.pathname === '/cs' && request.method === 'GET') {
      const firstShop = store.listShops()[0] || {}
      const conversations = store.listConversations({ limit: 50 })
      return html(response, 200, renderCsWorkbench({ shop: firstShop, demo: conversations.length === 0 }))
    }

    if (url.pathname === '/data' && request.method === 'GET') {
      const shop = store.listShops()[0]
      const payload = { shop: shop || {}, products: [], statements: [], errors: [] }
      if (shop) {
        try {
          const products = await service.request(shop, '/product/202309/products/search', { method: 'POST', query: { page_size: 20 }, body: {} })
          payload.products = products?.data?.products || []
        } catch (error) { payload.errors.push(`商品: ${error.message}`) }
        try {
          const statements = await service.request(shop, '/finance/202309/statements', { query: { page_size: 20, sort_field: 'statement_time', sort_order: 'DESC' } })
          payload.statements = statements?.data?.statements || []
        } catch (error) { payload.errors.push(`结算: ${error.message}`) }
      } else {
        payload.errors.push('还没有授权店铺')
      }
      return html(response, 200, renderShopData(payload))
    }

    if (url.pathname === '/video' && request.method === 'GET') {
      const shop = store.listShops()[0] || {}
      return html(response, 200, renderVideoPage({ tasks: videoStore.listTasks(50), shop, now: Date.now() }))
    }

    if (url.pathname === '/api/video/tasks' && request.method === 'GET') {
      return json(response, 200, { ok: true, tasks: videoStore.listTasks(50) })
    }

    if (url.pathname === '/api/video/tasks' && request.method === 'POST') {
      try {
        const payload = JSON.parse((await readBody(request)) || '{}')
        const scheduledAt = payload.scheduledAt
          ? Number(payload.scheduledAt)
          : zonedTimeToEpoch(payload.date, payload.time, payload.timezone || 'Europe/London')
        const task = videoStore.createTask({
          title: payload.title,
          productId: payload.productId,
          productTitle: payload.productTitle,
          filePath: payload.filePath,
          fileName: String(payload.filePath || '').split(/[\\/]/).pop(),
          scheduledAt,
          timezone: payload.timezone || 'Europe/London',
          dryRun: Boolean(payload.dryRun),
        })
        log(`[video] 新任务 #${task.id} 计划 ${new Date(task.scheduledAt).toLocaleString('zh-CN')}`)
        return json(response, 200, { ok: true, task })
      } catch (error) {
        return json(response, 200, { ok: false, error: error.message })
      }
    }

    if (url.pathname.startsWith('/api/video/tasks/') && request.method === 'POST') {
      const parts = url.pathname.split('/').filter(Boolean)
      const id = Number(parts[3])
      const action = parts[4]
      const task = videoStore.getTask(id)
      if (!task) return json(response, 200, { ok: false, error: '任务不存在' })
      if (action === 'cancel') {
        videoStore.cancelTask(id)
        return json(response, 200, { ok: true })
      }
      if (action === 'run') {
        videoStore.resetTask(id)
        const fresh = videoStore.getTask(id)
        await executeVideoTask(fresh)
        return json(response, 200, { ok: true, task: videoStore.getTask(id) })
      }
      return json(response, 200, { ok: false, error: '未知操作' })
    }

    if (url.pathname === '/api/cs/conversations' && request.method === 'GET') {
      return json(response, 200, { ok: true, conversations: store.listConversations({ limit: 50 }) })
    }

    if (url.pathname === '/api/cs/messages' && request.method === 'GET') {
      const conversationId = String(url.searchParams.get('conversationId') || '')
      return json(response, 200, { ok: true, messages: store.listMessages({ conversationId, limit: 200 }) })
    }

    if (url.pathname === '/api/cs/knowledge' && request.method === 'GET') {
      return json(response, 200, { ok: true, knowledge: listKnowledge() })
    }

    if (url.pathname === '/api/cs/handoff' && request.method === 'POST') {
      const payload = JSON.parse((await readBody(request)) || '{}')
      const conversationId = String(payload.conversationId || '')
      if (!conversationId) return json(response, 200, { ok: false, error: '缺少会话' })
      const shop = store.listShops()[0] || {}
      store.saveReply({ shopCipher: shop.shopCipher || '', conversationId, draft: '', finalText: '', mode: 'handoff', status: 'transferred' })
      log(`会话 ${conversationId} 已转人工`)
      return json(response, 200, { ok: true })
    }

    if (url.pathname === '/api/cs/draft' && request.method === 'POST') {
      const payload = JSON.parse((await readBody(request)) || '{}')
      const conversationId = String(payload.conversationId || '')
      const messages = store.listMessages({ conversationId, limit: 20 })
      const lastInbound = messages.find((message) => message.direction === 'in') || messages[0] || null
      if (!lastInbound) return json(response, 200, { ok: false, error: '该会话没有可回复的消息' })
      const match = matchKnowledge(lastInbound.content)
      store.saveReply({
        shopCipher: lastInbound.shopCipher,
        conversationId,
        triggerMessageId: lastInbound.messageId,
        draft: match.answer,
        confidence: match.confidence,
        mode: 'draft',
        status: 'draft',
      })
      return json(response, 200, { ok: true, draft: match.answer, confidence: match.confidence, intent: match.intent, hits: match.hits, lang: match.lang })
    }

    if (url.pathname === '/api/cs/send' && request.method === 'POST') {
      const payload = JSON.parse((await readBody(request)) || '{}')
      const conversationId = String(payload.conversationId || '')
      const text = String(payload.text || '').trim()
      if (!conversationId || !text) return json(response, 200, { ok: false, error: '缺少会话或内容' })
      const shop = store.listShops()[0]
      if (!shop) return json(response, 200, { ok: false, error: '还没有授权店铺' })
      try {
        await sendText(service, shop, conversationId, text)
      } catch (error) {
        // scope 未批时把 TikTok 的原始错误翻译成可读提示
        const message = String(error.message || error)
        const friendly = /customer_service|scope|105005|permission|BuyerUserId/i.test(message)
          ? '发送接口需要 seller.customer_service 权限（当前未获批）。' + message.slice(0, 160)
          : message
        store.saveReply({ shopCipher: shop.shopCipher, conversationId, draft: text, finalText: text, confidence: Number(payload.confidence) || 0, mode: 'manual', status: 'failed' })
        return json(response, 200, { ok: false, error: friendly })
      }
      // 成功后记一条本地消息（官方接口不会把我们的回复立刻写回列表）
      store.saveMessage({
        messageId: 'out-' + Date.now(),
        shopCipher: shop.shopCipher,
        conversationId,
        direction: 'out',
        type: 'text',
        content: text,
        sender: 'me',
        createTime: Date.now(),
      })
      store.saveReply({ shopCipher: shop.shopCipher, conversationId, draft: text, finalText: text, confidence: Number(payload.confidence) || 0, mode: 'manual', status: 'sent' })
      return json(response, 200, { ok: true })
    }

    if (url.pathname === '/api/cs/mock' && request.method === 'POST') {
      const shop = store.listShops()[0] || { shopCipher: 'MOCK', sellerName: 'SUPERLEX UK' }
      const now = Date.now()
      const conversations = [
        {
          id: 'conv-demo-1',
          buyer: 'buyer_uk_7781',
          messages: [
            ['in', 'Hi, my order 5771234567890 has not been shipped yet. Could you check?', 8],
            ['in', 'It was supposed to arrive before Friday…', 6],
          ],
        },
        {
          id: 'conv-demo-2',
          buyer: 'buyer_de_1105',
          messages: [
            ['in', 'Hallo, kann ich den Entsafter in der Spülmaschine reinigen?', 30],
            ['in', 'Und wie lange dauert der Versand nach Berlin?', 26],
          ],
        },
        {
          id: 'conv-demo-3',
          buyer: 'buyer_uk_3312',
          messages: [
            ['in', 'The steamer arrived damaged, the handle is cracked. Can I get a replacement?', 90],
          ],
        },
      ]
      let saved = 0
      for (const conversation of conversations) {
        for (const [direction, content, minutesAgo] of conversation.messages) {
          const ok = store.saveMessage({
            messageId: conversation.id + '-' + Buffer.from(content).toString('base64').slice(0, 12),
            shopCipher: shop.shopCipher,
            conversationId: conversation.id,
            direction,
            type: 'text',
            content,
            sender: conversation.buyer,
            createTime: now - minutesAgo * 60_000,
          })
          if (ok) saved += 1
        }
      }
      log(`生成演示会话：新增 ${saved} 条消息`)
      return json(response, 200, { ok: true, saved })
    }

    if (url.pathname === '/api/status') return json(response, 200, { ok: true, port: PORT, config: { ...service.status(), appSecret: undefined }, dataDir })

    if (url.pathname === '/api/authorize') {
      try {
        const { url: authorizeUrl, state } = service.authorizeUrl()
        log(`授权链接已生成（state=${state}）`)
        return json(response, 200, { ok: true, url: authorizeUrl })
      } catch (error) {
        return json(response, 400, { ok: false, error: error.message })
      }
    }

    if (url.pathname === '/callback') {
      const code = url.searchParams.get('code') || ''
      const shopId = url.searchParams.get('shop_id') || ''
      if (!code) return html(response, 400, page('授权失败', '<div class="card"><h1>授权失败</h1><div class="muted">回调里没有 code 参数</div></div>'))
      try {
        const shop = await service.exchangeCode(code)
        log(`授权成功：${shop.sellerName || shop.shopCipher}`)
        return html(response, 200, page('授权成功', `<div class="card"><h1>授权成功 ✅</h1>
          <div class="kv"><span>店铺：<b>${escapeHtml(shop.sellerName || '-')}</b></span>
          <span>shop_id：<b class="mono">${escapeHtml(shop.shopId || shopId)}</b></span>
          <span>令牌到期：<b>${shop.accessExpireAt ? new Date(shop.accessExpireAt).toLocaleString('zh-CN') : '-'}</b></span></div>
          <p><a href="/">返回控制台</a></p></div>`))
      } catch (error) {
        log(`授权失败：${error.message}`)
        return html(response, 500, page('授权失败', `<div class="card"><h1>授权失败</h1><div class="muted">${escapeHtml(error.message)}</div></div>`))
      }
    }

    if (url.pathname === '/webhook' && request.method === 'POST') {
      const rawBody = await readBody(request)
      const header = request.headers.authorization || request.headers['x-tts-signature'] || ''
      const verified = service.verifyWebhookSignature({ appKey: config.appKey, appSecret: config.appSecret, rawBody, header })
      let eventType = ''
      let shopId = ''
      try {
        const parsed = JSON.parse(rawBody)
        eventType = parsed.type || parsed.event_type || parsed.event || ''
        shopId = String(parsed.shop_id || parsed.data?.shop_id || '')
      } catch { /* 原样记录 */ }
      store.logWebhook({ eventType, shopId, verified, payload: rawBody })
      // 官方要求 3 秒内返回 200（或 401）且 body 为空；真正处理放后台
      response.writeHead(verified ? 200 : 401)
      response.end()
      if (verified) log(`收到 webhook: ${eventType || '(未知事件)'}`)
      else log('收到 webhook 但验签失败，已记录')
      return
    }

    if (url.pathname === '/api/poll' && request.method === 'POST') {
      const shops = store.listShops()
      if (!shops.length) return json(response, 200, { ok: false, error: '还没有授权店铺' })
      if (!config.appKey || !config.appSecret) return json(response, 200, { ok: false, error: '缺少 App Key / Secret' })
      let saved = 0
      const errors = []
      for (const shop of shops) {
        const result = await pollShop(service, store, shop, { log })
        saved += result.saved
        errors.push(...result.errors)
      }
      return json(response, 200, { ok: true, saved, errors: errors.slice(0, 5) })
    }

    if (url.pathname === '/mock/seed' && request.method === 'POST') {
      const shop = store.upsertShop({
        shopCipher: 'MOCK_SHOP_CIPHER_0001',
        shopId: '7494178074073728795',
        sellerName: 'SUPERLEX UK（模拟）',
        region: 'GB',
        accessToken: 'mock-token',
        accessExpireAt: Date.now() + 3600_000,
        refreshToken: 'mock-refresh',
        authorizedAt: new Date().toISOString(),
      })
      const samples = [
        ['买家', '请问这个刨丝器能洗吗？', 'in'],
        ['买家', '我的订单 5771234567890 什么时候发货？', 'in'],
        ['回复', '您好，可以整体水洗，刀片部分建议手洗～', 'out'],
      ]
      samples.forEach(([sender, content, direction], index) => {
        store.saveMessage({
          messageId: `mock-${Date.now()}-${index}`,
          shopCipher: shop.shopCipher,
          conversationId: 'conv-mock-1',
          direction,
          type: 'text',
          content,
          sender,
          createTime: Date.now() - (samples.length - index) * 60_000,
        })
      })
      log('已插入模拟数据（用于本地联调）')
      return json(response, 200, { ok: true })
    }

    if (url.pathname === '/api/messages') {
      return json(response, 200, { ok: true, messages: store.listMessages({ limit: Number(url.searchParams.get('limit')) || 50 }) })
    }

    if (url.pathname === '/api/webhook-logs') {
      return json(response, 200, { ok: true, logs: store.listWebhookLogs(20) })
    }

    return json(response, 404, { ok: false, error: 'not found' })
  } catch (error) {
    log(`请求处理异常 ${url.pathname}: ${error.message}`)
    return json(response, 500, { ok: false, error: error.message })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  log(`定时发布：http://127.0.0.1:${PORT}/video`)
  startVideoScheduler(Number(flag('video-interval', process.env.TIKTOK_SHOP_VIDEO_INTERVAL || '30')))
  log(`控制台已启动：http://127.0.0.1:${PORT}/`)
  log(`授权回调：http://127.0.0.1:${PORT}/callback`)
  log(`Webhook ：http://127.0.0.1:${PORT}/webhook`)
  log(`凭证来源：${appConfig.source}${appConfig.source === 'app.json' ? '（' + path.join(dataDir, 'app.json') + '）' : ''}`)
  if (!config.appKey || !config.appSecret) log('⚠ 未配置凭证：把 app_key / app_secret / service_id 写进数据目录的 app.json，或设置环境变量')
  if (POLL_SECONDS > 0) {
    setInterval(async () => {
      const shops = store.listShops()
      if (!shops.length || !config.appKey) return
      for (const shop of shops) {
        try { await pollShop(service, store, shop, { log }) } catch (error) { log(`定时轮询失败: ${error.message}`) }
      }
    }, Math.max(15, POLL_SECONDS) * 1000)
    log(`定时轮询已开启：每 ${Math.max(15, POLL_SECONDS)} 秒`)
  }
})

process.on('SIGINT', () => {
  log('退出中…')
  store.close()
  server.close(() => process.exit(0))
})
