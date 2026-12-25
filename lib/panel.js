/**
 * Glue between the plugin's MCP session and the dashboard + monitor stack:
 * data providers for the panel, persisted thresholds, scan scheduling, and
 * Feishu notification dispatch.
 */
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { AlertStore, formatFindings, normalizeRules, scanStore, sendFeishu } from './monitor.js'
import { startDashboard } from './dashboard.js'
import { createBoard } from './board.js'
import { createProducts } from './products.js'
import { createCreators } from './creators.js'
import { createBoosts } from './boosts.js'
import { aggregateSkuSales } from './sku-sales.js'
import { openStore as openShopStore } from './shop-store.js'
import { createShopService } from './shop-multi.js'
import { openVideoStore, zonedTimeToEpoch } from './video-tasks.js'
import { createVideoWatch } from './video-watch.js'
import { openSellerLogin, checkSellerLogin, scrapeSellerReturns, scrapeSellerOrders } from './seller-center.js'
import { runVideoTask } from './video-publish.js'
import { bucketOrders, summarizeOrders, shouldInclude, classifyOrder, convertAmount, orderAmount, orderCurrency, DEFAULT_RATES, orderStatusLabel, normalizeStatus } from './order-analyze.js'
import { generateDemoOrders } from './order-demo.js'
import { createOrderImport } from './order-import.js'
import { clearAuth } from './store.js'
import { createReturnImport } from './return-import.js'
import { createProfitStore } from './profit-store.js'
import { createProfitImport, DEFAULT_REPORT_DIR } from './profit-import.js'
import { createShopAuth } from './shop-auth.js'

const CONFIG_FILE = 'monitor-config.json'
const DAY_MS = 86_400_000
const pad = (n) => String(n).padStart(2, '0')
const formatDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/**
 * Load the small mutable config the dashboard writes (thresholds / webhook /
 * interval / watched accounts). Plugin config stays the fallback.
 * @param {string} dataDir
 * @param {{ rules: object, monitorIntervalMinutes: number, feishuWebhook: string, watchAll?: boolean, watchAccounts?: string[] }} defaults
 */
export function loadPanelConfig(dataDir, defaults) {
  let stored = {}
  try {
    stored = JSON.parse(fs.readFileSync(path.join(dataDir, CONFIG_FILE), 'utf8'))
  } catch { /* first run */ }
  const watchAll = typeof stored.watchAll === 'boolean' ? stored.watchAll : defaults.watchAll !== false
  const watchAccounts = Array.isArray(stored.watchAccounts)
    ? stored.watchAccounts.map(String).filter(Boolean)
    : Array.isArray(defaults.watchAccounts) ? defaults.watchAccounts.map(String) : []
  return {
    rules: normalizeRules({ ...defaults.rules, ...(stored.rules || {}) }),
    monitorIntervalMinutes: Number(stored.monitorIntervalMinutes) > 0 ? Number(stored.monitorIntervalMinutes) : defaults.monitorIntervalMinutes,
    feishuWebhook: typeof stored.feishuWebhook === 'string' ? stored.feishuWebhook : defaults.feishuWebhook,
    watchAll,
    watchAccounts,
    creativeSpendThreshold: Number(stored.creativeSpendThreshold) > 0 ? Number(stored.creativeSpendThreshold) : (defaults.creativeSpendThreshold || 5),
    boardSpeedThreshold: Number(stored.boardSpeedThreshold) > 0 ? Number(stored.boardSpeedThreshold) : (defaults.boardSpeedThreshold || 40),
    boardStallMinutes: Number(stored.boardStallMinutes) > 0 ? Number(stored.boardStallMinutes) : (defaults.boardStallMinutes || 120),
  }
}

/**
 * @param {string} dataDir
 * @param {object} config
 */
export function savePanelConfig(dataDir, config) {
  try {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dataDir, CONFIG_FILE), JSON.stringify(config, null, 2))
  } catch { /* best effort */ }
  return config
}

/**
 * Minimal product_id → {sku, name} lookup from the sku-map cache + overrides.
 * @param {string} dataDir
 */
export function loadProductLookup(dataDir) {
  const map = new Map()
  const readCsv = (file) => {
    try {
      const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
      const header = (lines[0] || '').split(',').map((cell) => cell.replace(/^"|"$/g, '').trim().toLowerCase())
      const productIndex = header.indexOf('product_id')
      const skuIndex = header.indexOf('seller_sku')
      const nameIndex = header.indexOf('product_name')
      if (productIndex < 0) return
      for (const line of lines.slice(1)) {
        const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((cell) => cell.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()) || []
        const productId = cells[productIndex]
        if (!productId) continue
        map.set(productId, { sku: skuIndex >= 0 ? cells[skuIndex] || '' : '', name: nameIndex >= 0 ? cells[nameIndex] || '' : '' })
      }
    } catch { /* ignore */ }
  }
  const cacheDir = path.join(dataDir, 'sku-map-cache')
  try {
    for (const name of fs.readdirSync(cacheDir)) {
      if (name.toLowerCase().endsWith('.csv')) readCsv(path.join(cacheDir, name))
    }
  } catch { /* no cache */ }
  readCsv(path.join(dataDir, 'sku-overrides.csv'))
  return (productId) => map.get(String(productId)) || { sku: '', name: '' }
}

/**
 * Build the dashboard/monitor runtime.
 *
 * @param {object} options
 * @param {object} options.settings normalized plugin config
 * @param {(name: string, params: Record<string, unknown>) => Promise<any>} options.callTool
 * @param {(reason: string) => void} [options.log]
 * @param {(status: {authorized: boolean, mode: string}) => {authorized: boolean, mode: string, resource: string}} [options.getStatus]
 */
