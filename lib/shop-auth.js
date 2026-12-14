/**
 * 店铺 API 授权：面板内一键走完 OAuth。
 *
 * 流程：
 *   1. 保存 app_key / app_secret / service_id → 数据目录 app.json
 *   2. 启动本地回调监听（默认 127.0.0.1:8787/callback，需在 Partner Center 登记）
 *   3. 打开授权链接 → 商家点同意 → 回调收到 auth_code → 换 token → 存 SQLite
 *
 * 为什么要自己监听：TikTok 只把 code 回调到注册的 redirect_uri，
 * 没有一条纯前端的授权路径。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createShopService } from './shop-multi.js'

const DEFAULT_PORT = 8787

const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function page(title, body) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body{background:#0b0e14;color:#e6ebf5;font:14px/1.6 -apple-system,"Segoe UI",sans-serif;display:flex;
       align-items:center;justify-content:center;min-height:100vh;margin:0}
  .card{background:#141926;border:1px solid #232a3a;border-radius:14px;padding:28px 34px;max-width:520px}
  h1{margin:0 0 12px;font-size:20px}
  .kv{display:flex;flex-direction:column;gap:6px;color:#9aa7bd;font-size:13px;margin:12px 0 18px}
  b{color:#e6ebf5}
  a{color:#6f9dff}
</style></head><body><div class="card">${body}</div></body></html>`
}

export function createShopAuth({ dataDir, store, log = () => {}, getProxy = () => '' }) {
  let server = null
  let listeningPort = 0
  let lastResult = null
  let appConfig = readAppConfig()

  function appConfigPath() {
    return path.join(dataDir, 'app.json')
  }

  function readAppConfig() {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8'))
      return {
        appKey: parsed.app_key || parsed.appKey || '',
        appSecret: parsed.app_secret || parsed.appSecret || '',
        serviceId: parsed.service_id || parsed.serviceId || '',
      }
    } catch {
      return { appKey: '', appSecret: '', serviceId: '' }
    }
  }

  function saveAppConfig({ appKey = '', appSecret = '', serviceId = '' } = {}) {
    const next = {
      appKey: String(appKey || '').trim(),
      appSecret: String(appSecret || '').trim(),
      serviceId: String(serviceId || '').trim(),
    }
    if (!next.appKey || !next.appSecret) throw new Error('app_key 和 app_secret 都必须填')
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(appConfigPath(), JSON.stringify({
      app_key: next.appKey,
      app_secret: next.appSecret,
      service_id: next.serviceId,
    }, null, 2), { mode: 0o600 })
    appConfig = next
    log('[shop-auth] 应用配置已保存')
    return { appKey: next.appKey, serviceId: next.serviceId, appSecretSaved: true }
  }

  function buildService(port) {
    if (!appConfig.appKey || !appConfig.appSecret) throw new Error('还没填 app_key / app_secret')
    return createShopService({
      config: {
        appKey: appConfig.appKey,
        appSecret: appConfig.appSecret,
        serviceId: appConfig.serviceId,
        redirectUri: 'http://127.0.0.1:' + port + '/callback',
        proxy: getProxy() || undefined,
      },
      store,
      log,
    })
  }

  /** 启动本地回调监听（端口被占用时认为已有服务在跑，直接复用） */
  function ensureCallbackServer(port = DEFAULT_PORT) {
    if (server && listeningPort === port) return Promise.resolve({ listening: true, port, reused: false })
    return new Promise((resolve, reject) => {
      const handler = async (request, response) => {
        const url = new URL(request.url, 'http://127.0.0.1')
        if (url.pathname !== '/callback') {
          response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          response.end('not found')
          return
        }
        const code = url.searchParams.get('code') || ''
        const state = url.searchParams.get('state') || ''
        if (!code) {
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
          response.end(page('授权失败', '<h1>授权失败</h1><div class="kv"><span>回调里没有 code 参数</span></div>'))
          return
        }
        try {
          const service = buildService(port)
          const shop = await service.exchangeCode(code)
          lastResult = {
            ok: true,
            sellerName: shop.sellerName || '',
            shopId: shop.shopId || '',
            shopCipherSaved: Boolean(shop.shopCipher),
            at: Date.now(),
            state,
          }
          log('[shop-auth] 授权成功：' + (shop.sellerName || shop.shopCipher))
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          response.end(page('授权成功', '<h1>授权成功 ✅</h1><div class="kv">' +
            '<span>店铺：<b>' + escapeHtml(shop.sellerName || '-') + '</b></span>' +
            '<span>shop_id：<b>' + escapeHtml(shop.shopId || '-') + '</b></span>' +
            '<span>令牌到期：<b>' + escapeHtml(shop.accessExpireAt ? new Date(shop.accessExpireAt).toLocaleString('zh-CN') : '-') + '</b></span>' +
            '</div><p><a href="javascript:window.close()">关闭窗口，回到面板</a></p>'))
        } catch (error) {
          lastResult = { ok: false, error: String(error.message || error).slice(0, 300), at: Date.now() }
          log('[shop-auth] 授权失败：' + error.message)
          response.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' })
          response.end(page('授权失败', '<h1>授权失败</h1><div class="kv"><span>' + escapeHtml(error.message) + '</span></div>'))
        }
      }

      const candidate = http.createServer(handler)
      candidate.once('error', (error) => {
        if (error.code === 'EADDRINUSE') {
          // 已经有人在监听（例如 tools/shop-server.mjs 正在跑），直接复用
          listeningPort = port
          resolve({ listening: true, port, reused: true })
          return
        }
        reject(error)
      })
      candidate.listen(port, '127.0.0.1', () => {
        server = candidate
        listeningPort = port
        log('[shop-auth] 回调监听已启动：http://127.0.0.1:' + port + '/callback')
        resolve({ listening: true, port, reused: false })
      })
    })
  }

  /** 生成授权链接（必要时先起回调监听） */
  async function startAuthorize({ port = DEFAULT_PORT } = {}) {
    if (!appConfig.appKey || !appConfig.appSecret) {
      throw new Error('还没配置应用：先填 app_key / app_secret')
    }
    const callback = await ensureCallbackServer(port)
    const service = buildService(port)
    const { url, state } = service.authorizeUrl(crypto.randomBytes(8).toString('hex'))
    lastResult = null
    return { url, state, redirectUri: 'http://127.0.0.1:' + port + '/callback', listening: callback.listening, port }
  }

  function status() {
    const shops = typeof store.listShops === 'function' ? store.listShops() : []
    return {
      appConfigured: Boolean(appConfig.appKey && appConfig.appSecret),
      appKeyTail: appConfig.appKey ? appConfig.appKey.slice(-6) : '',
      serviceId: appConfig.serviceId || '',
      redirectUri: 'http://127.0.0.1:' + (listeningPort || DEFAULT_PORT) + '/callback',
      listening: Boolean(server) || listeningPort > 0,
      port: listeningPort || DEFAULT_PORT,
      shops: shops.map((shop) => ({
        sellerName: shop.sellerName || '',
        shopId: shop.shopId || '',
        shopCipherTail: String(shop.shopCipher || '').slice(-6),
        accessExpireAt: shop.accessExpireAt || 0,
        authorizedAt: shop.authorizedAt || '',
        expired: shop.accessExpireAt ? Number(shop.accessExpireAt) < Date.now() : false,
      })),
      lastResult,
    }
  }

  function close() {
    try { server?.close() } catch { /* ignore */ }
    server = null
  }

  return { saveAppConfig, startAuthorize, status, ensureCallbackServer, close }
}
