/**
 * 多店铺 TikTok Shop 客户端：一个应用授权多个店铺，各自独立令牌。
 *
 * 与 lib/shop.js 的区别：shop.js 只存一个店铺（早期 CLI 用），这里按店铺存到 SQLite。
 *
 * 接口签名规则（官方）：
 *   sign = HMAC-SHA256(app_secret, app_secret + path + 排序后参数拼接 + body + app_secret)
 *   header: x-tts-access-token / x-app-key / x-ts / x-sign / x-shop-cipher
 */
import crypto from 'node:crypto'
import { httpRequest, parseProxy } from './transport.js'
import { resolveProxy } from './config.js'
import { signRequest } from './shop.js'

export const AUTH_BASE = process.env.TIKTOK_SHOP_AUTH_BASE || 'https://auth.tiktok-shops.com'
export const SERVICES_BASE = process.env.TIKTOK_SHOP_SERVICES_BASE || 'https://services.tiktokshop.com'
export const API_BASE = process.env.TIKTOK_SHOP_API_BASE || 'https://open-api.tiktokglobalshop.com'

const nowSeconds = () => Math.floor(Date.now() / 1000)

/**
 * 令牌过期时间解析（官方两种形态都见过）：
 *   - 相对秒数（如 86400）→ 换算成 now + seconds
 *   - 绝对时间戳（秒或毫秒，如 1796180401 或 1796180401574）→ 直接用
 */
export function parseExpire(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return 0
  if (number > 1e12) return number // 毫秒时间戳
  if (number > 1e9) return number * 1000 // 秒时间戳
  return Date.now() + number * 1000 // 相对秒数
}

/** 生成商家授权链接：新版用 service_id，旧版用 app_key */
export function buildAuthorizeUrl({ appKey = '', serviceId = '', redirectUri = '', state }) {
  const randomState = state || crypto.randomBytes(8).toString('hex')
  if (serviceId) {
    const params = new URLSearchParams({ service_id: String(serviceId), state: randomState })
    return { url: `${SERVICES_BASE}/open/authorize?${params.toString()}`, state: randomState }
  }
  const params = new URLSearchParams({ app_key: String(appKey), state: randomState })
  if (redirectUri) params.set('redirect_uri', redirectUri)
  return { url: `${AUTH_BASE}/oauth/authorize?${params.toString()}`, state: randomState }
}

/**
 * Webhook 验签：官方规则是 HMAC-SHA256(app_key + requestBody, app_secret)，放在 Authorization 头。
 * 兼容几种常见写法（带 Bearer 前缀、hex/base64）。
 */