export function createPanel({ settings, callTool: rawCallTool, log = () => {}, startLogin: injectedStartLogin = null, disconnect: injectedDisconnect = null, getStatus = () => ({ authorized: false, mode: settings.mode, resource: settings.resourceUrl }) }) {
  const dataDir = settings.dataDir
  const alertStore = new AlertStore(dataDir)
  // 视频监控：读 TikTok 公开页面里的播放/点赞/评论计数（官方 API 不提供自然流量数据）
  const videoWatch = createVideoWatch({ dataDir, log, proxy: settings.proxy && settings.proxy !== 'auto' ? settings.proxy : 'http://127.0.0.1:7890' })
  let videoTimer = null
  function startVideoWatchTimer(intervalMs = 300000) {
    if (videoTimer) return
    videoTimer = setInterval(() => {
      videoWatch.refresh().catch((error) => log('[video-watch] 定时刷新失败：' + error.message))
    }, Math.max(60000, Number(intervalMs) || 300000))
    if (videoTimer.unref) videoTimer.unref()
  }
  // 启动即开始每 5 分钟采集（没有视频时是空操作）
  startVideoWatchTimer()
  let productLookup = loadProductLookup(dataDir)

  /**
   * Wrap the MCP call with a small retry: the proxy/TikTok occasionally drops
   * the TLS handshake or returns transient 5xxxx codes during a scan.
   * @param {string} name
   * @param {Record<string, unknown>} params
   */
  async function callTool(name, params) {
    let lastError
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await rawCallTool(name, params)
      } catch (error) {
        lastError = error
        const message = String(error?.message || error)
        const rateLimited = /rate|limit|429|too many|quota/i.test(message)
        const retryable = rateLimited || /socket|ECONN|ECONNRESET|TLS|network|timeout|timed out|超时|connection_closed|响应头|\b5\d{4}\b|52404|51010|internal/i.test(message)
        if (!retryable || attempt === 2) throw error
        const delay = rateLimited ? 2500 * (attempt + 1) : 700 * (attempt + 1)
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
    throw lastError
  }
  let config = loadPanelConfig(dataDir, {
    rules: settings.rules,
    monitorIntervalMinutes: settings.monitorIntervalMinutes,
    feishuWebhook: settings.feishuWebhook,
    watchAll: true,
    watchAccounts: [],
  })
  let dashboard = null
  let timer = null
  let lastScan = { at: null, fresh: 0, resolved: 0, scannedStores: 0, errors: [] }
  // 盯盘看板（模块化：账户/广告组/多条素材）
  const products = createProducts({ dataDir, log })

  // 达人映射（item_id → 达人昵称）；先返回缓存，缺数据时后台构建
  const creators = createCreators({ dataDir, callTool, listAccounts, log })

  // ---------------------------------------------------------------- 广告授权
  /** 授权状态 + 所有已授权广告户 + 商务中心列表 */
  async function getAdsAuth() {
    const result = { status: {}, advertisers: [], bcs: [], error: '', bcError: '' }
    try {
      result.status = typeof getStatus === 'function' ? await getStatus() : {}
    } catch (error) {
      result.error = error.message
    }
    try {
      const list = await rawCallTool('auth_advertiser_get', {})
      result.advertisers = list?.data?.list || []
    } catch (error) {
      result.error = result.error || error.message
    }
    if (result.advertisers.length) {
      try {
        const ids = result.advertisers.map((item) => item.advertiser_id).filter(Boolean)
        const info = await rawCallTool('advertiser_info_get', { advertiser_ids: ids })
        const byId = new Map((info?.data?.list || []).map((item) => [String(item.advertiser_id), item]))
        result.advertisers = result.advertisers.map((item) => ({ ...item, ...(byId.get(String(item.advertiser_id)) || {}) }))
      } catch { /* 详情失败不影响列表 */ }
    }
    try {
      const bc = await rawCallTool('bc_get', {})
      result.bcs = (bc?.data?.list || []).map((item) => ({
        ...(item.bc_info || {}),
        userRole: item.user_role || '',
        financeRole: item.ext_user_role?.finance_role || '',
      }))
    } catch (error) {
      result.bcError = error.message
    }

    // BC 里的全部广告户（含未授权给本应用的），用于「看到所有广告户」
    const authorizedIds = new Set(result.advertisers.map((item) => String(item.advertiser_id)))
    const byAssetId = new Map()
    for (const item of result.advertisers) {
      byAssetId.set(String(item.advertiser_id), { ...item, authorized: true, bcNames: [] })
    }
    for (const bc of result.bcs) {
      if (!bc.bc_id) continue
      try {
        const assets = await rawCallTool('bc_asset_get', {
          bc_id: String(bc.bc_id),
          asset_type: 'ADVERTISER',
          page: 1,
          page_size: 50,
        })
        for (const asset of assets?.data?.list || []) {
          const id = String(asset.asset_id || '')
          if (!id) continue
          const existing = byAssetId.get(id)
          if (existing) {
            existing.bcNames = [...new Set([...(existing.bcNames || []), bc.name])]
            existing.bcRole = existing.bcRole || asset.advertiser_role || ''
          } else {
            byAssetId.set(id, {
              advertiser_id: id,
              advertiser_name: asset.asset_name || '',
              status: '',
              authorized: authorizedIds.has(id),
              bcNames: [bc.name],
              bcRole: asset.advertiser_role || '',
              currency: '',
              display_timezone: '',
            })
          }
        }
      } catch { /* 某个 BC 没权限就跳过 */ }
    }
    result.allAdvertisers = [...byAssetId.values()].map((item) => ({
      ...item,
      authorized: authorizedIds.has(String(item.advertiser_id)),
    }))
    return result
  }

  // ---------------------------------------------------------------- 店铺（TikTok Shop Open API）
  // 凭证放在 tiktok-shop 数据目录的 app.json；没配置就整体降级为「未配置」。
  const shopDataDir = process.env.TIKTOK_SHOP_DATA_DIR
    || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh', 'plugin-data', 'tiktok-shop')
  let shopStore = null
  let shopService = null
  try {
    const appConfig = JSON.parse(fs.readFileSync(path.join(shopDataDir, 'app.json'), 'utf8'))
    if (appConfig.app_key && appConfig.app_secret) {
      shopStore = openShopStore(shopDataDir)
      shopService = createShopService({
        config: { appKey: appConfig.app_key, appSecret: appConfig.app_secret, serviceId: appConfig.service_id || '' },
        store: shopStore,
        log,
      })
    }
  } catch { /* 没有 app.json 就走降级分支 */ }

  /** 店铺列表 / 令牌状态 */
  function getShopStatus() {
    if (!shopService || !shopStore) {
      return { configured: false, shops: [], hint: '未配置店铺应用凭证（tiktok-shop/app.json）' }
    }
    const shops = shopStore.listShops()
    return {
      configured: true,
      shops: shops.map((shop) => ({
        sellerName: shop.sellerName,
        shopId: shop.shopId,
        shopCipher: shop.shopCipher,
        accessExpireAt: shop.accessExpireAt ? new Date(shop.accessExpireAt).toISOString() : null,
        lastError: shop.lastError || '',
      })),
      hint: shops.length ? '' : '还没有授权店铺：用 tools/shop-server.mjs 生成授权链接',
    }
  }

  const firstShop = () => {
    if (!shopStore) throw new Error('店铺模块未配置')
    const shop = shopStore.listShops()[0]
    if (!shop) throw new Error('还没有授权店铺')
    return shop
  }

    // ---------------------------------------------------------------- 素材数据：GMV Max 消耗时间序列
  let spendSeriesCache = new Map()
  /**
   * GMV Max 消耗按时间聚合。
   * GMV Max 报表只提供「广告户/店铺/计划」维度，无法按具体视频拆分，
   * 所以这里给出的是账户整体消耗曲线，用来和素材播放曲线做时间上的对照。
   */
  async function getAdSpendSeries({ range = 'day', days = 7 } = {}) {
    const mode = range === 'hour' ? 'hour' : 'day'
    const cacheKey = mode + ':' + days
    const cached = spendSeriesCache.get(cacheKey)
    if (cached && Date.now() - cached.at < 300000) return cached.value
    const targets = await listTargets()
    const byAdvertiser = new Map()
    for (const target of targets) {
      if (!byAdvertiser.has(target.advertiserId)) byAdvertiser.set(target.advertiserId, new Set())
      byAdvertiser.get(target.advertiserId).add(target.storeId)
    }
    const now = new Date()
    const pad = (value) => String(value).padStart(2, '0')
    const todayLocal = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
    const startDay = mode === 'hour' ? todayLocal : (() => {
      const base = new Date(todayLocal + 'T00:00:00Z')
      base.setUTCDate(base.getUTCDate() - Math.max(1, Math.min(30, Number(days) || 7)) + 1)
      return base.toISOString().slice(0, 10)
    })()
    const buckets = new Map()
    const failures = []
    let total = 0
    for (const [advertiserId, storeSet] of byAdvertiser) {
      try {
        const response = await rawCallTool('gmv_max_report_get', {
          advertiser_id: advertiserId,
          store_ids: Array.from(storeSet),
          start_date: startDay,
          end_date: todayLocal,
          metrics: ['cost', 'orders'],
          dimensions: ['advertiser_id', mode === 'hour' ? 'stat_time_hour' : 'stat_time_day'],
          page_size: 200,
        })
        for (const row of response?.data?.list || []) {
          const stamp = mode === 'hour' ? row.dimensions?.stat_time_hour : row.dimensions?.stat_time_day
          if (!stamp) continue
          const key = mode === 'hour' ? String(stamp).slice(11, 16) : String(stamp).slice(0, 10)
          const cost = Number(row.metrics?.cost) || 0
          const orders = Number(row.metrics?.orders) || 0
          const previous = buckets.get(key) || { cost: 0, orders: 0 }
          buckets.set(key, { cost: previous.cost + cost, orders: previous.orders + orders })
          total += cost
        }
      } catch (error) {
        failures.push(String(error.message || error).slice(0, 120))
      }
    }
    if (!buckets.size && failures.length) {
      // 空结果可能是网络抖动，重试一次
      try {
        const [advertiserId, storeSet] = Array.from(byAdvertiser.entries())[0] || []
        if (advertiserId) {
          const retry = await rawCallTool('gmv_max_report_get', {
            advertiser_id: advertiserId,
            store_ids: Array.from(storeSet),
            start_date: startDay,
            end_date: todayLocal,
            metrics: ['cost', 'orders'],
            dimensions: ['advertiser_id', mode === 'hour' ? 'stat_time_hour' : 'stat_time_day'],
            page_size: 200,
          })
          for (const row of retry?.data?.list || []) {
            const stamp = mode === 'hour' ? row.dimensions?.stat_time_hour : row.dimensions?.stat_time_day
            if (!stamp) continue
            const key = mode === 'hour' ? String(stamp).slice(11, 16) : String(stamp).slice(0, 10)
            const previous = buckets.get(key) || { cost: 0, orders: 0 }
            buckets.set(key, { cost: previous.cost + (Number(row.metrics?.cost) || 0), orders: previous.orders + (Number(row.metrics?.orders) || 0) })
            total += Number(row.metrics?.cost) || 0
          }
        }
      } catch { /* ignore */ }
    }
    const points = Array.from(buckets.entries())
      .map(([key, value]) => ({ label: key, cost: Number(value.cost.toFixed(2)), orders: value.orders }))
      .sort((left, right) => (left.label < right.label ? -1 : 1))
    const value = { range: mode, points, total: Number(total.toFixed(2)), currency: 'USD', startDay, endDay: todayLocal, failures: failures.slice(0, 3) }
    spendSeriesCache.set(cacheKey, { at: Date.now(), value })
    if (spendSeriesCache.size > 6) spendSeriesCache.delete(spendSeriesCache.keys().next().value)
    return value
  }

  // ---------------------------------------------------------------- 客服（TikTok Shop Customer Service API）
  /** 消息 content 是 JSON 字符串，取出可读文本 */
  function parseCsContent(raw) {
    const text = String(raw || '')
    if (!text) return { text: '', type: 'TEXT' }
    let parsed = null
    try { parsed = JSON.parse(text) } catch { return { text, type: 'TEXT' } }
    const inner = parsed?.content ?? parsed?.text ?? ''
    const type = String(parsed?.type || 'TEXT').toUpperCase()
    if (String(inner || '').trim()) return { text: String(inner), type }
    // 纯文本但没有内容 → 交给上层决定（系统消息给「系统消息」，其余给占位）
    if (type === 'TEXT') return { text: '', type }
    const labelMap = { IMAGE: '[图片]', EMOJI: '[表情]', VIDEO: '[视频]', PRODUCT: '[商品卡]', ORDER: '[订单卡]', FILE: '[文件]', OTHER: '[系统消息]' }
    return { text: labelMap[type] || ('[' + (type || '未知消息') + ']'), type }
  }

  // TikTok Shop 客服消息里的发送方角色：
  //   CUSTOMER_SERVICE / SHOP / ROBOT → 我方；BUYER → 买家；SYSTEM → 系统提示
  const CS_OUR_ROLES = new Set(['CUSTOMER_SERVICE', 'SHOP', 'ROBOT', 'SELLER'])
  function normalizeCsMessage(message) {
    const parsed = parseCsContent(message?.content)
    const senderRole = String(message?.sender?.role || '').toUpperCase()
    const isSystem = senderRole === 'SYSTEM' || String(message?.type || '').toUpperCase() === 'SYSTEM'
    let text = parsed.text
    if (isSystem && !String(text || '').trim()) text = '系统消息'
    if (!isSystem && !String(text || '').trim()) text = '（空消息，可能是图片或表情）'
    // TikTok 对富媒体/卡片类消息只在 content 里给「请到商家中心查看」的占位符，API 拿不到原内容
    const limited = /商家中心查看|seller center of TikTok shop/i.test(String(text || ''))
    return {
      id: String(message?.id || ''),
      createTime: Number(message?.create_time) || 0,
      type: String(message?.type || parsed.type || 'TEXT'),
      text,
      senderRole,
      senderName: String(message?.sender?.nickname || ''),
      senderAvatar: String(message?.sender?.avatar || ''),
      outgoing: !isSystem && CS_OUR_ROLES.has(senderRole),
      system: isSystem,
      limited,
    }
  }

  /** 客服会话列表（含买家信息），支持翻页（官方上限每页 20） */
  async function getCsConversations({ pageSize = 20, pageToken = '' } = {}) {
    const shop = firstShop()
    const response = await shopService.request(shop, '/customer_service/202309/conversations', {
      query: {
        page_size: Math.min(20, Math.max(1, Number(pageSize) || 20)),
        ...(pageToken ? { page_token: String(pageToken) } : {}),
      },
    })
    const list = response?.data?.conversations || []
    const conversations = list.map((item) => {
      const participants = item.participants || []
      const buyer = participants.find((p) => String(p.role).toUpperCase() === 'BUYER') || null
      return {
        id: String(item.id || ''),
        createTime: Number(item.create_time) || 0,
        unreadCount: Number(item.unread_count) || 0,
        canSendMessage: Boolean(item.can_send_message),
        latestMessage: item.latest_message ? normalizeCsMessage(item.latest_message) : null,
        buyer: buyer ? {
          nickname: String(buyer.nickname || ''),
          avatar: String(buyer.avatar || ''),
          userId: String(buyer.user_id || ''),
          imUserId: String(buyer.im_user_id || ''),
        } : null,
      }
    })
    conversations.sort((left, right) => (right.latestMessage?.createTime || right.createTime) - (left.latestMessage?.createTime || left.createTime))
    const unreadConversations = conversations.filter((item) => item.unreadCount > 0).length
    return {
      conversations,
      nextPageToken: response?.data?.next_page_token || '',
      stats: {
        total: conversations.length,
        unreadTotal: conversations.reduce((sum, item) => sum + item.unreadCount, 0),
        unreadConversations,
      },
    }
  }

  /** 某个会话的消息列表 */
  const csMessagesCache = new Map() // conversationId -> { at, messages }
  /**
   * 拉取某个会话的全部消息。
   * 官方每页上限 10 条，next_page_token 往更早的方向翻，需要逐页跟进才能拿到完整聊天记录。
   */
  async function getCsMessages({ conversationId, maxPages = 12, force = false, buyerUserId = '' } = {}) {
    const id = String(conversationId || '').trim()
    if (!id) throw new Error('缺少会话 ID')
    const cached = csMessagesCache.get(id)
    if (!force && cached && Date.now() - cached.at < 30000) {
      return { conversationId: id, messages: cached.messages, cached: true, pages: cached.pages }
    }
    const shop = firstShop()
    const collected = []
    const seen = new Set()
    let token = ''
    let pages = 0
    for (let page = 0; page < Math.max(1, Math.min(30, Number(maxPages) || 12)); page += 1) {
      const response = await shopService.request(shop, '/customer_service/202309/conversations/' + encodeURIComponent(id) + '/messages', {
        query: { page_size: 10, locale: 'zh-CN', ...(token ? { page_token: token } : {}) },
      })
      const batch = response?.data?.messages || []
      pages += 1
      for (const message of batch) {
        const key = String(message?.id || '')
        if (key && seen.has(key)) continue
        if (key) seen.add(key)
        collected.push(normalizeCsMessage(message))
      }
      token = response?.data?.next_page_token || ''
      if (!token || batch.length === 0) break
    }
    const messages = collected.sort((left, right) => left.createTime - right.createTime)

    // 给出「内容不可用」的消息补上订单上下文：TikTok 对这些卡片类消息只返回占位符，
    // 但结合该买家在相近时间的订单，能推断出是哪一笔（对客服判断很有用）
    const buyerId = String(buyerUserId || '').trim()
    if (buyerId) {
      try {
        const summary = shopStore.buyerOrders(buyerId, { limit: 20 })
        for (const message of messages) {
          if (!message.limited) continue
          const near = summary.orders.find((order) => Math.abs((order.createTime || 0) - message.createTime) <= 1800)
          if (near) {
            message.orderRef = {
              orderId: near.orderId,
              amount: near.amount,
              currency: near.currency,
              productName: near.productName,
              status: near.status,
            }
          }
        }
      } catch { /* 关联失败不影响消息展示 */ }
    }

    csMessagesCache.set(id, { at: Date.now(), messages, pages })
    if (csMessagesCache.size > 40) csMessagesCache.delete(csMessagesCache.keys().next().value)
    return { conversationId: id, messages, pages, total: messages.length }
  }

  /** 客服页：买家的订单情况 */
  async function getCsBuyer({ userId } = {}) {
    const id = String(userId || '').trim()
    if (!id) return { count: 0, gmv: 0, orders: [] }
    return shopStore.buyerOrders(id, { limit: 5 })
  }

  // ---------------------------------------------------------------- 售后导出表导入（合规路径）
  const returnImport = createReturnImport({ dataDir, log, store: shopStore })

  // ---------------------------------------------------------------- 认证中心（广告 + 店铺）
  const shopAuth = createShopAuth({
    dataDir: shopDataDir,
    store: shopStore,
    log,
    getProxy: () => parsedProxyForBrowser(),
  })

  /** 浏览器用的代理 URL（没有就空） */
  function parsedProxyForBrowser() {
    const raw = String(settings.proxy || '').trim()
    if (!raw) return ''
    if (/^https?:\/\//i.test(raw)) return raw
    return 'http://' + raw
  }

  /** 认证总览：广告 OAuth 状态 + 店铺应用/令牌状态 */
  async function getAuthCenter() {
    const adsStatus = (await getStatus()) || { authorized: false }
    let adsAccounts = 0
    let adsError = ''
    if (adsStatus.authorized) {
      try {
        const result = await callTool('auth_advertiser_get', {})
        adsAccounts = (result.data?.list || []).length
      } catch (error) {
        adsError = String(error.message || error).slice(0, 160)
      }
    }
    return {
      ads: {
        authorized: Boolean(adsStatus.authorized),
        mode: adsStatus.mode || '',
        resource: adsStatus.resource || '',
        accounts: adsAccounts,
        error: adsError,
      },
      shop: shopAuth.status(),
    }
  }

  const saveShopAppConfig = (payload) => shopAuth.saveAppConfig(payload)
  const startShopAuthorize = () => shopAuth.startAuthorize({})
  const getShopAuthStatus = () => shopAuth.status()

  // ---------------------------------------------------------------- 利润日报（SKU × 天 P&L）
  const profitStore = createProfitStore(dataDir)
  const profitImport = createProfitImport({ dataDir, store: profitStore, log })
  const profitReportDir = () => String(settings.profitReportDir || '').trim() || DEFAULT_REPORT_DIR

  const getProfitOverview = ({ from = '', to = '', site = '' } = {}) => profitStore.overview({ from, to, site })

  const scanProfitFolder = () => profitImport.listReportFiles(profitReportDir())

  async function importProfitReport({ path: filePath, auto = false } = {}) {
    if (auto || !filePath) {
      return profitImport.autoImport(profitReportDir())
    }
    return profitImport.importFile(filePath)
  }

  /** 导入卖家中心导出的售后表，合并客户备注与凭证图片 */
  async function importReturnsExport(base64, meta = {}) {
    const result = await returnImport.importFile(base64, meta)
    return result
  }

  // ---------------------------------------------------------------- 卖家中心（售后凭证）
  const sellerProfileDir = path.join(dataDir, 'seller-profile')
  const sellerProxy = () => (parsedProxyForSeller() || '')

  /** 从 settings 里取出可用的代理 URL（给浏览器用） */
  function parsedProxyForSeller() {
    const raw = String(settings.proxy || '').trim()
    if (/^http:\/\//.test(raw)) return raw
    // 面板默认端口
    return 'http://127.0.0.1:7890'
  }

  /** 打开可见浏览器，让用户登录卖家中心 */
  function openSellerCenterLogin() {
    return openSellerLogin({ profileDir: sellerProfileDir, proxy: sellerProxy(), log })
  }

  function getSellerCenterStatus() {
    return { profileDir: sellerProfileDir, exists: fs.existsSync(sellerProfileDir) }
  }

  /** 抓售后凭证图并写库 */
  async function scrapeSellerReturnEvidence() {
    const result = await scrapeSellerReturns({ profileDir: sellerProfileDir, proxy: sellerProxy(), log })
    let saved = 0
    for (const item of result.items || []) {
      const note = String(item.note || '').trim()
      saved += shopStore.saveReturnEvidence(item.orderId, item.images, note)
    }
    log('[seller] 凭证图写入 ' + saved + ' 个订单')
    return { ...result, saved }
  }

  /**
   * 联盟达人订单：/affiliate_seller/202410/orders/search
   * 需要 app 开通 seller.affiliate_collaboration.read 权限（否则 105005）。
   * 返回的 orders 里有 creator_username → 写回 orders.creator_name。
   */
  async function syncAffiliateOrders({ days = 30 } = {}) {
    const shop = firstShop()
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - Math.max(1, Math.min(90, Number(days) || 30)) * 86400
    let token = ''
    let scanned = 0
    let applied = 0
    for (let page = 0; page < 50; page += 1) {
      const response = await shopService.request(shop, '/affiliate_seller/202410/orders/search', {
        method: 'POST',
        query: { page_size: 100, ...(token ? { page_token: token } : {}) },
        body: { create_time_ge: fromSec, create_time_lt: nowSec },
      })
      const list = response?.data?.orders || []
      scanned += list.length
      for (const item of list) {
        const orderId = String(item.order_id || item.orderId || item.id || '')
        const creator = String(
          item.creator_username || item.creator_name ||
          (item.creator && (item.creator.username || item.creator.nickname)) || '',
        )
        if (!orderId || !creator) continue
        applied += shopStore.setOrderAttribution(orderId, { creatorName: creator })
      }
      token = response?.data?.next_page_token || ''
      if (!token || !list.length) break
    }
    log('[affiliate] 扫描联盟订单 ' + scanned + ' 条，写入达人名 ' + applied + ' 单')
    return { scanned, applied }
  }

  /** 抓卖家中心订单列表的「佣金收款人（达人名）/ 视频或直播来源」并写入订单 */
  async function scrapeSellerOrderCreators() {
    const result = await scrapeSellerOrders({ profileDir: sellerProfileDir, proxy: sellerProxy(), log })
    let saved = 0
    let creators = 0
    let contentTypes = 0
    for (const item of result.items || []) {
      if (!item.creator && !item.contentType) continue
      const changed = shopStore.setOrderAttribution(item.orderId, {
        creatorName: item.creator || '',
        contentType: item.contentType || '',
      })
      if (changed) saved += 1
      if (item.creator) creators += 1
      if (item.contentType) contentTypes += 1
    }
    log('[seller] 达人名写入 ' + creators + ' 单，来源写入 ' + contentTypes + ' 单，更新 ' + saved + ' 单')
    return { ...result, saved, creators, contentTypes }
  }

  // ---------------------------------------------------------------- 售后（退换货）
  /**
   * 同步退换货单到本地。
   * 官方上限每页 50，且不支持按 order_id 过滤，只能按时间窗翻页。
   */
  async function syncReturns({ days = 60, maxPages = 40 } = {}) {
    const shop = firstShop()
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - Math.max(1, Math.min(365, Number(days) || 60)) * 86400
    let token = ''
    let synced = 0
    let scanned = 0
    for (let page = 0; page < maxPages; page += 1) {
      const response = await shopService.request(shop, '/return_refund/202309/returns/search', {
        method: 'POST',
        query: { page_size: 50, ...(token ? { page_token: token } : {}) },
        body: { page_size: 50 },
      })
      const list = response?.data?.return_orders || []
      scanned += list.length
      const mapped = list.map((item) => {
        const line = (item.return_line_items || [])[0] || {}
        const refund = item.refund_amount || {}
        const action = Array.isArray(item.seller_next_action_response) ? item.seller_next_action_response[0] : null
        return {
          returnId: String(item.return_id || ''),
          orderId: String(item.order_id || ''),
          status: String(item.return_status || ''),
          returnType: String(item.return_type || ''),
          reason: String(item.return_reason || ''),
          reasonText: String(item.return_reason_text || ''),
          refundTotal: Number(refund.refund_total) || 0,
          currency: String(refund.currency || 'GBP'),
          createTime: Number(item.create_time) || 0,
          updateTime: Number(item.update_time) || 0,
          trackingNumber: String(item.return_tracking_number || ''),
          shippingProvider: String(item.return_provider_name || ''),
          handoverMethod: String(item.handover_method || ''),
          sku: String(line.seller_sku || ''),
          productName: String(line.product_name || ''),
          productImage: String((line.product_image && line.product_image.url) || ''),
          sellerAction: action ? JSON.stringify(action) : '',
        }
      })
      if (mapped.length) synced += shopStore.upsertReturns(mapped)
      token = response?.data?.next_page_token || ''
      // 已经翻到早于时间窗的就停
      const oldest = list.reduce((min, item) => Math.min(min, Number(item.create_time) || min), Number.MAX_SAFE_INTEGER)
      if (!token || !list.length || oldest < fromSec) break
    }
    log('[returns] 同步 ' + synced + ' 条（扫描 ' + scanned + '）')
    return { synced, scanned }
  }

  async function getReturns({ status = '', search = '', days = 60, force = false } = {}) {
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - Math.max(1, Math.min(365, Number(days) || 60)) * 86400
    const local = shopStore.countReturns()
    if (force || local === 0) {
      try { await syncReturns({ days }) } catch (error) { log('[returns] 同步失败：' + error.message) }
    }
    const list = shopStore.listReturns({ status, search, fromSec, limit: 800 })
    const statusCounts = {}
    for (const item of shopStore.listReturns({ fromSec, limit: 2000 })) {
      statusCounts[item.status] = (statusCounts[item.status] || 0) + 1
    }
    const totalRefund = list.reduce((sum, item) => sum + (Number(item.refundTotal) || 0), 0)
    return {
      returns: list,
      total: list.length,
      statusCounts,
      totalRefund: Number(totalRefund.toFixed(2)),
      localCount: shopStore.countReturns(),
    }
  }

  /** 把售后单导出成 CSV 文本（Excel 可直接打开，带 BOM） */
  function exportReturnsCsv({ status = '', search = '', days = 60 } = {}) {
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - Math.max(1, Math.min(365, Number(days) || 60)) * 86400
    const list = shopStore.listReturns({ status, search, fromSec, limit: 2000 })
    const escCell = (value) => {
      const text = String(value == null ? '' : value)
      return /[",\n]/.test(text) ? ('"' + text.split('"').join('""') + '"') : text
    }
    const header = ['申请时间', '订单号', '售后单号', '状态', '类型', '原因', '客户备注', '退款金额', '币种',
      '退货物流', '物流单号', '交接方式', 'SKU', '商品名', '凭证图数量', '卖家待办']
    const lines = [header.join(',')]
    for (const item of list) {
      lines.push([
        item.createTime ? new Date(item.createTime * 1000).toLocaleString('zh-CN', { hour12: false }) : '',
        item.orderId, item.returnId, item.status, item.returnType,
        item.reasonText || item.reason || '', item.customerNote || '',
        Number(item.refundTotal) || 0, item.currency || 'GBP',
        item.shippingProvider || '', item.trackingNumber || '', item.handoverMethod || '',
        item.sku || '', item.productName || '',
        (item.evidenceImages || []).length, item.sellerAction || '',
      ].map(escCell).join(','))
    }
    return { csv: lines.join('\r\n'), count: list.length }
  }

  // ---------------------------------------------------------------- 订单数据
  const orderImporter = shopStore
    ? createOrderImport({ dataDir: shopDataDir, log, store: shopStore })
    : null

  /** 导入卖家中心导出的订单表（含达人佣金），实时标记达人/广告 */
  async function importOrderExport(base64, meta) {
    if (!orderImporter) throw new Error('店铺模块未配置')
    const result = await orderImporter.importFile(base64, meta)
    if (result.ok && result.matched) {
      try { await syncFinanceFlags({ maxStatements: 5 }) } catch { /* ignore */ }
    }
    return result
  }

  const orderCache = new Map() // key -> { at, value }
  function cacheGet(key, ttlMs = 45000) {
    const hit = orderCache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.value
    return undefined
  }
  function cacheSet(key, value) {
    orderCache.set(key, { at: Date.now(), value })
    if (orderCache.size > 20) orderCache.delete(orderCache.keys().next().value)
  }

  /** 把 V2 真实订单归一化成演示数据同款结构，前端/统计层统一读取 */
  function normalizeRealOrder(raw) {
    const lineItems = (raw.line_items || []).map((li) => ({
      order_line_id: String(li.id || ''),
      sku_id: String(li.sku_id || ''),
      product_id: String(li.product_id || ''),
      product_name: li.product_name || '',
      seller_sku: li.seller_sku || '',
      sku_name: li.sku_name || '',
      sale_price: Number(li.sale_price) || 0,
      quantity: 1,
      display_status: li.display_status || '',
      sku_image: li.sku_image || '',
      image: li.sku_image || '',
    }))
    return {
      order_id: String(raw.id || ''),
      order_status: normalizeStatus(raw.status),
      create_time: raw.create_time,
      paid_time: raw.paid_time,
      rts_sla_time: Number(raw.rts_sla_time) || 0,
      tts_sla_time: Number(raw.tts_sla_time) || 0,
      delivery_sla_time: Number(raw.delivery_sla_time) || 0,
      collection_due_time: Number(raw.collection_due_time) || 0,
      cancel_order_sla_time: Number(raw.cancel_order_sla_time) || 0,
      update_time: raw.update_time,
      is_sample_order: Boolean(raw.is_sample_order), // is_refundable_sample 与寄样无关，不能混用
      is_affiliate_order: false, // 订单接口无达人字段，后续接归因
      is_ads_order: false, // 订单接口无广告字段，后续接归因
      buyer_uid: String(raw.user_id || raw.buyer_email || ''),
      seller_note: raw.seller_note || '',
      payment_info: { currency: String(raw.payment?.currency || 'GBP'), total_amount: Number(raw.payment?.total_amount) || 0 },
      payment_info_raw: raw.payment || null, // 完整金额明细（原价/商家折扣/平台折扣/运费）
      order_line_list: lineItems,
      cancel_time: raw.cancel_time,
      cancellation_initiator: raw.cancellation_initiator,
      cancel_reason: raw.cancel_reason,
      _order_type: raw.order_type || '',
      _display_status: raw.status || '',
    }
  }

  /** 拉真实订单（V2 /order/202309/orders/search，按 next_page_token 翻页） */
  async function fetchRealOrders({ fromSec, toSec, pageSize = 100, maxPages = 5 }) {
    const shop = firstShop()
    const result = []
    let pageToken = ''
    for (let page = 0; page < maxPages; page += 1) {
      const response = await shopService.request(shop, '/order/202309/orders/search', {
        method: 'POST',
        // page_token 必须放 query（放 body 会被忽略，翻页全是重复）
        query: { page_size: Math.min(100, pageSize), ...(pageToken ? { page_token: pageToken } : {}) },
        body: {
          // V2 用 ge/lt（>= 与 <）做时间窗口，create_time_from/to 会被忽略
          create_time_ge: fromSec,
          create_time_lt: toSec,
        },
      })
      const batch = response?.data?.orders || []
      result.push(...batch.map(normalizeRealOrder))
      pageToken = response?.data?.next_page_token || ''
      if (!pageToken || batch.length < Math.min(100, pageSize)) break
    }
    // 官方升序返回，倒序成最新在前
    return result.reverse()
  }

  /** 把订单全量同步到本地 SQLite（完整翻页，一次约 30~90 秒，后台跑） */
  async function syncOrders({ days = 30 } = {}) {
    if (!shopService || !shopStore || !shopStore.listShops().length) {
      throw new Error('店铺未授权或未配置')
    }
    const shop = firstShop()
    const now = Math.floor(Date.now() / 1000)
    const fromSec = now - days * 86400
    let pageToken = ''
    let synced = 0
    let total = 0
    for (let page = 0; page < 120; page += 1) {
      const response = await shopService.request(shop, '/order/202309/orders/search', {
        method: 'POST',
        query: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) },
        body: { create_time_ge: fromSec, create_time_lt: now },
      })
      const batch = response?.data?.orders || []
      total = Number(response?.data?.total_count) || total
      for (const raw of batch) {
        const normalized = normalizeRealOrder(raw)
        const flags = classifyOrder(normalized)
        shopStore.upsertOrder({
          order_id: normalized.order_id,
          shop_cipher: shop.shopCipher,
          status: normalized._display_status || orderStatusLabel(normalized.order_status),
          status_code: normalized.order_status,
          create_time: normalized.create_time,
          update_time: normalized.update_time,
          amount: orderAmount(normalized),
          currency: orderCurrency(normalized),
          sample: flags.sample,
          cancelled: flags.cancelled,
          affiliate: flags.affiliate,
          ad: flags.ad,
          product_name: (normalized.order_line_list || [])[0]?.product_name || '',
          seller_sku: (normalized.order_line_list || [])[0]?.seller_sku || '',
          buyer: normalized.buyer_uid,
          payment: normalized.payment_info_raw || null,
          image: (normalized.order_line_list || [])[0]?.sku_image || (normalized.order_line_list || [])[0]?.image || '',
          rts_sla_time: normalized.rts_sla_time,
          tts_sla_time: normalized.tts_sla_time,
          delivery_sla_time: normalized.delivery_sla_time,
          collection_due_time: normalized.collection_due_time,
          cancel_order_sla_time: normalized.cancel_order_sla_time,
          paid_time: normalized.paid_time,
        })
        shopStore.saveOrderLines(normalized.order_id, normalized.order_line_list, normalized.create_time)
        synced += 1
      }
      pageToken = response?.data?.next_page_token || ''
      if (!pageToken || batch.length < 100) break
    }
    // 补达人/联盟标记（需要联盟 scope；没有权限就跳过）
    let affiliateMarked = 0
    try {
      const affiliate = await fetchAffiliateOrderIds({ fromSec, toSec: now })
      if (affiliate.available && affiliate.ids.length) affiliateMarked = shopStore.markAffiliateOrders(affiliate.ids)
    } catch { /* ignore */ }
    // 从结算流水解析每单佣金，标记达人/广告（不依赖联盟 scope）
    let financeResult = null
    try { financeResult = await syncFinanceFlags({ maxStatements: 30 }) } catch (error) { log('[finance] 解析失败：' + error.message) }
    log(`订单同步完成：${days} 天 ${synced} 单（官方 total_count=${total}，达人标记 ${affiliateMarked}，佣金标记 ${financeResult?.changed ?? 0}）`)
    return { synced, total, days, affiliateMarked, affiliateAvailable: affiliateScopeAvailable !== false, finance: financeResult }
  }

  /** 订单展示页：按日/周/月/年分桶 + 汇总 + 明细（真实失败则用演示数据） */
  async function getOrderOverview({ granularity = 'day', fromMs, toMs, status } = {}) {
    const now = Date.now()
    const from = Number(fromMs) || now - 7 * 86400000
    const to = Number(toMs) || now
    const result = { demo: true, scopeError: '', granularity, summary: {}, buckets: [], orders: [], rates: DEFAULT_RATES, synced: false }
    const cacheKey = 'overview:' + granularity + ':' + (status || 'all') + ':' + Math.floor(from / 3600000) + ':' + Math.floor(to / 3600000)
    const cached = cacheGet(cacheKey)
    if (cached) return cached
    // 优先读本地订单快照（全量、秒出）
    if (shopStore && shopStore.countOrders({ fromSec: Math.floor(from / 1000), toSec: Math.floor(to / 1000) }) > 0) {
      const rows = shopStore.listOrders({ fromSec: Math.floor(from / 1000), toSec: Math.floor(to / 1000), limit: 100000 })
      result.demo = false
      result.synced = true
      result.orders = rows.map((row) => toCanonicalOrder(row)).reverse()
    } else if (shopService && shopStore && shopStore.listShops().length) {
      // 本地没数据 → 现场拉一页兜底（并提示需要同步）
      try {
        const real = await fetchRealOrders({ fromSec: Math.floor(from / 1000), toSec: Math.floor(to / 1000), pageSize: 100, maxPages: 3 })
        result.demo = false
        result.orders = real
        result.synced = false
      } catch (error) {
        result.scopeError = String(error.message || error)
      }
    }
    if (result.demo) {
      result.orders = generateDemoOrders({ fromMs: from, toMs: to, count: 180 })
    }
    let filtered = result.orders
    if (status && status !== 'all') {
      filtered = filtered.filter((order) => statusOf(order) === status)
    }
    result.summary = summarizeOrders(filtered, DEFAULT_RATES, 'GBP')
    result.buckets = bucketOrders(filtered, granularity)
    result.orders = filtered.slice(0, 60)
    cacheSet(cacheKey, result)
    return result
  }

  /** 实时数据页：过滤 + 汇率换算 + 摘要 */
  let affiliateScopeAvailable = null // null=未探测 true/false
  /** 拉「达人/联盟订单」id 列表（/affiliate_seller/202410/orders/search，需要联盟 scope） */
  async function fetchAffiliateOrderIds({ fromSec, toSec, maxPages = 10 } = {}) {
    if (!shopService || !shopStore || !shopStore.listShops().length) return { available: false }
    // 已经探明没有联盟权限就不再每次重试，省掉一次 2-3 秒的往返
    if (affiliateScopeAvailable === false) return { available: false, reason: 'missing_scope' }
    const shop = firstShop()
    const ids = []
    let pageToken = ''
    try {
      for (let page = 0; page < maxPages; page += 1) {
        const response = await shopService.request(shop, '/affiliate_seller/202410/orders/search', {
          method: 'POST',
          query: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) },
          body: { create_time_ge: fromSec, create_time_lt: toSec },
        })
        const list = response?.data?.orders || response?.data?.order_list || response?.data?.list || []
        for (const item of list) {
          const id = String(item.order_id || item.id || item?.order?.order_id || '')
          if (id) ids.push(id)
        }
        pageToken = response?.data?.next_page_token || ''
        if (!pageToken || list.length < 100) break
      }
      affiliateScopeAvailable = true
      return { available: true, ids }
    } catch (error) {
      const message = String(error.message || error)
      if (/105005|has not been granted|scope/i.test(message)) {
        affiliateScopeAvailable = false
        return { available: false, reason: 'missing_scope' }
      }
      return { available: false, reason: message }
    }
  }

  /**
   * 从「结算流水」解析每单佣金，标记达人订单 / 广告订单。
   *
   * 依据（实测确认）：
   *  - fee.affiliate_commission_amount ≠ 0        → 达人订单（联盟佣金）
   *  - fee.affiliate_ads_commission_amount ≠ 0    → 达人 + 广告（广告带来的达人佣金）
   *  - fee.gmv_max_ad_fee_amount ≠ 0              → 广告订单（GMV Max 广告费）
   */
  async function syncFinanceFlags({ maxStatements = 30 } = {}) {
    if (!shopService || !shopStore || !shopStore.listShops().length) return { skipped: true }
    const shop = firstShop()
    // 1) 结算单列表
    const statements = []
    let statementToken = ''
    for (let page = 0; page < 5; page += 1) {
      const response = await shopService.request(shop, '/finance/202309/statements', {
        query: { page_size: 50, sort_field: 'statement_time', sort_order: 'DESC', ...(statementToken ? { page_token: statementToken } : {}) },
      })
      const list = response?.data?.statements || []
      statements.push(...list)
      statementToken = response?.data?.next_page_token || ''
      if (!statementToken || list.length < 50 || statements.length >= maxStatements) break
    }
    // 2) 每个结算单的逐单流水
    const flags = []
    let scanned = 0
    for (const statement of statements.slice(0, maxStatements)) {
      let token = ''
      for (let page = 0; page < 20; page += 1) {
        const response = await shopService.request(shop, '/finance/202501/statements/' + statement.id + '/statement_transactions', {
          query: { page_size: 100, sort_field: 'order_create_time', ...(token ? { page_token: token } : {}) },
        })
        const list = response?.data?.transactions || []
        for (const transaction of list) {
          const fee = transaction?.fee_tax_breakdown?.fee || {}
          const affiliateCommission = Number(fee.affiliate_commission_amount || 0)
          const affiliateAdsCommission = Number(fee.affiliate_ads_commission_amount || 0)
          const gmvMaxFee = Number(fee.gmv_max_ad_fee_amount || 0)
          const affiliate = affiliateCommission !== 0 || affiliateAdsCommission !== 0
          const ad = gmvMaxFee !== 0 || affiliateAdsCommission !== 0
          if ((affiliate || ad) && transaction.order_id) flags.push({ orderId: String(transaction.order_id), affiliate, ad })
          scanned += 1
        }
        token = response?.data?.next_page_token || ''
        if (!token || list.length < 100) break
      }
    }
    const changed = typeof shopStore.markOrderFlags === 'function' ? shopStore.markOrderFlags(flags) : 0
    log('[finance] 扫描结算流水 ' + scanned + ' 单，达人/广告标记 ' + changed + ' 单（' + statements.length + ' 个结算单）')
    return { scanned, marked: flags.length, changed, statements: statements.length }
  }

  /** 把一批真实订单写入本地库（订单 + 订单行），返回条数 */
  async function ingestOrders(rawList, shop) {
    let count = 0
    for (const raw of rawList || []) {
      const normalized = normalizeRealOrder(raw)
      const flags = classifyOrder(normalized)
      shopStore.upsertOrder({
        order_id: normalized.order_id,
        shop_cipher: shop.shopCipher,
        status: normalized._display_status || orderStatusLabel(normalized.order_status),
        status_code: normalized.order_status,
        create_time: normalized.create_time,
        update_time: normalized.update_time,
        amount: orderAmount(normalized),
        currency: orderCurrency(normalized),
        sample: flags.sample,
        cancelled: flags.cancelled,
        affiliate: flags.affiliate,
        ad: flags.ad,
        product_name: (normalized.order_line_list || [])[0]?.product_name || '',
        seller_sku: (normalized.order_line_list || [])[0]?.seller_sku || '',
        buyer: normalized.buyer_uid,
        payment: normalized.payment_info_raw || null,
        image: (normalized.order_line_list || [])[0]?.sku_image || (normalized.order_line_list || [])[0]?.image || '',
        rts_sla_time: normalized.rts_sla_time,
        tts_sla_time: normalized.tts_sla_time,
        delivery_sla_time: normalized.delivery_sla_time,
        collection_due_time: normalized.collection_due_time,
        cancel_order_sla_time: normalized.cancel_order_sla_time,
        paid_time: normalized.paid_time,
      })
      shopStore.saveOrderLines(normalized.order_id, normalized.order_line_list, normalized.create_time)
      count += 1
    }
    return count
  }

  /**
   * 按需补同步某一天：先用官方 total_count 判断本地是否完整，
   * 不完整就补拉（最多 20 页 = 2000 单，足够单日）。
   */
  async function ensureDayLoaded({ fromSec, toSec }) {
    if (!shopService || !shopStore || !shopStore.listShops().length) return { synced: 0, skipped: true }
    const shop = firstShop()
    let total = 0
    try {
      const probe = await shopService.request(shop, '/order/202309/orders/search', {
        method: 'POST', query: { page_size: 1 }, body: { create_time_ge: fromSec, create_time_lt: toSec },
      })
      total = Number(probe?.data?.total_count) || 0
    } catch { return { synced: 0, error: 'probe_failed' } }
    const have = shopStore.countOrders({ fromSec, toSec })
    if (total > 0 && have >= total) return { synced: 0, have, total, skipped: true }
    if (total === 0) return { synced: 0, have, total: 0, skipped: true }
    log('[realtime] 对比日本地 ' + have + '/' + total + ' 单，开始补拉')
    let token = ''
    let synced = 0
    try {
      for (let page = 0; page < 20; page += 1) {
        const response = await shopService.request(shop, '/order/202309/orders/search', {
          method: 'POST',
          query: { page_size: 100, ...(token ? { page_token: token } : {}) },
          body: { create_time_ge: fromSec, create_time_lt: toSec },
        })
        const batch = response?.data?.orders || []
        synced += await ingestOrders(batch, shop)
        token = response?.data?.next_page_token || ''
        if (!token || batch.length < 100) break
      }
      log('[realtime] 对比日补拉完成 ' + synced + ' 单（官方 ' + total + '）')
    } catch (error) {
      log('[realtime] 对比日补拉失败：' + error.message)
    }
    return { synced }
  }

  let lastRecentSyncAt = 0
  /** 把最近 N 分钟的订单增量同步到本地库（实时数据轮询用，节流 8 秒） */
  async function syncRecentOrders({ minutes = 180, force = false } = {}) {
    if (!shopService || !shopStore || !shopStore.listShops().length) return { synced: 0, skipped: true }
    const nowMs = Date.now()
    if (!force && nowMs - lastRecentSyncAt < 8000) return { synced: 0, throttled: true }
    lastRecentSyncAt = nowMs
    const shop = firstShop()
    // 增量：从「本地最新订单 - 2 分钟」开始，避免每次轮询都把当天全部订单重拉一遍
    const latest = typeof shopStore.latestOrderTime === 'function' ? shopStore.latestOrderTime() : 0
    const windowStartMs = nowMs - minutes * 60000
    const incrementalStartMs = latest > 0 ? (latest - 120) * 1000 : windowStartMs
    const fromSec = Math.floor(Math.max(windowStartMs, incrementalStartMs) / 1000)
    const toSec = Math.floor(nowMs / 1000)
    let pageToken = ''
    let synced = 0
    try {
      for (let page = 0; page < 10; page += 1) {
        const response = await shopService.request(shop, '/order/202309/orders/search', {
          method: 'POST',
          query: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) },
          body: { create_time_ge: fromSec, create_time_lt: toSec },
        })
        const batch = response?.data?.orders || []
        for (const raw of batch) {
          const normalized = normalizeRealOrder(raw)
          const flags = classifyOrder(normalized)
          shopStore.upsertOrder({
            order_id: normalized.order_id,
            shop_cipher: shop.shopCipher,
            status: normalized._display_status || orderStatusLabel(normalized.order_status),
            status_code: normalized.order_status,
            create_time: normalized.create_time,
            update_time: normalized.update_time,
            amount: orderAmount(normalized),
            currency: orderCurrency(normalized),
            sample: flags.sample,
            cancelled: flags.cancelled,
            affiliate: flags.affiliate,
            ad: flags.ad,
            product_name: (normalized.order_line_list || [])[0]?.product_name || '',
            seller_sku: (normalized.order_line_list || [])[0]?.seller_sku || '',
            buyer: normalized.buyer_uid,
            payment: normalized.payment_info_raw || null,
            image: (normalized.order_line_list || [])[0]?.sku_image || (normalized.order_line_list || [])[0]?.image || '',
            rts_sla_time: normalized.rts_sla_time,
            tts_sla_time: normalized.tts_sla_time,
            delivery_sla_time: normalized.delivery_sla_time,
            collection_due_time: normalized.collection_due_time,
            cancel_order_sla_time: normalized.cancel_order_sla_time,
            paid_time: normalized.paid_time,
          })
          shopStore.saveOrderLines(normalized.order_id, normalized.order_line_list, normalized.create_time)
          synced += 1
        }
        pageToken = response?.data?.next_page_token || ''
        if (!pageToken || batch.length < 100) break
      }
      // 补达人标记（实时窗口）
      try {
        const affiliate = await fetchAffiliateOrderIds({ fromSec, toSec })
        if (affiliate.available && affiliate.ids.length) shopStore.markAffiliateOrders(affiliate.ids)
      } catch { /* ignore */ }
    } catch (error) {
      return { synced, error: String(error.message || error) }
    }
    return { synced }
  }

  // ---------------------------------------------------------------- 广告消耗
  const adSpendCache = new Map() // date -> { at, value }
  let adTargetsCache = { at: 0, value: [] }

  /**
   * 某天的广告消耗合计（USD）。
   * GMV Max campaign 不出现在 /report/integrated/get，必须用 gmv_max_report_get 的 cost 指标。
   */
  async function getAdSpendOnDate(dateStr) {
    const cached = adSpendCache.get(dateStr)
    if (cached && Date.now() - cached.at < 300000) return cached.value
    try {
      // 广告户 → GMV Max 可用店铺（缓存 10 分钟）
      if (Date.now() - adTargetsCache.at > 600000 || !adTargetsCache.value.length) {
        const targets = await listTargets()
        adTargetsCache = { at: Date.now(), value: targets || [] }
      }
      const targets = adTargetsCache.value
      if (!targets.length) {
        const empty = { total: 0, currency: 'USD', date: dateStr, advertisers: 0, note: '没有可用的 GMV Max 店铺' }
        adSpendCache.set(dateStr, { at: Date.now(), value: empty })
        return empty
      }
      let total = 0
      let ok = 0
      const seen = new Set()
      for (const target of targets) {
        const key = target.advertiserId + '|' + target.storeId
        if (seen.has(key)) continue
        seen.add(key)
        try {
          const report = await rawCallTool('gmv_max_report_get', {
            advertiser_id: target.advertiserId,
            store_ids: [target.storeId],
            start_date: dateStr,
            end_date: dateStr,
            metrics: ['cost'],
            dimensions: ['advertiser_id'],
            page_size: 10,
          })
          for (const row of report?.data?.list || []) {
            total += Number(row?.metrics?.cost || 0)
          }
          ok += 1
        } catch { /* 单个广告户失败跳过 */ }
      }
      const value = { total: Number(total.toFixed(2)), currency: 'USD', date: dateStr, advertisers: ok, stores: seen.size }
      adSpendCache.set(dateStr, { at: Date.now(), value })
      if (adSpendCache.size > 8) adSpendCache.delete(adSpendCache.keys().next().value)
      return value
    } catch (error) {
      return { error: String(error.message || error), date: dateStr, total: null }
    }
  }

  /** 某时刻在指定时区的小时（0-23） */
  function hourInTz(sec, tz) {
    try {
      const hour = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date(sec * 1000))
      return Number(hour) % 24
    } catch {
      return new Date(sec * 1000).getHours()
    }
  }

  /**
   * 实时数据：今日全量 + 昨日同时段对比 + 小时分桶 + 类型/状态计数。
   *
   * filters: { normal, sample, cancelled, ad, affiliate, tz } 各 boolean（true = 展示）
   */
  const realtimeCache = new Map()
  async function getRealtimeOrders({ currency = 'GBP', filters, compareDate, feedDate } = {}) {
    const cacheKey = JSON.stringify({ currency, filters, compareDate, feedDate })
    const hit = realtimeCache.get(cacheKey)
    if (hit && Date.now() - hit.at < 6000) return hit.value
    const now = Date.now()
    const tz = filters?.tz || 'Europe/London'
    let from = now - 6 * 3600000
    try {
      const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
      from = zonedTimeToEpoch(dateStr, '00:00', tz)
    } catch { /* 时区异常就用近 6 小时兜底 */ }
    try { await syncRecentOrders({ minutes: Math.min(1440, Math.ceil((now - from) / 60000) + 5) }) } catch { /* 同步失败不影响展示 */ }

    // 对比日期：默认昨天（按所选时区），日历日 00:00 起、到今天同一已过时长
    let compareDateStr = String(compareDate || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(compareDateStr)) {
      const yesterday = new Date(now - 86400000)
      compareDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(yesterday)
    }
    let compareFrom = now - 86400000
    try { compareFrom = zonedTimeToEpoch(compareDateStr, '00:00', tz) } catch { /* ignore */ }
    const elapsedMs = Math.max(0, now - from)
    // 走势图需要对比日**完整 24 小时**（对齐盯盘），KPI 涨跌仍用「同时段」
    const compareDayEnd = compareFrom + 86400000
    const compareTo = compareDayEnd
    const compareSameWindowEndSec = Math.floor((compareFrom + elapsedMs) / 1000)
    const offsetMs = 86400000
    const result = {
      demo: true, scopeError: '', currency, tz, fromMs: from, nowMs: now,
      rates: DEFAULT_RATES, filters, summary: {}, orders: [], total: 0,
      compare: {}, hourly: { today: [], compare: [] }, typeCounts: {}, statusCounts: {},
      compareDate: compareDateStr, actualCount: 0, adSpend: null, adSpendCompare: null,
    }

    const fromSec = Math.floor(from / 1000)
    const toSec = Math.floor(now / 1000)


    // 对比日先确保本地有数据（面板停过一段时间后历史会缺）
    try { await ensureDayLoaded({ fromSec: Math.floor(compareFrom / 1000), toSec: Math.floor(compareDayEnd / 1000) }) } catch { /* ignore */ }

    let todayRows = []
    let yesterdayRows = []
    const compareFromSec = Math.floor(compareFrom / 1000)
    const compareToSec = Math.floor(compareTo / 1000)
    void compareToSec
    if (shopStore && shopStore.countOrders({ fromSec, toSec }) > 0) {
      todayRows = shopStore.listOrders({ fromSec, toSec, limit: 100000 }).map((row) => toCanonicalOrder(row)).reverse()
      yesterdayRows = shopStore.listOrders({ fromSec: compareFromSec, toSec: compareToSec, limit: 100000 }).map((row) => toCanonicalOrder(row))
      result.demo = false
      result.synced = true
    } else if (shopService && shopStore && shopStore.listShops().length) {
      try {
        todayRows = await fetchRealOrders({ fromSec, toSec, pageSize: 100, maxPages: 3 })
        result.demo = false
      } catch (error) {
        result.scopeError = String(error.message || error)
      }
    }
    if (result.demo) {
      todayRows = generateDemoOrders({ fromMs: from, toMs: now, count: 120 })
      yesterdayRows = generateDemoOrders({ fromMs: from - offsetMs, toMs: now - offsetMs, count: 120 })
    }

    const activeFilters = {
      normal: filters?.normal !== false,
      sample: filters?.sample !== false,
      cancelled: filters?.cancelled !== false,
      ad: filters?.ad !== false,
      affiliate: filters?.affiliate !== false,
    }

    // 类型计数（未过滤，用于筛选胶囊显示每类多少单）
    const typeCounts = { normal: 0, sample: 0, cancelled: 0, ad: 0, affiliate: 0, both: 0 }
    for (const order of todayRows) {
      const flags = classifyOrder(order)
      if (flags.cancelled) typeCounts.cancelled += 1
      else if (flags.sample) typeCounts.sample += 1
      else if (flags.ad && flags.affiliate) { typeCounts.both += 1; typeCounts.ad += 1; typeCounts.affiliate += 1 }
      else if (flags.ad) typeCounts.ad += 1
      else if (flags.affiliate) typeCounts.affiliate += 1
      else typeCounts.normal += 1
    }

    // 状态流水线计数（未过滤）
    const statusCounts = { processing: 0, awaiting_shipment: 0, shipped: 0, completed: 0, cancelled: 0, other: 0 }
    for (const order of todayRows) {
      const group = statusOf(order)
      statusCounts[group] = (statusCounts[group] || 0) + 1
    }

    const sumAmount = (rows) => {
      let amount = 0
      for (const order of rows) amount += convertAmount(orderAmount(order), orderCurrency(order), currency, DEFAULT_RATES)
      return amount
    }

    const filteredToday = todayRows.filter((order) => shouldInclude(order, activeFilters))
    const filteredCompareFull = yesterdayRows.filter((order) => shouldInclude(order, activeFilters))
    // KPI 涨跌口径：对比日「到同一已过时刻」为止
    const filteredYesterday = filteredCompareFull.filter((order) => Number(order.create_time || 0) <= compareSameWindowEndSec)
    const amount = sumAmount(filteredToday)
    const yesterdayAmount = sumAmount(filteredYesterday)
    result.total = filteredToday.length
    result.summary = {
      count: result.total,
      amount: Number(amount.toFixed(2)),
      avg: result.total ? Number((amount / result.total).toFixed(2)) : 0,
      currency,
    }
    const pct = (today, yesterday) => (yesterday > 0 ? Number((((today - yesterday) / yesterday) * 100).toFixed(1)) : null)
    const compareActual = filteredYesterday.filter((order) => {
      const flags = classifyOrder(order)
      return !flags.cancelled && !flags.sample
    }).length
    result.compare = {
      yesterdayCount: filteredYesterday.length,
      yesterdayActualCount: compareActual,
      yesterdayAmount: Number(yesterdayAmount.toFixed(2)),
      countDelta: result.total - filteredYesterday.length,
      amountDelta: Number((amount - yesterdayAmount).toFixed(2)),
      countPct: pct(result.total, filteredYesterday.length),
      amountPct: pct(amount, yesterdayAmount),
      avgPct: pct(result.summary.avg, filteredYesterday.length ? yesterdayAmount / filteredYesterday.length : 0),
    }
    result.typeCounts = typeCounts
    result.statusCounts = statusCounts

    // 小时分桶（今天 vs 昨天同时段）
    const buildHourly = (rows) => {
      const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, amount: 0 }))
      for (const order of rows) {
        const sec = Number(order.create_time || 0)
        if (!sec) continue
        const hour = hourInTz(sec > 1e12 ? sec / 1000 : sec, tz)
        const bucket = buckets[hour]
        if (!bucket) continue
        bucket.count += 1
        bucket.amount += convertAmount(orderAmount(order), orderCurrency(order), currency, DEFAULT_RATES)
      }
      return buckets.map((bucket) => ({ ...bucket, amount: Number(bucket.amount.toFixed(2)) }))
    }
    result.hourly = { today: buildHourly(filteredToday), compare: buildHourly(filteredCompareFull) }
    result.currentHour = hourInTz(Math.floor(now / 1000), tz)

    // 实际出单：排除取消订单与寄样订单
    result.actualCount = filteredToday.filter((order) => {
      const flags = classifyOrder(order)
      return !flags.cancelled && !flags.sample
    }).length

    // SKU 销售（今日）：销量 / GMV / 均价 / 最高价 / 最低价
    try {
      if (typeof shopStore.countOrderLines === 'function' && shopStore.countOrderLines({ fromSec, toSec }) > 0) {
        result.skuSales = shopStore.skuSales({ fromSec, toSec, limit: 40 }).map((row) => ({
          ...row,
          gmv: Number(convertAmount(row.gmv, 'GBP', currency, DEFAULT_RATES).toFixed(2)),
          avgPrice: Number(convertAmount(row.avgPrice, 'GBP', currency, DEFAULT_RATES).toFixed(2)),
          maxPrice: Number(convertAmount(row.maxPrice, 'GBP', currency, DEFAULT_RATES).toFixed(2)),
          minPrice: Number(convertAmount(row.minPrice, 'GBP', currency, DEFAULT_RATES).toFixed(2)),
        }))
      } else {
        result.skuSales = []
      }
    } catch { result.skuSales = [] }

    // 广告消耗（跨全部已授权广告户，带缓存）
    try {
      const todaySpend = await getAdSpendOnDate(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)))
      const compareSpend = await getAdSpendOnDate(compareDateStr)
      result.adSpend = todaySpend
      result.adSpendCompare = compareSpend
    } catch { /* 广告消耗失败不影响订单展示 */ }

    // 明细（前 500 条，最新在前）
    const cacheable = {}
    // 当日达人销量榜（数据来自订单导出表导入的 creator_name / content_type）
    const todayStartSec = Math.floor(zonedTimeToEpoch(
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)),
      '00:00', tz) / 1000)
    const nowSec = Math.floor(now / 1000)
    try {
      result.creators = shopStore.creatorLeaderboard({ fromSec: todayStartSec, toSec: nowSec + 1, limit: 60 })
    } catch { result.creators = [] }
    result.orders = filteredToday.slice(0, 500).map((order) => {
      const flags = classifyOrder(order)
      let tag = '普通'
      if (flags.cancelled) tag = '取消'
      else if (flags.sample) tag = '寄样'
      else if (flags.ad && flags.affiliate) tag = '达人+广告'
      else if (flags.ad) tag = '广告'
      else if (flags.affiliate) tag = '达人'
      return {
        ...order,
        _payment: order.payment_info_raw || null,
        _image: order._image || '',
        _creator: order._creator || '',
        _contentType: order._contentType || '',
        _tag: tag,
        _amount: Number(convertAmount(orderAmount(order), orderCurrency(order), currency, DEFAULT_RATES).toFixed(2)),
        _currency: currency,
        _statusLabel: orderStatusLabel(order.order_status),
      }
    })
    // 「最新出单」支持单独选日期：只替换流水列表，KPI/走势仍按今天
    try {
      const feedDay = String(feedDate || '').trim()
      const todayStrInTz = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
      if (/^\d{4}-\d{2}-\d{2}$/.test(feedDay) && feedDay !== todayStrInTz) {
        const dayStart = zonedTimeToEpoch(feedDay, '00:00', tz)
        const dayEnd = dayStart + 86400000
        await ensureDayLoaded({ fromSec: Math.floor(dayStart / 1000), toSec: Math.floor(dayEnd / 1000) })
        const dayRows = shopStore.listOrders({
          fromSec: Math.floor(dayStart / 1000),
          toSec: Math.floor(dayEnd / 1000),
          limit: 100000,
        }).map((row) => toCanonicalOrder(row)).reverse()
        const dayFiltered = dayRows.filter((order) => shouldInclude(order, activeFilters))
        result.orders = dayFiltered.slice(0, 500).map((order) => {
          const flags = classifyOrder(order)
          let tag = '普通'
          if (flags.cancelled) tag = '取消'
          else if (flags.sample) tag = '寄样'
          else if (flags.ad && flags.affiliate) tag = '达人+广告'
          else if (flags.ad) tag = '广告'
          else if (flags.affiliate) tag = '达人'
          return {
            ...order,
            _payment: order.payment_info_raw || null,
            _image: order._image || '',
            _tag: tag,
            _amount: Number(convertAmount(orderAmount(order), orderCurrency(order), currency, DEFAULT_RATES).toFixed(2)),
            _currency: currency,
            _statusLabel: orderStatusLabel(order.order_status),
          }
        })
        result.feedDate = feedDay
        result.feedCount = dayFiltered.length
        try {
          result.creators = shopStore.creatorLeaderboard({
            fromSec: Math.floor(dayStart / 1000),
            toSec: Math.floor(dayEnd / 1000),
            limit: 60,
          })
        } catch { result.creators = [] }
      } else {
        result.feedDate = ''
        result.feedCount = filteredToday.length
      }
    } catch (error) {
      log('[realtime] 流水日期加载失败：' + error.message)
      result.feedDate = ''
      result.feedCount = filteredToday.length
    }

    Object.assign(cacheable, result)
    realtimeCache.set(cacheKey, { at: Date.now(), value: cacheable })
    if (realtimeCache.size > 12) realtimeCache.delete(realtimeCache.keys().next().value)
    return result
  }


  /** 本地订单快照行 → 前端/统计层统一结构 */
  /** 待发货订单的最迟发货时间列表（rts_sla_time 升序） */
  function getDispatchDeadlines({ limit = 200 } = {}) {
    const nowSec = Math.floor(Date.now() / 1000)
    // 统计用全量（最多 1000 条），展示才截断
    const all = shopStore.listDispatchDeadlines({ limit: 1000 })
    const presale = all.filter((item) => item.isPresale).length
    const overdue = all.filter((item) => item.rtsSlaTime > 0 && item.rtsSlaTime < nowSec).length
    const items = all.slice(0, Number(limit) || 200).map((item) => ({
      ...item,
      hoursLeft: Number(((item.rtsSlaTime - nowSec) / 3600).toFixed(1)),
      overdue: item.rtsSlaTime < nowSec,
    }))
    return {
      items,
      total: all.length,
      presale,
      overdue,
      nowSec,
    }
  }

  /** 某位达人的明细：SKU 拆分 + 当日订单（弹窗用） */
  function getCreatorDetail({ creator = '', date = '', tz = 'Europe/London', currency = 'GBP' } = {}) {
    const name = String(creator || '').trim()
    if (!name) return { creator: '', skus: [], orders: [], total: 0, gmv: 0 }
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? String(date) : new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date())
    const dayStart = Math.floor(zonedTimeToEpoch(day, '00:00', tz) / 1000)
    const dayEnd = dayStart + 86400
    const skus = shopStore.creatorSkuBreakdown({ creator: name, fromSec: dayStart, toSec: dayEnd })
    const rows = shopStore.listOrders({ fromSec: dayStart, toSec: dayEnd, limit: 100000 })
      .filter((row) => String(row.creator_name || '') === name)
      .reverse()
    const orders = rows.map((row) => ({
      order_id: row.order_id,
      create_time: row.create_time,
      sku: row.seller_sku || '',
      product_name: row.product_name || '',
      amount: Number(convertAmount(Number(row.amount) || 0, row.currency || 'GBP', currency, DEFAULT_RATES).toFixed(2)),
      currency,
      status: row.status_code,
      statusLabel: orderStatusLabel(row.status_code),
      content_type: row.content_type || '',
      cancelled: Boolean(row.cancelled),
      sample: Boolean(row.sample),
    }))
    const valid = orders.filter((order) => !order.cancelled && !order.sample)
    return {
      creator: name,
      date: day,
      currency,
      skus,
      orders,
      total: valid.length,
      gmv: Number(valid.reduce((sum, order) => sum + order.amount, 0).toFixed(2)),
      liveOrders: valid.filter((order) => order.content_type === 'live').length,
      videoOrders: valid.filter((order) => order.content_type === 'video').length,
    }
  }

  function toCanonicalOrder(row) {
    return {
      order_id: row.order_id,
      order_status: row.status_code,
      create_time: row.create_time,
      update_time: row.update_time,
      is_sample_order: row.sample,
      is_affiliate_order: row.affiliate,
      is_ads_order: row.ad,
      buyer_uid: row.buyer || '',
      payment_info: { currency: row.currency || 'GBP', total_amount: row.amount },
      payment_info_raw: row.payment || null,
      _image: row.image || '',
      _creator: row.creator_name || '',
      _contentType: row.content_type || '',
      order_line_list: [{ product_name: row.product_name || '', seller_sku: row.seller_sku || '' }],
      rts_sla_time: Number(row.rts_sla_time) || 0,
      tts_sla_time: Number(row.tts_sla_time) || 0,
      delivery_sla_time: Number(row.delivery_sla_time) || 0,
      collection_due_time: Number(row.collection_due_time) || 0,
      cancel_order_sla_time: Number(row.cancel_order_sla_time) || 0,
      paid_time: Number(row.paid_time) || 0,
      _display_status: row.status || '',
    }
  }

  function statusOf(order) {
    const code = Number(order.order_status)
    if (code === 140) return 'cancelled'
    if (code === 130) return 'completed'
    if (code === 100 || code === 105) return 'processing'
    if (code === 111 || code === 112) return 'awaiting_shipment'
    if (code === 114 || code === 121 || code === 122) return 'shipped'
    return 'other'
  }

// ---------------------------------------------------------------- 定时发布
  let videoStore = null
  try {
    videoStore = openVideoStore(shopDataDir)
  } catch (error) {
    log('定时发布模块初始化失败：' + error.message)
  }

  function requireVideoStore() {
    if (!videoStore) throw new Error('定时发布模块未启用')
    return videoStore
  }

  /** 任务列表 */
  function getVideoTasks({ limit = 50 } = {}) {
    if (!videoStore) return { tasks: [], enabled: false }
    return { tasks: videoStore.listTasks(limit), enabled: true, now: Date.now() }
  }

  /** 新建任务（date + time + timezone → epoch） */
  function createVideoTask(payload = {}) {
    const store = requireVideoStore()
    const scheduledAt = payload.scheduledAt
      ? Number(payload.scheduledAt)
      : zonedTimeToEpoch(payload.date, payload.time, payload.timezone || 'Europe/London')
    const task = store.createTask({
      title: payload.title,
      productId: payload.productId,
      productTitle: payload.productTitle,
      filePath: payload.filePath,
      fileName: String(payload.filePath || '').split(/[\\/]/).pop(),
      scheduledAt,
      timezone: payload.timezone || 'Europe/London',
      dryRun: Boolean(payload.dryRun),
    })
    return task
  }

  /** 执行任务（立即发布） */
  async function runVideoTaskNow(id) {
    const store = requireVideoStore()
    const task = store.getTask(id)
    if (!task) throw new Error('任务不存在')
    const shop = firstShop()
    store.resetTask(id)
    store.markRunning(id)
    try {
      const result = await runVideoTask(shopService, shop, task, { log })
      store.markPublished(id, { videoId: result.videoId, fileId: result.fileId })
      return store.getTask(id)
    } catch (error) {
      store.markFailed(id, error.message)
      throw error
    }
  }

  /** 取消任务 */
  function cancelVideoTask(id) {
    requireVideoStore().cancelTask(id)
    return requireVideoStore().getTask(id)
  }

  /** 到点任务（由面板定时器调用） */
  async function runDueVideoTask() {
    if (!videoStore || !shopService) return null
    const task = videoStore.dueTask()
    if (!task) return null
    try {
      const shop = firstShop()
      videoStore.markRunning(task.id)
      const result = await runVideoTask(shopService, shop, task, { log })
      videoStore.markPublished(task.id, { videoId: result.videoId, fileId: result.fileId })
      log('定时发布完成：' + task.title)
      return videoStore.getTask(task.id)
    } catch (error) {
      videoStore.markFailed(task.id, error.message)
      log('定时发布失败：' + error.message)
      return videoStore.getTask(task.id)
    }
  }

  /** 商品列表（真实 Shop API） */
  async function getShopProducts({ pageSize = 50 } = {}) {
    const shop = firstShop()
    // pageSize 语义是「总共要多少个」：官方单页上限 100，按需翻页凑够
    const limit = Math.max(1, Math.min(500, Number(pageSize) || 100))
    const list = []
    let pageToken = ''
    while (list.length < limit) {
      const want = Math.min(100, limit - list.length)
      const response = await shopService.request(shop, '/product/202309/products/search', {
        method: 'POST',
        query: { page_size: want, ...(pageToken ? { page_token: pageToken } : {}) },
        body: {},
      })
      const batch = response?.data?.products || []
      list.push(...batch)
      pageToken = response?.data?.next_page_token || ''
      if (!pageToken || !batch.length) break
    }
    // 商品列表接口不自带库存，单独查一次 inventory（一批最多 20 个商品）
    let inventoryRows = []
    try {
      const ids = list.map((item) => String(item.id || '')).filter(Boolean).slice(0, 20)
      if (ids.length) {
        const inventory = await shopService.request(shop, '/product/202309/inventory/search', {
          method: 'POST',
          query: { page_size: 100 },
          body: { product_ids: ids },
        })
        inventoryRows = inventory?.data?.inventory || inventory?.data?.inventories || []
      }
    } catch { /* 库存失败不影响商品列表 */ }
    const stockByProduct = new Map()
    const stockBySku = new Map()
    for (const row of inventoryRows) {
      const productId = String(row.product_id || '')
      let productTotal = 0
      for (const sku of row.skus || []) {
        const quantity = Number(
          sku.total_available_quantity
          ?? sku.total_available_inventory_distribution?.in_shop_inventory?.quantity
          ?? (sku.warehouse_inventory || []).reduce((sum, item) => sum + (Number(item.available_quantity) || 0), 0)
          ?? 0,
        ) || 0
        productTotal += quantity
        if (sku.seller_sku) stockBySku.set(String(sku.seller_sku), quantity)
      }
      if (productId) stockByProduct.set(productId, productTotal)
    }
    return {
      shop: { sellerName: shop.sellerName, shopId: shop.shopId },
      products: list.map((item) => {
        const sku = (item.skus || [])[0] || {}
        const price = sku.price || {}
        return {
          id: String(item.id || ''),
          title: String(item.title || ''),
          sku: String(sku.seller_sku || ''),
          skuId: String(sku.id || ''),
          price: Number(price.sale_price ?? price.tax_exclusive_price ?? 0) || 0,
          currency: String(price.currency || 'GBP'),
          status: String(item.status || ''),
          stock: stockBySku.has(String(sku.seller_sku || '')) ? stockBySku.get(String(sku.seller_sku)) : (stockByProduct.get(String(item.id || '')) || 0),
          updatedAt: item.update_time ? Number(item.update_time) : 0,
        }
      }),
    }
  }

  /** 结算单（真实 Shop API） */
  async function getShopStatements({ pageSize = 30 } = {}) {
    const shop = firstShop()
    const response = await shopService.request(shop, '/finance/202309/statements', {
      query: { page_size: Math.min(100, Math.max(1, Number(pageSize) || 30)), sort_field: 'statement_time', sort_order: 'DESC' },
    })
    const list = response?.data?.statements || []
    return {
      shop: { sellerName: shop.sellerName, shopId: shop.shopId },
      statements: list.map((item) => ({
        id: String(item.id || ''),
        time: Number(item.statement_time || item.create_time || 0),
        status: String(item.payment_status || item.status || ''),
        amount: Number(item.total_settlement_amount ?? item.net_sales_amount ?? item.total_revenue ?? 0) || 0,
        currency: String(item.currency || 'GBP'),
      })),
    }
  }

  /** 把商品 + 结算单写入本地 SQLite 快照（用于离线查看/导出/对账） */
  async function syncShopData() {
    if (!shopStore || !shopService) throw new Error('店铺模块未配置')
    const products = await getShopProducts({ pageSize: 100 })
    const statements = await getShopStatements({ pageSize: 100 })
    for (const item of products.products) shopStore.upsertProduct(item)
    for (const item of statements.statements) shopStore.upsertStatement(item)
    const counts = typeof shopStore.countSnapshot === 'function' ? shopStore.countSnapshot() : { products: 0, statements: 0 }
    log(`店铺数据已同步：商品 ${products.products.length} / 结算 ${statements.statements.length}`)
    return { products: products.products.length, statements: statements.statements.length, totals: counts }
  }

  /** 本地快照状态 */
  function getShopSnapshot() {
    if (!shopStore) return { products: 0, statements: 0, available: false }
    const counts = typeof shopStore.countSnapshot === 'function' ? shopStore.countSnapshot() : { products: 0, statements: 0 }
    return { ...counts, available: true }
  }

  /** 库存（按商品批量查） */
  async function getShopInventory({ productIds = [] } = {}) {
    const shop = firstShop()
    const ids = (Array.isArray(productIds) ? productIds : []).filter(Boolean).slice(0, 20)
    if (!ids.length) return { shop: { sellerName: shop.sellerName }, inventory: [] }
    const response = await shopService.request(shop, '/product/202309/inventory/search', {
      method: 'POST',
      query: { page_size: 100 },
      body: { product_ids: ids },
    })
    const list = response?.data?.inventory || response?.data?.inventories || []
    return {
      shop: { sellerName: shop.sellerName, shopId: shop.shopId },
      inventory: list.map((item) => ({
        productId: String(item.product_id || ''),
        skuId: String(item.sku_id || ''),
        quantity: Number(item.quantity ?? item.available_quantity ?? 0) || 0,
        warehouse: String(item.warehouse_id || ''),
      })),
    }
  }

  // 素材加热记录 + 视频进入链接（纯本地事实记录，不触达广告后台）
  const boosts = createBoosts({ dataDir, log })

  const board = createBoard({
    dataDir,
    callTool: (name, params) => callTool(name, params),
    listAccounts,
    log,
    getRules: () => ({
      spendThreshold: config.rules.spendThreshold,
      speedThreshold: config.boardSpeedThreshold,
      stallMinutes: config.boardStallMinutes,
    }),
  })
  /** 素材级不支持 stat_time_hour，用本机每分钟采样画出实时曲线。key → samples[] */
  const watchSamples = new Map()
  let scanInFlight = null

  /**
   * Reporting window. `today` switches the end date to the current day (partial
   * day; callers then ask for `stat_time_hour` so the operator sees the intraday
   * build-up), otherwise the window ends yesterday.
   * @param {number} days
   * @param {boolean} [today]
   */
  const rangeOf = (days, today = false) => {
    const end = today ? new Date() : new Date(Date.now() - DAY_MS)
    const span = Math.max(1, today ? 1 : days)
    const start = new Date(end.getTime() - (span - 1) * DAY_MS)
    return { start: formatDate(start), end: formatDate(end), days: span, today: Boolean(today) }
  }

  /**
   * Resolve a dashboard query into a reporting window.
   * Custom start/end wins; otherwise days/today as before.
   * @param {{ days?: number, today?: boolean, start?: string, end?: string }} [query]
   */
  const resolveRange = (query = {}) => {
    const start = typeof query.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.start) ? query.start : ''
    const end = typeof query.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.end) ? query.end : ''
    if (start && end) {
      const from = new Date(`${start}T00:00:00`)
      const to = new Date(`${end}T00:00:00`)
      if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && from <= to) {
        const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1)
        return { start, end, days, today: false, custom: true }
      }
    }
    return rangeOf(Number(query.days) || 7, Boolean(query.today))
  }

  /** Hour label from a `stat_time_hour` dimension, e.g. "2026-10-29 09:00:00" → "09:00". */
  const hourLabel = (value) => {
    const text = String(value || '')
    const match = /(\d{2}):00/.exec(text)
    return match ? `${match[1]}:00` : text.slice(11, 16)
  }

  /** Aggregate rows into an hourly series (today view). */
  const hourlyRows = (rawRows) => {
    const map = new Map()
    for (const row of rawRows) {
      const stamp = String(row.dimensions?.stat_time_hour || '')
      if (!stamp) continue
      const label = hourLabel(stamp)
      const bucket = map.get(label) || { hour: label, stamp, cost: 0, orders: 0, revenue: 0 }
      bucket.cost += toNumber(row.metrics?.cost)
      bucket.orders += toNumber(row.metrics?.orders)
      bucket.revenue += toNumber(row.metrics?.gross_revenue)
      map.set(label, bucket)
    }
    return [...map.values()]
      .sort((left, right) => left.stamp.localeCompare(right.stamp))
      .map((row) => ({
        hour: row.hour,
        date: row.hour,
        cost: Number(row.cost.toFixed(2)),
        orders: row.orders,
        revenue: Number(row.revenue.toFixed(2)),
        roi: row.cost > 0 ? Number((row.revenue / row.cost).toFixed(2)) : 0,
      }))
  }

  /**
   * Enumerate authorized advertisers → their GMV Max-usable shops.
   * @param {string[]} [accountIds] restrict to these advertiser ids (empty = all)
   */
  async function listTargets(accountIds) {
    const authorized = (await callTool('auth_advertiser_get', {})).data?.list || []
    const wanted = Array.isArray(accountIds) && accountIds.length ? new Set(accountIds.map(String)) : null
    const targets = []
    for (const account of authorized) {
      const advertiserId = String(account.advertiser_id)
      if (wanted && !wanted.has(advertiserId)) continue
      const advertiserName = account.advertiser_name || advertiserId
      let stores = []
      try {
        const storeList = (await callTool('gmv_max_store_list_get', { advertiser_id: advertiserId })).data?.store_list || []
        stores = storeList.filter((store) => store.is_gmv_max_available === true)
      } catch (error) {
        log(`面板：店铺列表失败 ${advertiserName}: ${error.message}`)
      }
      for (const store of stores) {
        targets.push({
          advertiserId,
          advertiserName,
          storeId: String(store.store_id),
          storeName: store.store_name || String(store.store_id),
        })
      }
    }
    return targets
  }

  // ---------------------------------------------------------------- 数据查询
  // Every provider is cached briefly: the dashboard polls and the TikTok API is
  // rate-limited, and a drill-down re-render should not hit the network again.
  const cache = new Map()
  /** itemId → SPU 缓存：素材表显示所属 SKU 用，10 分钟内复用。 */
  const itemSpuCache = new Map()
  /**
   * @template T
   * @param {string} key
   * @param {number} ttlMs
   * @param {() => Promise<T>} loader
   * @returns {Promise<T>}
   */
  const DISK_CACHE_DIR = path.join(dataDir, 'cache')
  const diskFile = (key) => path.join(DISK_CACHE_DIR, String(key).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120) + '.json')

  const readDiskCache = (key) => {
    try {
      const parsed = JSON.parse(fs.readFileSync(diskFile(key), 'utf8'))
      if (parsed && typeof parsed.at === 'number') return parsed
    } catch { /* miss */ }
    return null
  }
  const writeDiskCache = (key, data) => {
    try {
      fs.mkdirSync(DISK_CACHE_DIR, { recursive: true, mode: 0o700 })
      fs.writeFileSync(diskFile(key), JSON.stringify({ at: Date.now(), data }))
    } catch { /* best effort */ }
  }
  /** 启动时清理 3 天前的缓存文件 */
  try {
    const cutoff = Date.now() - 3 * 86_400_000
    for (const name of fs.readdirSync(DISK_CACHE_DIR)) {
      const file = path.join(DISK_CACHE_DIR, name)
      try {
        if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file)
      } catch { /* ignore */ }
    }
  } catch { /* no cache dir yet */ }

  async function cached(key, ttlMs, loader, { persist = false } = {}) {
    // 展示台 / 广告组 / 诊断默认落盘：重启后先给旧数据，再后台刷新
    const persistKey = persist || /^(desk|campaigns|diag|accounts)(:|$)/.test(key)
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.data
    if (hit && persistKey) {
      // 先返回旧数据不阻塞界面，但必须后台刷新，否则面板会一直停留在首次加载的数据上
      if (!hit.refreshing) {
        hit.refreshing = true
        loader()
          .then((data) => {
            cache.set(key, { at: Date.now(), data })
            if (persistKey) writeDiskCache(key, data)
          })
          .catch(() => {})
          .finally(() => {
            hit.refreshing = false
          })
      }
      return hit.data
    }
    if (persistKey && !hit) {
      const disk = readDiskCache(key)
      if (disk) {
        cache.set(key, { at: disk.at, data: disk.data })
        // 磁盘有数据：先返回，后台刷新
        loader()
          .then((data) => {
            cache.set(key, { at: Date.now(), data })
            writeDiskCache(key, data)
          })
          .catch(() => {})
        return disk.data
      }
    }
    const data = await loader()
    cache.set(key, { at: Date.now(), data })
    if (persistKey) writeDiskCache(key, data)
    if (cache.size > 200) cache.delete(cache.keys().next().value)
    return data
  }

  // rangeOf 已在 createPanel 顶部定义
  const toNumber = (value) => Number(value) || 0
  const round2 = (value) => Number(Number(value || 0).toFixed(2))
  const seriesRows = (rawRows, keyField) => {
    const map = new Map()
    for (const row of rawRows) {
      const date = String(row.dimensions?.stat_time_day || '').slice(0, 10)
      if (!date) continue
      const bucket = map.get(date) || { date, cost: 0, orders: 0, revenue: 0 }
      bucket.cost += toNumber(row.metrics?.cost)
      bucket.orders += toNumber(row.metrics?.orders)
      bucket.revenue += toNumber(row.metrics?.gross_revenue)
      map.set(date, bucket)
    }
    void keyField
    return [...map.values()]
      .sort((left, right) => left.date.localeCompare(right.date))
      .map((row) => ({
        date: row.date,
        cost: Number(row.cost.toFixed(2)),
        orders: row.orders,
        revenue: Number(row.revenue.toFixed(2)),
        roi: row.cost > 0 ? Number((row.revenue / row.cost).toFixed(2)) : 0,
      }))
  }

  /** Authorized advertisers with their GMV-Max-usable store (one per advertiser here). */
  async function listAccounts() {
    return cached('accounts', 5 * 60_000, async () => {
      const authorized = (await callTool('auth_advertiser_get', {})).data?.list || []
      const accounts = []
      for (const account of authorized) {
        const advertiserId = String(account.advertiser_id)
        let stores = []
        try {
          const storeList = (await callTool('gmv_max_store_list_get', { advertiser_id: advertiserId })).data?.store_list || []
          stores = storeList.filter((store) => store.is_gmv_max_available === true)
        } catch (error) {
          log(`账户：店铺列表失败 ${advertiserId}: ${error.message}`)
        }
        if (!stores.length) continue
        const store = stores[0]
        accounts.push({
          advertiserId,
          advertiserName: account.advertiser_name || advertiserId,
          storeId: String(store.store_id),
          storeName: store.store_name || String(store.store_id),
          label: account.advertiser_name || String(store.store_name || advertiserId),
        })
      }
      return accounts
    })
  }

  /** Filter selected accounts; empty selection = all. */
  async function pickAccounts(accountIds) {
    const all = await listAccounts()
    const wanted = Array.isArray(accountIds) ? accountIds.filter(Boolean) : []
    if (!wanted.length) return all
    const set = new Set(wanted.map(String))
    return all.filter((account) => set.has(account.advertiserId))
  }

  /**
   * 展示台：per-account totals + daily series + merged view.
   * @param {number} days
   * @param {string[]} [accountIds]
   */
  async function getDesk(query, accountIds) {
    const range = resolveRange(typeof query === 'object' && query !== null ? query : { days: Number(query) || 7 })
    const accounts = await pickAccounts(accountIds)
    return cached(`desk:${range.days}:${range.today ? 'h' : 'd'}:${range.start}:${accounts.map((account) => account.advertiserId).join(',')}`, range.today ? 30_000 : 60_000, async () => {
      const rows = []
      const merged = new Map()
      for (const account of accounts) {
        let totals = { cost: 0, orders: 0, revenue: 0 }
        let series = []
        try {
          const data = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost', 'orders', 'gross_revenue'],
            dimensions: range.today ? ['advertiser_id', 'stat_time_hour'] : ['advertiser_id', 'stat_time_day'],
            page_size: range.today ? 48 : 400,
          })
          series = range.today ? hourlyRows(data.data?.list || []) : seriesRows(data.data?.list || [])
          for (const point of series) {
            totals.cost += point.cost
            totals.orders += point.orders
            totals.revenue += point.revenue
            const bucket = merged.get(point.date) || { date: point.date, cost: 0, orders: 0, revenue: 0 }
            bucket.cost += point.cost
            bucket.orders += point.orders
            bucket.revenue += point.revenue
            merged.set(point.date, bucket)
          }
        } catch (error) {
          log(`展示台：${account.label} 拉取失败：${error.message}`)
        }
        rows.push({
          advertiserId: account.advertiserId,
          name: account.label,
          store: account.storeName,
          cost: Number(totals.cost.toFixed(2)),
          orders: totals.orders,
          revenue: Number(totals.revenue.toFixed(2)),
          roi: totals.cost > 0 ? Number((totals.revenue / totals.cost).toFixed(2)) : 0,
          costPerOrder: totals.orders > 0 ? Number((totals.cost / totals.orders).toFixed(2)) : 0,
          series,
        })
      }
      const mergedSeries = [...merged.values()]
        .sort((left, right) => left.date.localeCompare(right.date))
        .map((point) => ({
          date: point.date,
          cost: Number(point.cost.toFixed(2)),
          orders: point.orders,
          revenue: Number(point.revenue.toFixed(2)),
          roi: point.cost > 0 ? Number((point.revenue / point.cost).toFixed(2)) : 0,
        }))
      const totals = rows.reduce(
        (acc, row) => ({ cost: acc.cost + row.cost, orders: acc.orders + row.orders, revenue: acc.revenue + row.revenue }),
        { cost: 0, orders: 0, revenue: 0 },
      )
      return {
        range,
        mode: accountIds && accountIds.length === 1 ? 'single' : accountIds && accountIds.length > 1 ? 'split' : 'merged',
        accounts: rows,
        mergedSeries,
        totals: {
          cost: Number(totals.cost.toFixed(2)),
          orders: totals.orders,
          revenue: Number(totals.revenue.toFixed(2)),
          roi: totals.cost > 0 ? Number((totals.revenue / totals.cost).toFixed(2)) : 0,
          costPerOrder: totals.orders > 0 ? Number((totals.cost / totals.orders).toFixed(2)) : 0,
        },
      }
    })
  }

  /**
   * 广告组 tab: campaign rows for selected accounts, with a daily sparkline.
   * @param {number} days
   * @param {string[]} [accountIds]
   */
  async function getCampaigns(query, accountIds) {
    const range = resolveRange(typeof query === 'object' && query !== null ? query : { days: Number(query) || 7 })
    const accounts = await pickAccounts(accountIds)
    return cached(`campaigns:${range.days}:${range.start}:${accounts.map((account) => account.advertiserId).join(',')}`, 60_000, async () => {
      const rows = []
      for (const account of accounts) {
        try {
          const aggregate = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['campaign_name', 'cost', 'orders', 'gross_revenue', 'roi'],
            dimensions: ['campaign_id'],
            page_size: 200,
          })
          const daily = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost', 'orders', 'gross_revenue'],
            dimensions: ['campaign_id', 'stat_time_day'],
            page_size: 1000,
          })
          const seriesByCampaign = new Map()
          for (const row of daily.data?.list || []) {
            const campaignId = String(row.dimensions?.campaign_id || '')
            if (!campaignId) continue
            const date = String(row.dimensions?.stat_time_day || '').slice(0, 10)
            if (!date) continue
            if (!seriesByCampaign.has(campaignId)) seriesByCampaign.set(campaignId, new Map())
            const bucket = seriesByCampaign.get(campaignId)
            const point = bucket.get(date) || { date, cost: 0, orders: 0, revenue: 0 }
            point.cost += toNumber(row.metrics?.cost)
            point.orders += toNumber(row.metrics?.orders)
            point.revenue += toNumber(row.metrics?.gross_revenue)
            bucket.set(date, point)
          }
          for (const row of aggregate.data?.list || []) {
            const metrics = row.metrics || {}
            const campaignId = String(row.dimensions?.campaign_id || '')
            const cost = toNumber(metrics.cost)
            const orders = toNumber(metrics.orders)
            const revenue = toNumber(metrics.gross_revenue)
            if (!campaignId || (cost === 0 && orders === 0 && revenue === 0)) continue
            const series = [...(seriesByCampaign.get(campaignId)?.values() || [])]
              .sort((left, right) => left.date.localeCompare(right.date))
              .map((point) => ({ date: point.date, cost: Number(point.cost.toFixed(2)), orders: point.orders, revenue: Number(point.revenue.toFixed(2)) }))
            rows.push({
              advertiserId: account.advertiserId,
              accountName: account.label,
              store: account.storeName,
              campaignId,
              name: metrics.campaign_name || campaignId,
              cost: Number(cost.toFixed(2)),
              orders,
              revenue: Number(revenue.toFixed(2)),
              roi: cost > 0 ? Number((revenue / cost).toFixed(2)) : 0,
              costPerOrder: orders > 0 ? Number((cost / orders).toFixed(2)) : 0,
              series,
            })
          }
        } catch (error) {
          log(`广告组：${account.label} 拉取失败：${error.message}`)
        }
      }
      rows.sort((left, right) => right.cost - left.cost)
      return { range, rows }
    })
  }

  /**
   * 单个广告组下钻：里面的 SKU 与素材。
   * @param {number} days
   * @param {string} advertiserId
   * @param {string} campaignId
   */
  async function getCampaignDetail(query, advertiserId, campaignId, options = {}) {
    const range = resolveRange(typeof query === 'object' && query !== null ? query : { days: Number(query) || 7 })
    const accounts = await listAccounts()
    const account = accounts.find((candidate) => candidate.advertiserId === String(advertiserId))
    if (!account) throw new Error(`未知广告账户 ${advertiserId}`)
    return cached(`detail:${range.days}:${range.start || ''}:${range.end || ''}:${account.advertiserId}:${campaignId}`, 60_000, async () => {
      const skus = []
      const creatives = []
      let spuIds = []
      try {
        const spuReport = await callTool('gmv_max_report_get', {
          advertiser_id: account.advertiserId,
          store_ids: [account.storeId],
          start_date: range.start,
          end_date: range.end,
          metrics: ['cost', 'orders', 'gross_revenue', 'roi'],
          dimensions: ['item_group_id'],
          filtering: { campaign_ids: [campaignId] },
          page_size: 500,
        })
        spuIds = (spuReport.data?.list || []).map((row) => String(row.dimensions?.item_group_id || '')).filter(Boolean)
        for (const row of spuReport.data?.list || []) {
          const metrics = row.metrics || {}
          const cost = toNumber(metrics.cost)
          const orders = toNumber(metrics.orders)
          const revenue = toNumber(metrics.gross_revenue)
          const spu = String(row.dimensions?.item_group_id || '')
          if (!spu || (cost === 0 && orders === 0 && revenue === 0)) continue
          const product = productLookup(spu)
          skus.push({
            spu,
            sku: product.sku,
            name: product.name,
            cost: Number(cost.toFixed(2)),
            orders,
            revenue: Number(revenue.toFixed(2)),
            roi: cost > 0 ? Number((revenue / cost).toFixed(2)) : 0,
          })
        }
        skus.sort((left, right) => right.cost - left.cost)
      } catch (error) {
        log(`下钻：SKU 失败 ${campaignId}: ${error.message}`)
      }

      if (spuIds.length) {
        try {
          // 素材级报表可能超过单页（实测一个广告组 2847 行 / 3 页），不翻页会直接漏素材
          const itemRows = []
          for (let page = 1; page <= 4; page += 1) {
            const itemReport = await callTool('gmv_max_report_get', {
              advertiser_id: account.advertiserId,
              store_ids: [account.storeId],
              start_date: range.start,
              end_date: range.end,
              metrics: ['cost', 'orders', 'gross_revenue', 'product_impressions', 'product_clicks'],
              dimensions: ['item_id'],
              filtering: { campaign_ids: [campaignId], item_group_ids: spuIds },
              page,
              page_size: 1000,
            })
            const list = itemReport.data?.list || []
            itemRows.push(...list)
            const totalPage = Number(itemReport.data?.page_info?.total_page) || 1
            if (page >= totalPage || !list.length) break
          }
          for (const row of itemRows) {
            const metrics = row.metrics || {}
            const cost = toNumber(metrics.cost)
            const orders = toNumber(metrics.orders)
            const revenue = toNumber(metrics.gross_revenue)
            const itemId = String(row.dimensions?.item_id || '')
            if (!itemId || itemId === '-1' || (cost === 0 && orders === 0 && revenue === 0)) continue
            const impressions = toNumber(metrics.product_impressions)
            const clicks = toNumber(metrics.product_clicks)
            creatives.push({
              itemId,
              cost: Number(cost.toFixed(2)),
              orders,
              revenue: Number(revenue.toFixed(2)),
              roi: cost > 0 ? Number((revenue / cost).toFixed(2)) : 0,
              impressions,
              clicks,
              ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
            })
          }
          // 用投放数据复刻商家的「探索状态」：待删 / 观察 / 加热 / 正常
          const spendThreshold = config.creativeSpendThreshold
          const target = config.rules.roiTarget
          for (const creative of creatives) {
            if (creative.cost >= spendThreshold && creative.orders === 0) creative.status = 'kill'
            else if (creative.orders > 0 && creative.roi >= target * 1.2) creative.status = 'scale'
            else if (creative.cost < spendThreshold || creative.roi < target * config.rules.roiRatio) creative.status = 'watch'
            else creative.status = 'normal'
          }
          // 补「这条素材属于哪个 SKU」。
          // item_ids 过滤器不支持（实测会报 Invalid filter），只能按 SPU 逐个反查 item 报表；
          // 每个 SPU 的 item 列表同样可能多页，拿到需要的素材就提前停，避免白拉几千行。
          if (!options.skipSkuMap && creatives.length) {
            const needed = new Set(creatives.map((creative) => String(creative.itemId)))
            for (const spu of spuIds) {
              if (!needed.size) break
              for (let page = 1; page <= 5; page += 1) {
                try {
                  const itemOfSpu = await callTool('gmv_max_report_get', {
                    advertiser_id: account.advertiserId,
                    store_ids: [account.storeId],
                    start_date: range.start,
                    end_date: range.end,
                    metrics: ['cost', 'orders'],
                    dimensions: ['item_id'],
                    filtering: { campaign_ids: [campaignId], item_group_ids: [spu] },
                    page,
                    page_size: 1000,
                  })
                  const list = itemOfSpu.data?.list || []
                  for (const itemRow of list) {
                    const mappedId = String(itemRow.dimensions?.item_id || '')
                    if (!mappedId || mappedId === '-1') continue
                    if (!needed.has(mappedId)) continue
                    itemSpuCache.set(mappedId, { spu, at: Date.now() })
                    needed.delete(mappedId)
                  }
                  const totalPage = Number(itemOfSpu.data?.page_info?.total_page) || 1
                  if (page >= totalPage || !list.length || !needed.size) break
                } catch (error) {
                  log(`下钻：素材→SPU 映射失败 ${spu} ${error.message}`)
                  break
                }
              }
            }
          }
          for (const creative of creatives) {
            const mapped = itemSpuCache.get(String(creative.itemId))
            if (!mapped) continue
            creative.spu = mapped.spu
            const product = productLookup(mapped.spu)
            creative.sku = product.sku
            creative.productName = product.name
          }
          creatives.sort((left, right) => right.cost - left.cost)
        } catch (error) {
          log(`下钻：素材失败 ${campaignId}: ${error.message}`)
        }
      }
      return { range, account: { advertiserId: account.advertiserId, name: account.label, store: account.storeName }, campaignId, skus, creatives: creators.enrich(creatives) }
    })
  }

  /**
   * 素材实时看板：按账户批量拉一次（每个账户 3 张报表），所有盯盘卡片共用。
   * 这样 N 张卡片不会变成 N 倍请求。
   */
  async function getCreativeBoard(query, accountIds) {
    const accounts = await pickAccounts(accountIds)
    const range = resolveRange(query)
    const key = 'creative-board:' + range.start + ':' + range.end + ':' + accounts.map((row) => row.advertiserId).sort().join(',')
    return cached(key, 45_000, async () => {
      const rows = new Map()
      for (const account of accounts) {
        try {
          const campaignReport = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost'],
            dimensions: ['campaign_id'],
            page_size: 100,
          })
          const campaigns = (campaignReport.data?.list || [])
            .filter((row) => Number(row.metrics?.cost) > 0)
            .map((row) => ({ id: String(row.dimensions?.campaign_id || ''), cost: Number(row.metrics?.cost) }))
            .filter((row) => row.id)
          if (!campaigns.length) continue
          const campaignIds = campaigns.map((row) => row.id)

          const spuReport = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost', 'orders'],
            dimensions: ['item_group_id'],
            filtering: { campaign_ids: campaignIds },
            page_size: 1000,
          })
          const spuIds = (spuReport.data?.list || [])
            .filter((row) => Number(row.metrics?.cost) > 0 || Number(row.metrics?.orders) > 0)
            .map((row) => String(row.dimensions?.item_group_id || ''))
            .filter(Boolean)
          if (!spuIds.length) continue

          const itemReport = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost', 'orders', 'gross_revenue', 'product_clicks'],
            dimensions: ['item_id'],
            filtering: { campaign_ids: campaignIds, item_group_ids: spuIds },
            page_size: 1000,
          })
          for (const row of itemReport.data?.list || []) {
            const itemId = String(row.dimensions?.item_id || '')
            if (!itemId || itemId === '-1') continue
            const bucket = rows.get(itemId) || {
              itemId,
              advertiserId: account.advertiserId,
              storeName: account.storeName,
              cost: 0,
              orders: 0,
              revenue: 0,
              clicks: 0,
              campaignIds: new Set(),
            }
            bucket.cost += Number(row.metrics?.cost) || 0
            bucket.orders += Number(row.metrics?.orders) || 0
            bucket.revenue += Number(row.metrics?.gross_revenue) || 0
            bucket.clicks += Number(row.metrics?.product_clicks) || 0
            rows.set(itemId, bucket)
          }
          for (const campaign of campaigns) {
            if (!campaign.cost) continue
            void campaign
          }
        } catch (error) {
          log(`素材看板：${account.storeName} 拉取失败 ${error.message}`)
        }
      }
      const threshold = config.creativeSpendThreshold
      const target = config.rules.roiTarget
      const ratio = config.rules.roiRatio
      const meta = board.creativeMeta ? board.creativeMeta() : {}
      const list = [...rows.values()]
        .map((row) => {
          const roi = row.cost > 0 ? Number((row.revenue / row.cost).toFixed(2)) : 0
          const status = row.cost >= threshold && row.orders === 0
            ? 'kill'
            : row.orders > 0 && roi >= target * 1.2
              ? 'scale'
              : row.orders > 0 && roi < target * ratio
                ? 'watch'
                : 'normal'
          const spu = (itemSpuCache.get(String(row.itemId)) || {}).spu || ''
          const sku = spu ? productLookup(spu) : ''
          return {
            itemId: row.itemId,
            advertiserId: row.advertiserId,
            storeName: row.storeName,
            cost: Number(row.cost.toFixed(2)),
            orders: row.orders,
            revenue: Number(row.revenue.toFixed(2)),
            roi,
            clicks: row.clicks,
            status,
            sku,
            favorite: Boolean(meta[row.itemId] && meta[row.itemId].favorite),
            note: (meta[row.itemId] && meta[row.itemId].note) || '',
          }
        })
        .filter((row) => row.cost > 0 || row.orders > 0)
        .sort((left, right) => {
          if (left.favorite !== right.favorite) return left.favorite ? -1 : 1
          return right.cost - left.cost
        })
      return { ok: true, range, rows: list, total: list.length, updatedAt: new Date().toISOString() }
    })
  }

  /**
   * 各广告账户的时区（TikTok 报表的小时口径就是账户时区）。
   * 面板用它把小时轴换算成用户选择的时区。
   */
  async function getTimezones() {
    return cached('timezones', 10 * 60_000, async () => {
      const accounts = await listAccounts()
      const rows = []
      for (const account of accounts) {
        let timezone = ''
        try {
          const info = await callTool('advertiser_info_get', { advertiser_ids: [account.advertiserId] })
          const list = info.data?.list || info.data || []
          const first = Array.isArray(list) ? list[0] : list
          timezone = first?.timezone || first?.time_zone || ''
        } catch (error) {
          log(`时区：${account.storeName} 查询失败 ${error.message}`)
        }
        rows.push({
          advertiserId: account.advertiserId,
          storeName: account.storeName,
          accountName: account.advertiserName,
          timezone: timezone || 'UTC',
        })
      }
      return { ok: true, accounts: rows, fetchedAt: new Date().toISOString() }
    })
  }

  /**
   * AI 巡检（规则版）：把当前区间的情况整理成「结论 + 异常 + 建议」，
   * 同时生成一段可直接贴给大模型的摘要文本。
   * @param {{ days?: number, today?: boolean, start?: string, end?: string }} query
   * @param {string[]} [accountIds]
   */
  async function getInspect(query, accountIds) {
    const range = resolveRange(query)
    const desk = await getDesk(query, accountIds)
    const campaigns = await getCampaigns(query, accountIds)
    const rules = config.rules
    const threshold = config.creativeSpendThreshold
    const rows = campaigns.rows || []
    const zeroOrder = rows.filter((row) => row.cost >= threshold && row.orders === 0)
    const lowRoi = rows.filter((row) => row.orders > 0 && row.roi < rules.roiTarget * rules.roiRatio)
    const star = rows.filter((row) => row.orders > 0 && row.roi >= rules.roiTarget * 1.2).slice(0, 5)
    const totals = desk.totals || { cost: 0, orders: 0, revenue: 0, roi: 0, costPerOrder: 0 }
    const target = rules.roiTarget
    const verdict = totals.roi >= target ? '达标' : totals.roi >= target * rules.roiRatio ? '偏低' : '不达标'
    const conclusions = [
      `区间 ${range.start} ~ ${range.end}：消耗 ${money(totals.cost)}，订单 ${totals.orders}，GMV ${money(totals.revenue)}，ROI ${totals.roi}（目标 ${target}，${verdict}）`,
      `单均成本 ${money(totals.costPerOrder)}；共 ${rows.length} 个广告组有消耗`,
    ]
    if (zeroOrder.length) conclusions.push(`${zeroOrder.length} 个广告组花钱但 0 单，合计浪费 ${money(zeroOrder.reduce((sum, row) => sum + row.cost, 0))}`)
    if (lowRoi.length) conclusions.push(`${lowRoi.length} 个广告组 ROI 低于目标的 ${Math.round(rules.roiRatio * 100)}%`)
    if (star.length) conclusions.push(`${star.length} 个广告组 ROI 高于目标 1.2 倍，可考虑加量`)
    const actions = []
    for (const row of zeroOrder.slice(0, 5)) actions.push({ level: 'critical', action: '止损', target: row.name, reason: `消耗 ${money(row.cost)} / 0 单` })
    for (const row of lowRoi.slice(0, 5)) actions.push({ level: 'warning', action: '检查', target: row.name, reason: `ROI ${row.roi} 低于目标 ${target}` })
    for (const row of star.slice(0, 5)) actions.push({ level: 'good', action: '扩量', target: row.name, reason: `ROI ${row.roi} / ${row.orders} 单` })
    const boardAlerts = (alertStore.state.active || []).filter((alert) => /^board\|/.test(alert.key || ''))
    const brief = [
      `# TikTok 广告巡检（${range.start} ~ ${range.end}）`,
      ...conclusions.map((line) => `- ${line}`),
      '',
      '## 建议动作',
      ...actions.map((item) => `- [${item.action}] ${item.target}：${item.reason}`),
      ...(boardAlerts.length ? ['', '## 盯盘告警', ...boardAlerts.slice(0, 8).map((alert) => `- ${alert.message}`)] : []),
      '',
      '## 分账户',
      ...(desk.accounts || []).map((account) => `- ${account.name}：消耗 ${money(account.cost)} / ${account.orders} 单 / ROI ${account.roi}`),
    ].join('\n')
    return {
      range,
      totals,
      conclusions,
      actions,
      accounts: desk.accounts,
      zeroOrder: zeroOrder.slice(0, 10),
      lowRoi: lowRoi.slice(0, 10),
      star: star.slice(0, 10),
      boardAlerts,
      brief,
      generatedAt: new Date().toISOString(),
    }
  }

  /** 导出任务状态（同一时间只跑一个） */
  let exportJob = { running: false, startedAt: null, finishedAt: null, files: [], dir: '', log: [], error: null, range: null, progress: 0, totalDays: 1, currentDate: '' }

  /** 导出区间报表（复用 tools/daily-report.mjs，格式与桌面「每日广告订单」一致） */
  async function runExport({ start, end, out }) {
    if (exportJob.running) return { ok: false, message: '已有导出任务在跑', ...exportJob }
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(start)) ? start : formatDate(new Date(Date.now() - DAY_MS))
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(end)) ? end : startDate
    if (startDate > endDate) return { ok: false, message: '开始日期不能晚于结束日期' }
    // 导出目录：优先用配置/环境变量；默认桌面「每日广告订单」，桌面不存在时退到数据目录 exports。
    // 调用方传入的 out 必须落在允许的根目录内，避免任意路径写入。
    const desktopDefault = path.join(os.homedir(), 'Desktop', '广告', '每日广告订单')
    const configured = typeof config.exportDir === 'string' && config.exportDir.trim()
      ? path.resolve(config.exportDir)
      : (fs.existsSync(path.join(os.homedir(), 'Desktop')) ? desktopDefault : path.join(dataDir, 'exports'))
    fs.mkdirSync(configured, { recursive: true })
    const requested = typeof out === 'string' && out.trim() ? path.resolve(out) : configured
    const outDir = requested === configured || requested.startsWith(configured + path.sep) ? requested : configured
    const totalDays = Math.max(1, Math.round((new Date(endDate + 'T00:00:00') - new Date(startDate + 'T00:00:00')) / 86400000) + 1)
    const script = fileURLToPath(new URL('../tools/daily-report.mjs', import.meta.url))
    exportJob = { running: true, startedAt: new Date().toISOString(), finishedAt: null, files: [], dir: outDir, log: [], error: null, range: { start: startDate, end: endDate }, progress: 0, totalDays, currentDate: startDate }
    try {
      const runOnce = (command, args) => new Promise((resolve) => {
        const child = spawn(command, args, {
          cwd: path.dirname(script),
          windowsHide: true,
        })
        const onData = (chunk) => {
          const line = String(chunk).trim()
          if (!line) return
          exportJob.log.push(line.slice(0, 300))
          const match = /\[(\d{4}-\d{2}-\d{2})\]/.exec(line)
          if (match) exportJob.currentDate = match[1]
          if (line.includes('✓') || line.includes('xlsx 已生成')) exportJob.progress += 1
          if (exportJob.log.length > 200) exportJob.log = exportJob.log.slice(-120)
        }
        child.stdout.on('data', onData)
        child.stderr.on('data', onData)
        child.on('error', (error) => {
          exportJob.error = error.code === 'ENOENT' ? `找不到 node 可执行文件（${command}）` : error.message
          resolve()
        })
        child.on('close', (code) => {
          if (code !== 0 && !exportJob.error) exportJob.error = `导出进程退出码 ${code}`
          resolve()
        })
      })
      exportJob.error = null
      const baseArgs = (date) => date
        ? [script, '--date', date, '--days', '1', '--flat', '--out', outDir]
        : [script, '--start', startDate, '--end', endDate, '--per-day', '--flat', '--out', outDir]
      const runWithFallback = async (date) => {
        await runOnce(process.execPath, baseArgs(date))
        if (exportJob.error && /找不到 node|ENOENT/.test(exportJob.error)) {
          exportJob.error = null
          await runOnce('node', baseArgs(date))
        }
      }
      if (totalDays > 1) {
        // 多天并行（每天一个独立进程，并发 2），比脚本内部串行快一倍左右
        const dates = []
        const cursor = new Date(startDate + 'T00:00:00')
        while (dates.length < totalDays) {
          dates.push(formatDate(cursor))
          cursor.setDate(cursor.getDate() + 1)
        }
        let index = 0
        const workers = Array.from({ length: Math.min(2, dates.length) }, async () => {
          while (index < dates.length) {
            const date = dates[index++]
            exportJob.currentDate = date
            await runWithFallback(date)
          }
        })
        await Promise.all(workers)
      } else {
        await runWithFallback('')
      }
    } finally {
      exportJob.running = false
      exportJob.finishedAt = new Date().toISOString()
      try {
        const prefix = startDate
        exportJob.files = fs.readdirSync(outDir)
          .filter((name) => /^\d{4}-\d{2}-\d{2}\.xlsx$/.test(name))
          .filter((name) => name.slice(0, 10) >= startDate && name.slice(0, 10) <= endDate)
          .sort()
          .map((name) => ({ name, path: path.join(outDir, name), size: fs.statSync(path.join(outDir, name)).size }))
        void prefix
      } catch (error) {
        exportJob.error = exportJob.error || error.message
      }
    }
    return { ok: !exportJob.error, ...exportJob }
  }

  const money = (value) => `$${Number(value || 0).toFixed(2)}`

  /**
   * 素材加热监控用：给一个 itemId，找到它今天所在的广告组，并返回
   * （1）素材级今日合计（2）该广告组的今日小时曲线。
   * 素材级没有小时数据，曲线用所属广告组的小时数据（页面上会注明）。
   * 结果缓存 60 秒：查找过程要按广告组逐个尝试 item 报表。
   */
  /**
   * SKU 销售：账户级 item_group_id 报表 → 按 SKU 聚合（消耗/订单/GMV/ROI/单均/CTR）。
   * 商品表没导入时，SKU 会显示成「未映射:<SPU 后 6 位>」，不丢数据。
   */
  async function getSkuSales(query, advertiserIds) {
    const range = resolveRange(query)
    const accounts = await pickAccounts(advertiserIds)
    const key = `skusal:${range.start}:${range.end}:${accounts.map((account) => account.advertiserId).join(',')}`
    return cached(key, 45_000, async () => {
      const flat = []
      const errors = []
      for (const account of accounts) {
        try {
          // TikTok 的 item 级（item_group_id）报表必须带 campaign_ids 过滤，
          // 而且只支持 cost/orders/gross_revenue 这类指标，所以先拿有消耗的广告组。
          const campaignReport = await callTool('gmv_max_report_get', {
            advertiser_id: account.advertiserId,
            store_ids: [account.storeId],
            start_date: range.start,
            end_date: range.end,
            metrics: ['cost'],
            dimensions: ['campaign_id'],
            page_size: 200,
          })
          const campaignIds = (campaignReport.data?.list || [])
            .filter((row) => Number(row.metrics?.cost) > 0)
            .map((row) => String(row.dimensions?.campaign_id || ''))
            .filter(Boolean)
          if (!campaignIds.length) continue
          for (let page = 1; page <= 3; page += 1) {
            const report = await callTool('gmv_max_report_get', {
              advertiser_id: account.advertiserId,
              store_ids: [account.storeId],
              start_date: range.start,
              end_date: range.end,
              metrics: ['cost', 'orders', 'gross_revenue'],
              dimensions: ['item_group_id'],
              filtering: { campaign_ids: campaignIds },
              page,
              page_size: 1000,
            })
            const list = report.data?.list || []
            for (const row of list) {
              flat.push({
                spu: String(row.dimensions?.item_group_id || ''),
                cost: toNumber(row.metrics?.cost),
                orders: toNumber(row.metrics?.orders),
                revenue: toNumber(row.metrics?.gross_revenue),
              })
            }
            const totalPage = Number(report.data?.page_info?.total_page) || 1
            if (page >= totalPage || !list.length) break
          }
        } catch (error) {
          errors.push(`${account.storeName}: ${error.message}`)
        }
      }
      const aggregated = aggregateSkuSales(flat, productLookup)
      return {
        range,
        accounts: accounts.map((account) => ({ advertiserId: account.advertiserId, store: account.storeName })),
        ...aggregated,
        errors,
      }
    })
  }

  async function getCreativeHours(itemId, advertiserId) {
    const id = String(itemId || '').trim()
    if (!id) throw new Error('缺少素材 ID')
    const range = rangeOf(1, true)
    return cached(`item-hours:${advertiserId || 'any'}:${id}:${range.start}`, 60_000, async () => {
      const accounts = await pickAccounts(advertiserId ? [String(advertiserId)] : undefined)
      for (const account of accounts) {
        const campaignReport = await callTool('gmv_max_report_get', {
          advertiser_id: account.advertiserId,
          store_ids: [account.storeId],
          start_date: range.start,
          end_date: range.end,
          metrics: ['campaign_name', 'cost', 'orders', 'gross_revenue'],
          dimensions: ['campaign_id'],
          page_size: 200,
        })
        const campaigns = (campaignReport.data?.list || [])
          .filter((row) => Number(row.metrics?.cost) > 0)
          .sort((left, right) => Number(right.metrics?.cost) - Number(left.metrics?.cost))
          .slice(0, 8)
        for (const campaign of campaigns) {
          const campaignId = String(campaign.dimensions?.campaign_id || '')
          if (!campaignId) continue
          try {
            const spuReport = await callTool('gmv_max_report_get', {
              advertiser_id: account.advertiserId,
              store_ids: [account.storeId],
              start_date: range.start,
              end_date: range.end,
              metrics: ['cost', 'orders'],
              dimensions: ['item_group_id'],
              filtering: { campaign_ids: [campaignId] },
              page_size: 500,
            })
            const spuIds = (spuReport.data?.list || [])
              .filter((row) => Number(row.metrics?.cost) > 0 || Number(row.metrics?.orders) > 0)
              .map((row) => String(row.dimensions?.item_group_id || ''))
              .filter(Boolean)
            if (!spuIds.length) continue
            const itemReport = await callTool('gmv_max_report_get', {
              advertiser_id: account.advertiserId,
              store_ids: [account.storeId],
              start_date: range.start,
              end_date: range.end,
              metrics: ['cost', 'orders', 'gross_revenue'],
              dimensions: ['item_id'],
              filtering: { campaign_ids: [campaignId], item_group_ids: spuIds },
              page_size: 1000,
            })
            const row = (itemReport.data?.list || []).find((entry) => String(entry.dimensions?.item_id || '') === id)
            if (!row) continue
            const hourly = await callTool('gmv_max_report_get', {
              advertiser_id: account.advertiserId,
              store_ids: [account.storeId],
              start_date: range.start,
              end_date: range.end,
              metrics: ['cost', 'orders', 'gross_revenue'],
              dimensions: ['campaign_id', 'stat_time_hour'],
              filtering: { campaign_ids: [campaignId] },
              page_size: 1000,
            })
            const bucket = new Map()
            for (const hourRow of hourly.data?.list || []) {
              if (String(hourRow.dimensions?.campaign_id || '') !== campaignId) continue
              const stamp = String(hourRow.dimensions?.stat_time_hour || '')
              const hour = stamp.length >= 13 ? stamp.slice(11, 13) : stamp.slice(0, 2)
              if (!/^\d{2}$/.test(hour)) continue
              const entry = bucket.get(hour) || { hour: `${hour}:00`, cost: 0, orders: 0, revenue: 0 }
              entry.cost += Number(hourRow.metrics?.cost) || 0
              entry.orders += Number(hourRow.metrics?.orders) || 0
              entry.revenue += Number(hourRow.metrics?.gross_revenue) || 0
              bucket.set(hour, entry)
            }
            const series = []
            for (let index = 0; index < 24; index += 1) {
              const hour = String(index).padStart(2, '0')
              const entry = bucket.get(hour) || { hour: `${hour}:00`, cost: 0, orders: 0, revenue: 0 }
              series.push({
                hour: entry.hour,
                cost: Number(entry.cost.toFixed(2)),
                orders: entry.orders,
                revenue: Number(entry.revenue.toFixed(2)),
              })
            }
            const metrics = row.metrics || {}
            const cost = Number(metrics.cost) || 0
            const revenue = Number(metrics.gross_revenue) || 0
            return {
              ok: true,
              itemId: id,
              advertiserId: account.advertiserId,
              storeName: account.storeName,
              campaignId,
              campaignName: campaign.metrics?.campaign_name || campaignId,
              totals: {
                cost: Number(cost.toFixed(2)),
                orders: Number(metrics.orders) || 0,
                revenue: Number(revenue.toFixed(2)),
                roi: cost > 0 ? Number((revenue / cost).toFixed(2)) : 0,
              },
              series,
              curveSource: 'campaign',
            }
          } catch { /* 换下一个广告组继续找 */ }
        }
      }
      return { ok: false, error: '今天的广告组里没找到这条素材（可能没有消耗，或所属广告组没在跑）' }
    })
  }

  /**
   * 诊断：素材赛马场（待删/观察/加热）+ SKU 作战室（红/黄/绿）。
   * 全部由投放数据本地计算，不依赖 AI。
   * @param {{ days?: number, today?: boolean, start?: string, end?: string }} query
   * @param {string[]} [accountIds]
   */
  async function computeDiagnosis(query, accountIds) {
    const range = resolveRange(query)
    const accounts = await pickAccounts(accountIds)
    {
      const threshold = config.creativeSpendThreshold
      const target = config.rules.roiTarget
      const ratio = config.rules.roiRatio
      const creatives = []
      const skus = []
      const byAccount = []
      for (const account of accounts) {
        const base = {
          advertiser_id: account.advertiserId,
          store_ids: [account.storeId],
          start_date: range.start,
          end_date: range.end,
          page_size: 1000,
        }
        let campaignIds = []
        try {
          const campaignReport = await callTool('gmv_max_report_get', {
            ...base,
            metrics: ['cost', 'orders', 'gross_revenue'],
            dimensions: ['campaign_id'],
          })
          campaignIds = (campaignReport.data?.list || [])
            .filter((row) => toNumber(row.metrics?.cost) > 0)
            .map((row) => String(row.dimensions?.campaign_id || ''))
            .filter(Boolean)
        } catch (error) {
          log(`诊断：${account.label} 广告组失败 ${error.message}`)
          continue
        }
        if (!campaignIds.length) continue

        // ---- SKU 级（账户一把梭，不再按广告组循环）----
        let spuIds = []
        try {
          const spuReport = await callTool('gmv_max_report_get', {
            ...base,
            dimensions: ['item_group_id'],
            metrics: ['cost', 'orders', 'gross_revenue'],
            filtering: { campaign_ids: campaignIds },
          })
          for (const row of spuReport.data?.list || []) {
            const spu = String(row.dimensions?.item_group_id || '')
            if (!spu) continue
            if (toNumber(row.metrics?.cost) > 0 || toNumber(row.metrics?.orders) > 0) spuIds.push(spu)
            const cost = toNumber(row.metrics?.cost)
            const orders = toNumber(row.metrics?.orders)
            const revenue = toNumber(row.metrics?.gross_revenue)
            const roi = cost > 0 ? revenue / cost : 0
            const product = productLookup(spu)
            let status = 'ok'
            let advice = '保持'
            if (cost >= threshold && orders === 0) {
              status = 'kill'
              advice = '止损：直接关停或降价'
            } else if (roi >= target * 1.2 && cost >= threshold) {
              status = 'scale'
              advice = '扩量：加预算 / 加热'
            } else if (roi > 0 && roi < target * ratio) {
              status = 'fix'
              advice = '检查：价格 / 落地页 / 素材'
            } else if (cost < threshold) {
              status = 'watch'
              advice = '观察：样本不足'
            }
            skus.push({
              account: account.storeName,
              advertiserId: account.advertiserId,
              campaignId: '',
              campaignName: account.storeName,
              spu,
              sku: product.sku,
              name: product.name,
              cost: round2(cost),
              orders,
              revenue: round2(revenue),
              roi: round2(roi),
              aov: orders > 0 ? round2(revenue / orders) : 0,
              loss: status === 'kill' ? round2(cost) : 0,
              status,
              advice,
            })
          }
        } catch (error) {
          log(`诊断：${account.label} SKU 失败 ${error.message}`)
        }

        // ---- 素材级（账户级 item 报表，分页；不逐个广告组拉）----
        if (spuIds.length) {
          for (let page = 1; page <= 3; page++) {
            let rows = []
            try {
              const itemReport = await callTool('gmv_max_report_get', {
                ...base,
                metrics: ['cost', 'orders', 'gross_revenue', 'product_impressions', 'product_clicks'],
                dimensions: ['item_id'],
                filtering: { campaign_ids: campaignIds, item_group_ids: spuIds },
                page,
              })
              rows = itemReport.data?.list || []
              for (const row of rows) {
                const itemId = String(row.dimensions?.item_id || '')
                if (!itemId || itemId === '-1') continue
                const cost = toNumber(row.metrics?.cost)
                const orders = toNumber(row.metrics?.orders)
                const revenue = toNumber(row.metrics?.gross_revenue)
                const impressions = toNumber(row.metrics?.product_impressions)
                const clicks = toNumber(row.metrics?.product_clicks)
                if (cost === 0 && orders === 0 && revenue === 0) continue
                const roi = cost > 0 ? revenue / cost : 0
                const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0
                let bucket = 'watch'
                if (cost >= threshold && orders === 0) bucket = 'kill'
                else if (roi >= target * 1.2 && cost >= threshold) bucket = 'scale'
                creatives.push({
                  account: account.storeName,
                  advertiserId: account.advertiserId,
                  campaignId: '',
                  campaignName: account.storeName,
                  itemId,
                  cost: round2(cost),
                  orders,
                  revenue: round2(revenue),
                  roi: round2(roi),
                  impressions,
                  clicks,
                  ctr: Number(ctr.toFixed(2)),
                  cpc: clicks > 0 ? round2(cost / clicks) : 0,
                  cvr: clicks > 0 ? Number(((orders / clicks) * 100).toFixed(2)) : 0,
                  ecpm: impressions > 0 ? round2((cost / impressions) * 1000) : 0,
                  aov: orders > 0 ? round2(revenue / orders) : 0,
                  rpc: clicks > 0 ? round2(revenue / clicks) : 0,
                  bucket,
                })
              }
            } catch (error) {
              log(`诊断：${account.label} 素材失败 ${error.message}`)
              break
            }
            if (rows.length < base.page_size) break
          }
        }
        byAccount.push({
          store: account.storeName,
          advertiserId: account.advertiserId,
          cost: round2(skus.filter((row) => row.advertiserId === account.advertiserId).reduce((sum, row) => sum + row.cost, 0)),
          orders: skus.filter((row) => row.advertiserId === account.advertiserId).reduce((sum, row) => sum + row.orders, 0),
          revenue: round2(skus.filter((row) => row.advertiserId === account.advertiserId).reduce((sum, row) => sum + row.revenue, 0)),
          roi: 0,
        })
      }
      const bucketOf = (list, name) => list.filter((row) => row.bucket === name || row.status === name)
      return {
        range,
        creative: {
          all: creatives.length,
          kill: bucketOf(creatives, 'kill').sort((left, right) => right.cost - left.cost),
          watch: bucketOf(creatives, 'watch').sort((left, right) => right.cost - left.cost),
          scale: bucketOf(creatives, 'scale').sort((left, right) => right.cost - left.cost),
          wasted: round2(creatives.filter((row) => row.bucket === 'kill').reduce((sum, row) => sum + row.cost, 0)),
        },
        sku: {
          all: skus.length,
          kill: bucketOf(skus, 'kill').sort((left, right) => right.cost - left.cost),
          fix: bucketOf(skus, 'fix').sort((left, right) => right.cost - left.cost),
          scale: bucketOf(skus, 'scale').sort((left, right) => right.cost - left.cost),
          watch: bucketOf(skus, 'watch').sort((left, right) => right.cost - left.cost),
          wasted: round2(skus.filter((row) => row.status === 'kill').reduce((sum, row) => sum + row.cost, 0)),
        },
        accounts: byAccount,
      }
    }
  }

  /** 诊断缓存：首次计算慢（账户级多次拉数），用「后台算 + 前端轮询」避免卡界面。 */
  let diagCache = { at: 0, payload: null, pending: null, error: null }

  const diagStart = (query, accountIds) => {
    if (diagCache.pending) return diagCache.pending
    diagCache.error = null
    diagCache.pending = computeDiagnosis(query, accountIds)
      .then((payload) => {
        diagCache = { at: Date.now(), payload, pending: null, error: null }
        return payload
      })
      .catch((error) => {
        diagCache.pending = null
        diagCache.error = String(error?.message || error)
        throw error
      })
    return diagCache.pending
  }

  /**
   * 诊断数据（stale-while-revalidate）：有旧结果先给旧的，同时后台重算；首次返回 { loading: true }。
   */
  async function getDiagnosis(query, accountIds) {
    const age = Date.now() - diagCache.at
    if (diagCache.payload && age < 300_000) return diagCache.payload
    if (diagCache.payload) {
      diagStart(query, accountIds).catch((error) => log(`诊断后台刷新失败 ${error.message}`))
      return { ...diagCache.payload, stale: true }
    }
    diagStart(query, accountIds).catch((error) => log(`诊断失败 ${error.message}`))
    return { loading: true, range: resolveRange(query), startedAt: new Date().toISOString() }
  }

  /**
   * 单条趋势（素材 / SKU / 广告组 / 账户），用于「点击看涨幅」。
   * @param {{ days: number, advertiserId: string, campaignId?: string, spu?: string, itemId?: string }} query
   */
  async function getTrend({ days, today, start, end, advertiserId, campaignId, spu, itemId }) {
    const range = resolveRange({ days, today, start, end })
    const accounts = await listAccounts()
    const account = accounts.find((candidate) => candidate.advertiserId === String(advertiserId))
    if (!account) throw new Error(`未知广告账户 ${advertiserId}`)
    const key = `trend:${range.days}:${range.start || ''}:${range.end || ''}:${account.advertiserId}:${campaignId || '-'}:${spu || '-'}:${itemId || '-'}`
    return cached(key, 60_000, async () => {
      const base = {
        advertiser_id: account.advertiserId,
        store_ids: [account.storeId],
        start_date: range.start,
        end_date: range.end,
        metrics: ['cost', 'orders', 'gross_revenue'],
        page_size: 1000,
      }
      if (itemId) {
        // 素材级报表必须同时带 campaign_ids 和 item_group_ids；
        // 调用方只给了 itemId 时先查出这条广告组的 SPU 列表当锚点。
        let spuIds = spu ? [spu] : []
        if (!spuIds.length && campaignId) {
          try {
            const spuReport = await callTool('gmv_max_report_get', {
              ...base,
              dimensions: ['item_group_id'],
              metrics: ['cost', 'orders'],
              filtering: { campaign_ids: [campaignId] },
            })
            spuIds = (spuReport.data?.list || [])
              .filter((row) => toNumber(row.metrics?.cost) > 0 || toNumber(row.metrics?.orders) > 0)
              .map((row) => String(row.dimensions?.item_group_id || ''))
              .filter(Boolean)
          } catch (error) {
            log(`素材趋势：补 SPU 失败 ${error.message}`)
          }
        }
        const rows = []
        let page = 1
        for (;;) {
          const data = await callTool('gmv_max_report_get', {
            ...base,
            dimensions: ['item_id', 'stat_time_day'],
            filtering: { campaign_ids: campaignId ? [campaignId] : undefined, item_group_ids: spuIds.length ? spuIds : undefined },
            page,
          })
          const list = data.data?.list || []
          rows.push(...list.filter((row) => String(row.dimensions?.item_id || '') === String(itemId)))
          const totalPage = Number(data.data?.page_info?.total_page) || 1
          if (list.length === 0 || page >= Math.min(totalPage, 6)) break
          page++
        }
        return { range, kind: 'creative', series: seriesRows(rows) }
      }
      if (spu) {
        const data = await callTool('gmv_max_report_get', {
          ...base,
          dimensions: ['item_group_id', 'stat_time_day'],
          filtering: campaignId ? { campaign_ids: [campaignId] } : undefined,
        })
        const rows = (data.data?.list || []).filter((row) => String(row.dimensions?.item_group_id || '') === String(spu))
        return { range, kind: 'sku', series: seriesRows(rows) }
      }
      if (campaignId) {
        const data = await callTool('gmv_max_report_get', {
          ...base,
          dimensions: ['campaign_id', 'stat_time_day'],
        })
        const rows = (data.data?.list || []).filter((row) => String(row.dimensions?.campaign_id || '') === String(campaignId))
        return { range, kind: 'campaign', series: seriesRows(rows) }
      }
      const data = await callTool('gmv_max_report_get', {
        ...base,
        dimensions: ['advertiser_id', 'stat_time_day'],
      })
      return { range, kind: 'account', series: seriesRows(data.data?.list || []) }
    })
  }

  /**
   * 盯盘：某个广告组 / 素材「今天」按小时的消耗、订单、GMV 曲线。
   * 缓存 20 秒，前端每分钟刷新即可获得近实时效果。
   * @param {{ advertiserId: string, campaignId?: string, itemId?: string }} target
   */
  async function getWatch({ advertiserId, campaignId, itemId }) {
    const range = rangeOf(1, true)
    const accounts = await listAccounts()
    const account = accounts.find((candidate) => candidate.advertiserId === String(advertiserId))
    if (!account) throw new Error(`未知广告账户 ${advertiserId}`)
    const key = `watch:${account.advertiserId}:${campaignId || '-'}:${itemId || '-'}`
    return cached(key, 20_000, async () => {
      const base = {
        advertiser_id: account.advertiserId,
        store_ids: [account.storeId],
        start_date: range.start,
        end_date: range.end,
        metrics: ['cost', 'orders', 'gross_revenue'],
        page_size: 1000,
      }
      let rows = []
      let sampled = false
      let label = account.label
      try {
        if (itemId) {
          // `item_id` needs campaign + SPU anchors; the item filter is applied client-side.
          const campaignIds = campaignId ? [campaignId] : []
          let spuIds = []
          if (campaignIds.length) {
            const spuReport = await callTool('gmv_max_report_get', {
              ...base,
              dimensions: ['item_group_id'],
              filtering: { campaign_ids: campaignIds },
              metrics: ['cost'],
            })
            spuIds = (spuReport.data?.list || [])
              .filter((row) => toNumber(row.metrics?.cost) > 0 || toNumber(row.metrics?.orders) > 0)
              .map((row) => String(row.dimensions?.item_group_id || ''))
              .filter(Boolean)
          }
          const data = await callTool('gmv_max_report_get', {
            ...base,
            dimensions: ['item_id'],
            filtering: { campaign_ids: campaignIds.length ? campaignIds : undefined, item_group_ids: spuIds.length ? spuIds : undefined },
          })
          rows = (data.data?.list || []).filter((row) => String(row.dimensions?.item_id || '') === String(itemId))
          label = '素材 ' + String(itemId).slice(-8)
          sampled = true
        } else if (campaignId) {
          const data = await callTool('gmv_max_report_get', {
            ...base,
            dimensions: ['campaign_id', 'stat_time_hour'],
          })
          rows = (data.data?.list || []).filter((row) => String(row.dimensions?.campaign_id || '') === String(campaignId))
          label = `广告组 ${campaignId}`
        } else {
          const data = await callTool('gmv_max_report_get', {
            ...base,
            dimensions: ['advertiser_id', 'stat_time_hour'],
          })
          rows = data.data?.list || []
        }
      } catch (error) {
        log(`盯盘失败：${label} ${error.message}`)
        throw error
      }
      const series = hourlyRows(rows)
      const sumOf = (list) => list.reduce(
        (acc, point) => ({ cost: acc.cost + point.cost, orders: acc.orders + point.orders, revenue: acc.revenue + point.revenue }),
        { cost: 0, orders: 0, revenue: 0 },
      )
      const sampledTotals = sampled
        ? sumOf(rows.map((row) => ({
          cost: toNumber(row.metrics?.cost),
          orders: toNumber(row.metrics?.orders),
          revenue: toNumber(row.metrics?.gross_revenue),
        })))
        : null
      const sampleKey = account.advertiserId + ':' + (campaignId || '-') + ':' + (itemId || '-')
      let samples = []
      if (sampled && sampledTotals) {
        const now = new Date()
        const stamp = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
        const history = watchSamples.get(sampleKey) || []
        const previous = history[history.length - 1]
        const point = {
          at: now.toISOString(),
          hour: stamp,
          date: stamp,
          cost: Number(sampledTotals.cost.toFixed(2)),
          orders: sampledTotals.orders,
          revenue: Number(sampledTotals.revenue.toFixed(2)),
          roi: sampledTotals.cost > 0 ? Number((sampledTotals.revenue / sampledTotals.cost).toFixed(2)) : 0,
          deltaCost: previous ? Number((sampledTotals.cost - previous.cost).toFixed(2)) : null,
          deltaOrders: previous ? sampledTotals.orders - previous.orders : null,
        }
        if (!previous || previous.cost !== point.cost || previous.orders !== point.orders) {
          history.push(point)
          watchSamples.set(sampleKey, history.slice(-240))
        } else if (history.length) {
          history[history.length - 1] = { ...history[history.length - 1], at: point.at }
        }
        samples = watchSamples.get(sampleKey) || []
      }
      const totalsSource = sampled && sampledTotals ? [sampledTotals] : series
      const totals = totalsSource.reduce(
        (acc, point) => ({ cost: acc.cost + point.cost, orders: acc.orders + point.orders, revenue: acc.revenue + point.revenue }),
        { cost: 0, orders: 0, revenue: 0 },
      )
      const meaningful = series.filter((point) => point.cost > 0 || point.orders > 0)
      const last = meaningful.length ? meaningful[meaningful.length - 1] : series.length ? series[series.length - 1] : null
      return {
        range,
        label,
        account: { advertiserId: account.advertiserId, name: account.label, store: account.storeName },
        series,
        totals: {
          cost: Number(totals.cost.toFixed(2)),
          orders: totals.orders,
          revenue: Number(totals.revenue.toFixed(2)),
          roi: totals.cost > 0 ? Number((totals.revenue / totals.cost).toFixed(2)) : 0,
          costPerOrder: totals.orders > 0 ? Number((totals.cost / totals.orders).toFixed(2)) : 0,
        },
        lastHour: last,
        sampled,
        samples,
        updatedAt: new Date().toISOString(),
      }
    })
  }

  /**
   * @param {{ notify?: boolean, accountIds?: string[] }} [options]
   *        accountIds restricts the scan (empty/omitted = the configured watch list,
   *        or every account when watchAll is on).
   */
  async function runScan({ notify = true, accountIds } = {}) {
    if (scanInFlight) return scanInFlight
    scanInFlight = (async () => {
      const rules = config.rules
      const range = rangeOf(rules.windowDays)
      const requested = Array.isArray(accountIds) && accountIds.length
        ? accountIds
        : config.watchAll ? [] : config.watchAccounts
      const targets = await listTargets(requested)
      const findings = []
      const errors = []
      for (const target of targets) {
        try {
          const found = await scanStore({
            callTool,
            advertiserId: target.advertiserId,
            advertiserName: target.advertiserName,
            storeId: target.storeId,
            storeName: target.storeName,
            startDate: range.start,
            endDate: range.end,
            rules,
          })
          findings.push(...found)
        } catch (error) {
          errors.push(`${target.storeName}: ${error.message}`)
          log(`监控：${target.storeName} 扫描失败：${error.message}`)
        }
      }
      try {
        const boardFindings = await board.alertFindings()
        const scope = targets.map((target) => target.advertiserId)
        findings.push(...boardFindings.filter((finding) => !scope.length || scope.includes(String(finding.advertiserId || ''))))
      } catch (error) {
        log(`监控：看板告警合并失败 ${error.message}`)
      }
      const { fresh, resolved, active } = alertStore.reconcile(findings)
      lastScan = {
        at: new Date().toISOString(),
        fresh: fresh.length,
        resolved: resolved.length,
        scannedStores: targets.length,
        scope: targets.map((target) => target.advertiserId),
        errors,
      }
      if (notify && config.feishuWebhook && fresh.length) {
        try {
          await sendFeishu(config.feishuWebhook, formatFindings(fresh))
          log(`监控：已推送 ${fresh.length} 条告警到飞书`)
        } catch (error) {
          log(`监控：飞书推送失败：${error.message}`)
        }
      }
      return { ...lastScan, active: active.length }
    })()
    try {
      return await scanInFlight
    } finally {
      scanInFlight = null
    }
  }

  function scheduleScans() {
    if (timer) clearInterval(timer)
    timer = setInterval(() => {
      runScan().catch((error) => log(`监控：定时扫描失败 ${error.message}`))
    }, Math.max(5, config.monitorIntervalMinutes) * 60_000)
    timer.unref?.()
  }

  let stopped = false
  async function start() {
    stopped = false
    if (settings.dashboardEnabled) {
      try {
        dashboard = await startDashboard(
          {
            getStatus,
            getSettings: async () => ({
              rules: config.rules,
              monitorIntervalMinutes: config.monitorIntervalMinutes,
              feishuWebhook: config.feishuWebhook,
              watchAll: config.watchAll,
              watchAccounts: config.watchAccounts,
              creativeSpendThreshold: config.creativeSpendThreshold,
              boardSpeedThreshold: config.boardSpeedThreshold,
              boardStallMinutes: config.boardStallMinutes,
            }),
            saveSettings: async (patch) => {
              // Merge over the IN-MEMORY config (not the file): reading from disk
              // here would let the stored old value override the new one.
              config = {
                rules: normalizeRules({ ...config.rules, ...(patch.rules || {}) }),
                monitorIntervalMinutes: Number(patch.monitorIntervalMinutes) || config.monitorIntervalMinutes,
                feishuWebhook: typeof patch.feishuWebhook === 'string' ? patch.feishuWebhook : config.feishuWebhook,
                watchAll: typeof patch.watchAll === 'boolean' ? patch.watchAll : config.watchAll,
                watchAccounts: Array.isArray(patch.watchAccounts)
                  ? patch.watchAccounts.map(String).filter(Boolean)
                  : config.watchAccounts,
                creativeSpendThreshold: Number(patch.creativeSpendThreshold) > 0 ? Number(patch.creativeSpendThreshold) : config.creativeSpendThreshold,
                boardSpeedThreshold: Number(patch.boardSpeedThreshold) > 0 ? Number(patch.boardSpeedThreshold) : config.boardSpeedThreshold,
                boardStallMinutes: Number(patch.boardStallMinutes) > 0 ? Number(patch.boardStallMinutes) : config.boardStallMinutes,
              }
              savePanelConfig(dataDir, config)
              scheduleScans()
              return {
                rules: config.rules,
                monitorIntervalMinutes: config.monitorIntervalMinutes,
                feishuWebhook: config.feishuWebhook,
                watchAll: config.watchAll,
                watchAccounts: config.watchAccounts,
                creativeSpendThreshold: config.creativeSpendThreshold,
              boardSpeedThreshold: config.boardSpeedThreshold,
                boardStallMinutes: config.boardStallMinutes,
              }
            },
            getDesk,
            getCampaigns,
            getCampaignDetail,
            getTrend,
            getWatch,
            getDiagnosis,
            getInspect,
    getTimezones,
    getCreativeBoard,
    /** 面板里点「重新授权」时调用：由入口注入（DSH 插件 / 独立面板都能起 OAuth） */
    startLogin: async () => {
      if (typeof injectedStartLogin !== 'function') {
        return { ok: false, error: '当前入口不支持在面板里发起授权，请运行 ads-cli login。' }
      }
      try {
        const result = await injectedStartLogin()
        return { ok: true, url: result && result.url ? result.url : '' }
      } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) }
      }
    },
    /** 退出当前广告账号：清掉本地令牌（并尽力向服务端撤销），之后可换账号重新授权 */
    logoutAds: async () => {
      try {
        let revoked = false
        if (typeof injectedDisconnect === 'function') {
          const result = await injectedDisconnect()
          revoked = Boolean(result && result.revoked)
        } else {
          clearAuth(dataDir)
        }
        try { fs.rmSync(path.join(dataDir, 'pending-auth-url.txt'), { force: true }) } catch { /* ignore */ }
        return { ok: true, revoked }
      } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) }
      }
    },
    getAdsAuth,
    getAdSpendSeries,
    getVideos: (options) => videoWatch.status(options),
    addVideo: (payload) => videoWatch.addVideo(payload),
    downloadVideo: (videoId, options) => videoWatch.downloadVideo(videoId, options),
    videoFile: (videoId) => videoWatch.localFile(videoId),
    getVideoComments: (videoId, options) => videoWatch.fetchComments(videoId, options),
    scrapeCreator: (handle, options) => videoWatch.scrapeCreator(handle, options),
    importCreatorVideos: (handle, items) => videoWatch.importCreatorVideos(handle, items),
    translateText: (text) => videoWatch.translateToChinese(text),
    listVideoGroups: () => videoWatch.listGroups(),
    createVideoGroup: (name) => videoWatch.createGroup(name),
    renameVideoGroup: (id, name) => videoWatch.renameGroup(id, name),
    deleteVideoGroup: (id) => videoWatch.deleteGroup(id),
    assignVideoGroup: (videoId, groupId) => videoWatch.assignVideoGroup(videoId, groupId),
    refreshVideos: () => videoWatch.refresh(),
    removeVideo: (videoId) => videoWatch.removeVideo(videoId),
    startVideoWatchTimer,
    getCsConversations,
    getCsMessages,
    getCsBuyer,
    getReturns,
    syncReturns,
    exportReturnsCsv,
    importReturnsExport,
    getAuthCenter,
    getCreatorDetail,
    getDispatchDeadlines,
    saveShopAppConfig,
    startShopAuthorize,
    getShopAuthStatus,
    getProfitOverview,
    scanProfitFolder,
    importProfitReport,
    openSellerCenterLogin,
    getSellerCenterStatus,
    checkSellerCenterLogin: () => checkSellerLogin({ profileDir: sellerProfileDir, proxy: sellerProxy() }),
    scrapeSellerReturnEvidence,
    scrapeSellerOrderCreators,
    syncAffiliateOrders,
    getOrderOverview,
    getRealtimeOrders,
    syncOrders,
    syncFinanceFlags,
    importOrderExport,
    getAffiliateStatus: () => ({ available: affiliateScopeAvailable, checked: affiliateScopeAvailable !== null }),
    syncRecentOrders,
    getShopStatus,
    getVideoTasks,
    createVideoTask,
    runVideoTaskNow,
    cancelVideoTask,
    runDueVideoTask,
    syncShopData,
    getShopSnapshot,
    getShopProducts,
    getShopStatements,
    getShopInventory,
    getSkuSales,
    getCreativeHours,    getBoosts: () => boosts.list(),
    addBoost: (payload) => boosts.add(payload),
    removeBoost: (id) => boosts.remove(id),
    setCreativeLink: (itemId, url) => boosts.setLink(itemId, url),
    getCreativeLinks: () => boosts.list().links,
    getCreators: () => creators.status(),
    buildCreators: () => creators.build(true).then(() => creators.status()),
    setGlobalCreativeMeta: (itemId, patch) => board.setGlobalCreativeMeta(itemId, patch),
    expandedCreatives: (moduleId, compare) => board.expandedCreatives(moduleId, compare),
    dayCompare: (moduleId, compareDate) => board.dayCompare(moduleId, compareDate),
    setCreativeMeta: (moduleId, itemId, patch) => board.setCreativeMeta(moduleId, itemId, patch),
    importProducts: async (base64, meta) => {
      const result = await products.import(base64, meta)
      if (result.ok) productLookup = loadProductLookup(dataDir)
      return result
    },
    listProducts: () => products.list(),
    productAdsJoin: async (query, accountIds) => {
      const accounts = await pickAccounts(accountIds)
      return products.joinWithAds(query, accounts, callTool, resolveRange)
    },
    getInspect,
            runExport,
            exportStatus: () => {
      // 空闲时也返回目录里已生成的 xlsx，方便随时下载
      if (!exportJob.files.length) {
        const dir = exportJob.dir || path.join(os.homedir(), 'Desktop', '广告', '每日广告订单')
        try {
          exportJob.dir = dir
          exportJob.files = fs.readdirSync(dir)
            .filter((name) => /^\d{4}-\d{2}-\d{2}\.xlsx$/.test(name))
            .sort()
            .slice(-30)
            .map((name) => ({ name, path: path.join(dir, name), size: fs.statSync(path.join(dir, name)).size }))
        } catch { /* 目录还不存在 */ }
      }
      return exportJob
    },
            board,
            listAccounts,
            getAlerts: async () => ({
              active: alertStore.state.active,
              history: alertStore.state.history,
              lastScanAt: alertStore.state.lastScanAt,
              lastScan,
            }),
            runScan: (options) => runScan(options),
          },
          { port: settings.dashboardPort },
        )
        log(`面板已启动：${dashboard.url}`)
      } catch (error) {
        log(`面板启动失败（端口 ${settings.dashboardPort}）：${error.message}`)
      }
    }
    scheduleScans()
    return { dashboardUrl: dashboard?.url || null }
  }

  function stop() {
    stopped = true
    if (timer) clearInterval(timer)
    timer = null
    dashboard?.close()
    dashboard = null
    // 释放各模块的数据库句柄，避免进程退出/测试清理临时目录时文件被占用（Windows 会报 EPERM）
    try { videoWatch?.close?.() } catch { /* ignore */ }
    try { profitStore?.close?.() } catch { /* ignore */ }
    try { shopAuth?.close?.() } catch { /* ignore */ }
  }

  return {
    start,
    stop,
    runDueVideoTask,
    getVideoTasks,
    createVideoTask,
    runVideoTaskNow,
    cancelVideoTask,
    runScan,
    getDesk,
    getCampaigns,
    getCampaignDetail,
    getTrend,
    getWatch,
    getDiagnosis,
    getInspect,
    getTimezones,
    getCreativeBoard,
    setGlobalCreativeMeta: (itemId, patch) => board.setGlobalCreativeMeta(itemId, patch),
    expandedCreatives: (moduleId, compare) => board.expandedCreatives(moduleId, compare),
    dayCompare: (moduleId, compareDate) => board.dayCompare(moduleId, compareDate),
    setCreativeMeta: (moduleId, itemId, patch) => board.setCreativeMeta(moduleId, itemId, patch),
    importProducts: async (base64, meta) => {
      const result = await products.import(base64, meta)
      if (result.ok) productLookup = loadProductLookup(dataDir)
      return result
    },
    listProducts: () => products.list(),
    productAdsJoin: async (query, accountIds) => {
      const accounts = await pickAccounts(accountIds)
      return products.joinWithAds(query, accounts, callTool, resolveRange)
    },
    getInspect,
    runExport,
    exportStatus: () => {
      // 空闲时也返回目录里已生成的 xlsx，方便随时下载
      if (!exportJob.files.length) {
        const dir = exportJob.dir || path.join(os.homedir(), 'Desktop', '广告', '每日广告订单')
        try {
          exportJob.dir = dir
          exportJob.files = fs.readdirSync(dir)
            .filter((name) => /^\d{4}-\d{2}-\d{2}\.xlsx$/.test(name))
            .sort()
            .slice(-30)
            .map((name) => ({ name, path: path.join(dir, name), size: fs.statSync(path.join(dir, name)).size }))
        } catch { /* 目录还不存在 */ }
      }
      return exportJob
    },
    board,
    listAccounts,
    getConfig: () => config,
    setConfig: (patch) => {
      // 只覆盖 patch 里出现的字段：早期实现会重建对象，把阈值/监控范围全部清空
      const next = { ...config }
      if (patch.rules) next.rules = normalizeRules({ ...config.rules, ...patch.rules })
      if (Number(patch.monitorIntervalMinutes) > 0) next.monitorIntervalMinutes = Number(patch.monitorIntervalMinutes)
      if (typeof patch.feishuWebhook === 'string') next.feishuWebhook = patch.feishuWebhook
      if (typeof patch.watchAll === 'boolean') next.watchAll = patch.watchAll
      if (Array.isArray(patch.watchAccounts)) next.watchAccounts = patch.watchAccounts.map(String).filter(Boolean)
      if (Number(patch.creativeSpendThreshold) > 0) next.creativeSpendThreshold = Number(patch.creativeSpendThreshold)
      if (Number(patch.boardSpeedThreshold) > 0) next.boardSpeedThreshold = Number(patch.boardSpeedThreshold)
      if (Number(patch.boardStallMinutes) > 0) next.boardStallMinutes = Number(patch.boardStallMinutes)
      if (Number(patch.dashboardPort) > 0) next.dashboardPort = Number(patch.dashboardPort)
      config = next
      savePanelConfig(dataDir, config)
      scheduleScans()
      return config
    },
    alerts: () => ({ active: alertStore.state.active, history: alertStore.state.history, lastScanAt: alertStore.state.lastScanAt, lastScan }),
    get dashboardUrl() {
      return dashboard?.url || null
    },
  }
}