export function verifyWebhookSignature({ appKey, appSecret, rawBody, header }) {
  if (!appSecret) return false
  const received = String(header || '').trim().replace(/^Bearer\s+/i, '')
  if (!received) return false
  const base = `${appKey || ''}${rawBody || ''}`
  const hex = crypto.createHmac('sha256', appSecret).update(base).digest('hex')
  const b64 = crypto.createHmac('sha256', appSecret).update(base).digest('base64')
  const safeEqual = (left, right) => {
    const a = Buffer.from(String(left))
    const b = Buffer.from(String(right))
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  return safeEqual(hex, received) || safeEqual(b64, received)
}

export function createShopService({ config = {}, store, log = () => {} }) {
  const appKey = config.appKey || ''
  const appSecret = config.appSecret || ''
  const serviceId = config.serviceId || ''
  const redirectUri = config.redirectUri || ''

  const proxy = () => parseProxy(resolveProxy(config.proxySetting || 'auto').proxy)

  const requireCreds = () => {
    if (!appKey || !appSecret) {
      throw new Error('缺少应用凭证：请设置 TIKTOK_SHOP_APP_KEY / TIKTOK_SHOP_APP_SECRET')
    }
  }

  const status = () => ({
    configured: Boolean(appKey && appSecret),
    appKey: appKey ? `${appKey.slice(0, 6)}…${appKey.slice(-4)}` : '',
    serviceId: serviceId || '',
    redirectUri: redirectUri || '',
    shops: store.listShops().map((shop) => ({
      shopCipher: shop.shopCipher,
      sellerName: shop.sellerName,
      shopId: shop.shopId,
      status: shop.status,
      accessExpireAt: shop.accessExpireAt ? new Date(shop.accessExpireAt).toISOString() : null,
      lastPollAt: shop.lastPollAt ? new Date(shop.lastPollAt).toISOString() : null,
      lastError: shop.lastError || '',
    })),
  })

  const authorizeUrl = (state) => buildAuthorizeUrl({ appKey, serviceId, redirectUri, state })

  /** 用回调里的 auth_code 换令牌并落库 */
  async function exchangeCode(authCode) {
    requireCreds()
    const url = `${AUTH_BASE}/api/v2/token/get?app_key=${encodeURIComponent(appKey)}&app_secret=${encodeURIComponent(appSecret)}&auth_code=${encodeURIComponent(authCode)}&grant_type=authorized_code`
    const response = await httpRequest(url, { method: 'GET', proxy: proxy(), timeoutMs: 30_000 })
    const data = JSON.parse(response.text)
    if (data.code !== 0) throw new Error(`授权失败 code=${data.code}: ${data.message || ''}`)
    const payload = data.data || {}
    return store.upsertShop({
      shopCipher: payload.shop_cipher || '',
      shopId: payload.shop_id || '',
      sellerName: payload.seller_name || '',
      region: payload.region || '',
      accessToken: payload.access_token || '',
      accessExpireAt: parseExpire(payload.access_token_expire_in),
      refreshToken: payload.refresh_token || '',
      refreshExpireAt: parseExpire(payload.refresh_token_expire_in),
      authorizedAt: new Date().toISOString(),
    })
  }

  async function refreshShop(shop) {
    requireCreds()
    if (!shop || !shop.refreshToken) throw new Error('该店铺没有 refresh_token，需要重新授权')
    const url = `${AUTH_BASE}/api/v2/token/refresh?app_key=${encodeURIComponent(appKey)}&app_secret=${encodeURIComponent(appSecret)}&refresh_token=${encodeURIComponent(shop.refreshToken)}&grant_type=refresh_token`
    const response = await httpRequest(url, { method: 'GET', proxy: proxy(), timeoutMs: 30_000 })
    const data = JSON.parse(response.text)
    if (data.code !== 0) throw new Error(`刷新令牌失败 code=${data.code}: ${data.message || ''}`)
    const payload = data.data || {}
    return store.upsertShop({
      ...shop,
      accessToken: payload.access_token || shop.accessToken,
      accessExpireAt: parseExpire(payload.access_token_expire_in) || shop.accessExpireAt,
      refreshToken: payload.refresh_token || shop.refreshToken,
      refreshExpireAt: parseExpire(payload.refresh_token_expire_in) || shop.refreshExpireAt,
    })
  }

  async function tokenFor(shop) {
    if (!shop || !shop.accessToken) throw new Error('店铺未授权')
    if (shop.accessExpireAt && Date.now() > shop.accessExpireAt - 120_000) {
      const next = await refreshShop(shop)
      return next.accessToken
    }
    return shop.accessToken
  }

  /** 带签名的通用请求（按店铺令牌） */
  async function request(shop, apiPath, { method = 'GET', query = {}, body = null, shopScoped = true, tokenInQuery = false } = {}) {
    requireCreds()
    const token = await tokenFor(shop)
    const params = { app_key: appKey, timestamp: nowSeconds(), ...query }
    // 少数老接口（如 /api/products/upload_files）要求 access_token 走 query 而不是 header
    if (tokenInQuery) params.access_token = token
    if (shopScoped && shop.shopCipher) params.shop_cipher = shop.shopCipher
    const bodyText = body ? JSON.stringify(body) : ''
    const sign = signRequest({ path: apiPath, params, body: bodyText, appSecret })
    const search = new URLSearchParams({ ...params, sign })
    const headers = {
      'x-tts-access-token': token,
      'x-app-key': appKey,
      'x-ts': String(params.timestamp),
      'x-sign': sign,
      'content-type': 'application/json',
    }
    if (shopScoped && shop.shopCipher) headers['x-shop-cipher'] = shop.shopCipher
    const url = `${API_BASE}${apiPath}?${search.toString()}`
    const response = await httpRequest(url, { method, headers, body: bodyText || undefined, proxy: proxy(), timeoutMs: 60_000 })
    const data = JSON.parse(response.text)
    if (data.code !== 0) {
      throw new Error(`Shop API ${method} ${apiPath} code=${data.code}: ${data.message || ''}`)
    }
    return data
  }

  /** 拉一次已授权店铺列表（用于校验令牌是否可用） */
  async function fetchAuthorizedShops(shop) {
    return request(shop, '/authorization/202309/shops', { shopScoped: false })
  }

  /**
   * 用当前令牌拉店铺列表，把 shop_cipher / shop_id / 店铺名补进库。
   * 新版 Partner Center 的 token 响应里不再包含 shop_cipher，必须走这一步。
   */
  async function syncAuthorizedShops(shop) {
    const response = await fetchAuthorizedShops(shop)
    const list = response?.data?.shops || response?.data?.list || []
    const saved = []
    for (const item of list) {
      const cipher = String(item.cipher || item.shop_cipher || '')
      if (!cipher) continue
      saved.push(store.upsertShop({
        shopCipher: cipher,
        shopId: String(item.id || item.shop_id || ''),
        sellerName: String(item.name || item.shop_name || shop.sellerName || ''),
        region: String(item.region || shop.region || ''),
        accessToken: shop.accessToken,
        accessExpireAt: shop.accessExpireAt,
        refreshToken: shop.refreshToken,
        refreshExpireAt: shop.refreshExpireAt,
        authorizedAt: shop.authorizedAt || new Date().toISOString(),
      }))
    }
    // 老的「没有 cipher」的占位行删掉
    if (shop.shopCipher === '' && saved.length) store.deleteShop('')
    return saved
  }

  return {
    config: { appKey, serviceId, redirectUri },
    status,
    authorizeUrl,
    exchangeCode,
    refreshShop,
    request,
    fetchAuthorizedShops,
    syncAuthorizedShops,
    verifyWebhookSignature: (args) => verifyWebhookSignature(args),
    log,
  }
}
