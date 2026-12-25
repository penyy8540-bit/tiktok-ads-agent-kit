/**
 * TikTok Shop 本地数据层（SQLite，零依赖：Node 22+ 内置 node:sqlite）。
 *
 * 为什么要多店铺表：Partner Center 的应用是「一个 App 授权多个店铺」，
 * 每个店铺有自己的 access_token / shop_cipher，必须分开存、分开刷新。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS shops (
  shop_cipher TEXT PRIMARY KEY,
  shop_id TEXT,
  seller_name TEXT,
  region TEXT,
  access_token TEXT,
  access_expire_at INTEGER,
  refresh_token TEXT,
  refresh_expire_at INTEGER,
  authorized_at TEXT,
  status TEXT DEFAULT 'active',
  last_poll_at INTEGER,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  message_id TEXT PRIMARY KEY,
  shop_cipher TEXT,
  conversation_id TEXT,
  direction TEXT,
  msg_type TEXT,
  content TEXT,
  sender TEXT,
  create_time INTEGER,
  raw TEXT,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, create_time DESC);
CREATE INDEX IF NOT EXISTS idx_messages_shop ON messages(shop_cipher, create_time DESC);

CREATE TABLE IF NOT EXISTS replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_cipher TEXT,
  conversation_id TEXT,
  trigger_message_id TEXT,
  draft TEXT,
  final_text TEXT,
  confidence REAL,
  mode TEXT,
  status TEXT,
  created_at INTEGER,
  sent_at INTEGER
);

CREATE TABLE IF NOT EXISTS shop_products (
  id TEXT PRIMARY KEY,
  title TEXT,
  sku TEXT,
  price REAL,
  stock INTEGER,
  status TEXT,
  updated_at INTEGER,
  synced_at INTEGER
);

CREATE TABLE IF NOT EXISTS shop_statements (
  id TEXT PRIMARY KEY,
  statement_time INTEGER,
  status TEXT,
  amount REAL,
  currency TEXT,
  synced_at INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  shop_cipher TEXT,
  status TEXT,
  status_code INTEGER,
  create_time INTEGER,
  update_time INTEGER,
  amount REAL,
  currency TEXT,
  sample INTEGER DEFAULT 0,
  cancelled INTEGER DEFAULT 0,
  affiliate INTEGER DEFAULT 0,
  ad INTEGER DEFAULT 0,
  product_name TEXT,
  seller_sku TEXT,
  buyer TEXT,
  synced_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orders_create_time ON orders(create_time);

CREATE TABLE IF NOT EXISTS order_lines (
  order_id TEXT,
  sku TEXT,
  product_name TEXT,
  quantity INTEGER,
  unit_price REAL,
  amount REAL,
  create_time INTEGER,
  PRIMARY KEY (order_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_order_lines_time ON order_lines(create_time);

CREATE TABLE IF NOT EXISTS return_orders (
  return_id TEXT PRIMARY KEY,
  order_id TEXT,
  status TEXT,
  return_type TEXT,
  reason TEXT,
  reason_text TEXT,
  refund_total REAL,
  currency TEXT,
  create_time INTEGER,
  update_time INTEGER,
  tracking_number TEXT,
  shipping_provider TEXT,
  handover_method TEXT,
  seller_sku TEXT,
  product_name TEXT,
  product_image TEXT,
  seller_action TEXT,
  synced_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_returns_time ON return_orders(create_time);
CREATE INDEX IF NOT EXISTS idx_returns_order ON return_orders(order_id);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at INTEGER,
  event_type TEXT,
  shop_id TEXT,
  verified INTEGER,
  payload TEXT
);
`

function safeParseJson(text) {
  try { return JSON.parse(text) } catch { return null }
}

export function openStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const file = path.join(dataDir, 'shop.db')
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  // 面板与同步脚本会同时写库，给锁等待时间，避免 database is locked
  db.exec('PRAGMA busy_timeout = 15000')
  db.exec(SCHEMA)
  // 迁移：保存订单金额明细（用于还原「客户支付的金额」面板）
  try { db.exec('ALTER TABLE orders ADD COLUMN payment_json TEXT') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN image TEXT') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE order_lines ADD COLUMN image TEXT') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE return_orders ADD COLUMN evidence_images TEXT') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE return_orders ADD COLUMN customer_note TEXT') } catch { /* 已存在 */ }
  try { db.exec("ALTER TABLE orders ADD COLUMN creator_name TEXT DEFAULT ''") } catch { /* 已存在 */ }
  try { db.exec("ALTER TABLE orders ADD COLUMN content_type TEXT DEFAULT ''") } catch { /* 已存在 */ }
  // 发货截止时间（SLA）：rts_sla_time = 卖家最迟发货时间（Ready To Ship），tts_sla_time = TikTok 揽收 SLA
  try { db.exec('ALTER TABLE orders ADD COLUMN rts_sla_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN tts_sla_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN delivery_sla_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN collection_due_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN cancel_order_sla_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }
  try { db.exec('ALTER TABLE orders ADD COLUMN paid_time INTEGER DEFAULT 0') } catch { /* 已存在 */ }

  const upsertShop = (shop) => {
    db.prepare(`
      INSERT INTO shops (shop_cipher, shop_id, seller_name, region, access_token, access_expire_at,
                         refresh_token, refresh_expire_at, authorized_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(shop_cipher) DO UPDATE SET
        shop_id = excluded.shop_id,
        seller_name = excluded.seller_name,
        region = excluded.region,
        access_token = excluded.access_token,
        access_expire_at = excluded.access_expire_at,
        refresh_token = excluded.refresh_token,
        refresh_expire_at = excluded.refresh_expire_at,
        authorized_at = excluded.authorized_at,
        status = excluded.status
    `).run(
      String(shop.shopCipher || ''),
      String(shop.shopId || ''),
      String(shop.sellerName || ''),
      String(shop.region || ''),
      String(shop.accessToken || ''),
      Number(shop.accessExpireAt) || 0,
      String(shop.refreshToken || ''),
      Number(shop.refreshExpireAt) || 0,
      String(shop.authorizedAt || new Date().toISOString()),
      'active',
    )
    return getShop(shop.shopCipher)
  }

  const getShop = (shopCipher) => {
    const row = db.prepare('SELECT * FROM shops WHERE shop_cipher = ?').get(String(shopCipher || ''))
    return row ? mapShop(row) : null
  }

  const listShops = () => db.prepare('SELECT * FROM shops ORDER BY authorized_at DESC').all().map(mapShop)

  const deleteShop = (shopCipher) => db.prepare('DELETE FROM shops WHERE shop_cipher = ?').run(String(shopCipher || ''))

  const touchShop = (shopCipher, { lastPollAt, lastError } = {}) => {
    db.prepare('UPDATE shops SET last_poll_at = COALESCE(?, last_poll_at), last_error = COALESCE(?, last_error) WHERE shop_cipher = ?')
      .run(lastPollAt ?? null, lastError === undefined ? null : String(lastError), String(shopCipher || ''))
  }

  const saveMessage = (message) => {
    const result = db.prepare(`
      INSERT OR IGNORE INTO messages
        (message_id, shop_cipher, conversation_id, direction, msg_type, content, sender, create_time, raw, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(message.messageId),
      String(message.shopCipher || ''),
      String(message.conversationId || ''),
      String(message.direction || 'in'),
      String(message.type || 'text'),
      String(message.content || ''),
      String(message.sender || ''),
      Number(message.createTime) || Date.now(),
      message.raw ? JSON.stringify(message.raw) : null,
      Date.now(),
    )
    return Number(result.changes) > 0
  }

  const listMessages = ({ shopCipher = '', conversationId = '', limit = 50 } = {}) => {
    const clauses = []
    const params = []
    if (shopCipher) { clauses.push('shop_cipher = ?'); params.push(String(shopCipher)) }
    if (conversationId) { clauses.push('conversation_id = ?'); params.push(String(conversationId)) }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
    params.push(Math.max(1, Math.min(500, Number(limit) || 50)))
    return db.prepare(`SELECT * FROM messages${where} ORDER BY create_time DESC LIMIT ?`).all(...params).map((row) => ({
      messageId: row.message_id,
      shopCipher: row.shop_cipher,
      conversationId: row.conversation_id,
      direction: row.direction,
      type: row.msg_type,
      content: row.content,
      sender: row.sender,
      createTime: row.create_time,
    }))
  }

  const countMessages = () => Number(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n || 0)

  const logWebhook = ({ eventType = '', shopId = '', verified = false, payload = '' } = {}) =>
    db.prepare('INSERT INTO webhook_logs (received_at, event_type, shop_id, verified, payload) VALUES (?, ?, ?, ?, ?)')
      .run(Date.now(), String(eventType), String(shopId), verified ? 1 : 0, String(payload).slice(0, 20_000))

  const listWebhookLogs = (limit = 20) =>
    db.prepare('SELECT * FROM webhook_logs ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(200, Number(limit) || 20)))

  /** 按会话聚合最近消息（客服工作台左侧列表） */
  const listConversations = ({ limit = 50 } = {}) => {
    const rows = db.prepare(`
      SELECT conversation_id,
             shop_cipher,
             MAX(create_time) AS last_at,
             COUNT(*) AS total,
             SUM(CASE WHEN direction = 'in' THEN 1 ELSE 0 END) AS inbound
      FROM messages
      GROUP BY conversation_id
      ORDER BY last_at DESC
      LIMIT ?
    `).all(Math.max(1, Math.min(200, Number(limit) || 50)))
    return rows.map((row) => {
      const last = db.prepare('SELECT content, direction, sender, create_time FROM messages WHERE conversation_id = ? ORDER BY create_time DESC LIMIT 1')
        .get(row.conversation_id)
      return {
        conversationId: row.conversation_id,
        shopCipher: row.shop_cipher,
        lastAt: row.last_at,
        total: Number(row.total),
        inbound: Number(row.inbound),
        lastMessage: last ? last.content : '',
        lastDirection: last ? last.direction : 'in',
        buyer: last ? last.sender : '',
      }
    })
  }

  /** 记录一条回复（人工确认后/自动发送后都记） */
  const saveReply = ({ shopCipher = '', conversationId = '', triggerMessageId = '', draft = '', finalText = '', confidence = 0, mode = 'manual', status = 'sent' } = {}) =>
    db.prepare(`
      INSERT INTO replies (shop_cipher, conversation_id, trigger_message_id, draft, final_text, confidence, mode, status, created_at, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(shopCipher),
      String(conversationId),
      String(triggerMessageId),
      String(draft),
      String(finalText),
      Number(confidence) || 0,
      String(mode),
      String(status),
      Date.now(),
      status === 'sent' ? Date.now() : null,
    )

  const listReplies = (conversationId, limit = 20) =>
    db.prepare('SELECT * FROM replies WHERE conversation_id = ? ORDER BY id DESC LIMIT ?')
      .all(String(conversationId || ''), Math.max(1, Math.min(100, Number(limit) || 20)))
      .map((row) => ({
        id: row.id,
        conversationId: row.conversation_id,
        draft: row.draft,
        finalText: row.final_text,
        confidence: row.confidence,
        mode: row.mode,
        status: row.status,
        createdAt: row.created_at,
        sentAt: row.sent_at,
      }))

  const upsertOrder = (item) => db.prepare(`
    INSERT INTO orders (order_id, shop_cipher, status, status_code, create_time, update_time, amount, currency,
      sample, cancelled, affiliate, ad, product_name, seller_sku, buyer, synced_at, payment_json, image,
      creator_name, content_type,
      rts_sla_time, tts_sla_time, delivery_sla_time, collection_due_time, cancel_order_sla_time, paid_time)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET
      status = excluded.status, status_code = excluded.status_code, update_time = excluded.update_time,
      amount = excluded.amount, currency = excluded.currency, sample = excluded.sample,
      cancelled = excluded.cancelled,
      -- 达人/广告标记来自外部（结算流水 / 后台导表），同步订单时不能被覆盖回 0
      affiliate = CASE WHEN orders.affiliate = 1 THEN 1 ELSE excluded.affiliate END,
      ad = CASE WHEN orders.ad = 1 THEN 1 ELSE excluded.ad END,
      payment_json = COALESCE(excluded.payment_json, orders.payment_json),
      image = CASE WHEN COALESCE(excluded.image, '') != '' THEN excluded.image ELSE orders.image END,
      creator_name = CASE WHEN COALESCE(excluded.creator_name, '') != '' THEN excluded.creator_name ELSE orders.creator_name END,
      content_type = CASE WHEN COALESCE(excluded.content_type, '') != '' THEN excluded.content_type ELSE orders.content_type END,
      rts_sla_time = CASE WHEN COALESCE(excluded.rts_sla_time, 0) > 0 THEN excluded.rts_sla_time ELSE orders.rts_sla_time END,
      tts_sla_time = CASE WHEN COALESCE(excluded.tts_sla_time, 0) > 0 THEN excluded.tts_sla_time ELSE orders.tts_sla_time END,
      delivery_sla_time = CASE WHEN COALESCE(excluded.delivery_sla_time, 0) > 0 THEN excluded.delivery_sla_time ELSE orders.delivery_sla_time END,
      collection_due_time = CASE WHEN COALESCE(excluded.collection_due_time, 0) > 0 THEN excluded.collection_due_time ELSE orders.collection_due_time END,
      cancel_order_sla_time = CASE WHEN COALESCE(excluded.cancel_order_sla_time, 0) > 0 THEN excluded.cancel_order_sla_time ELSE orders.cancel_order_sla_time END,
      paid_time = CASE WHEN COALESCE(excluded.paid_time, 0) > 0 THEN excluded.paid_time ELSE orders.paid_time END,
      synced_at = excluded.synced_at
  `).run(
    String(item.order_id), String(item.shop_cipher || ''), String(item.status || ''), Number(item.status_code) || 0,
    Number(item.create_time) || 0, Number(item.update_time) || 0, Number(item.amount) || 0, String(item.currency || 'GBP'),
    item.sample ? 1 : 0, item.cancelled ? 1 : 0, item.affiliate ? 1 : 0, item.ad ? 1 : 0,
    String(item.product_name || ''), String(item.seller_sku || ''), String(item.buyer || ''), Date.now(),
    item.payment ? JSON.stringify(item.payment) : null,
    String(item.image || ''),
    String(item.creator_name || ''),
    String(item.content_type || ''),
    Number(item.rts_sla_time) || 0,
    Number(item.tts_sla_time) || 0,
    Number(item.delivery_sla_time) || 0,
    Number(item.collection_due_time) || 0,
    Number(item.cancel_order_sla_time) || 0,
    Number(item.paid_time) || 0,
  )

  /** 更新订单的达人 / 内容来源（来自后台导表，API 拿不到） */
  const setOrderAttribution = (orderId, { creatorName = '', contentType = '' } = {}) => {
    const id = String(orderId || '').trim()
    if (!id) return 0
    const result = db.prepare(
      "UPDATE orders SET creator_name = CASE WHEN ? != '' THEN ? ELSE creator_name END, content_type = CASE WHEN ? != '' THEN ? ELSE content_type END WHERE order_id = ?",
    ).run(String(creatorName || ''), String(creatorName || ''), String(contentType || ''), String(contentType || ''), id)
    return Number(result.changes) || 0
  }

  /** 某天按达人聚合的销量榜 */
  const creatorLeaderboard = ({ fromSec = 0, toSec = 0, limit = 60 } = {}) => {
    const rows = db.prepare(`
      SELECT creator_name AS creator,
             COUNT(*) AS orders,
             SUM(CASE WHEN cancelled = 0 AND sample = 0 THEN 1 ELSE 0 END) AS validOrders,
             SUM(CASE WHEN cancelled = 0 AND sample = 0 THEN amount ELSE 0 END) AS gmv,
             COUNT(DISTINCT seller_sku) AS skus,
             SUM(CASE WHEN content_type = 'live' THEN 1 ELSE 0 END) AS liveOrders,
             SUM(CASE WHEN content_type = 'video' THEN 1 ELSE 0 END) AS videoOrders
      FROM orders
      WHERE COALESCE(creator_name, '') != ''
        AND (? = 0 OR create_time >= ?)
        AND (? = 0 OR create_time < ?)
      GROUP BY creator_name
      ORDER BY validOrders DESC, gmv DESC
      LIMIT ?
    `).all(Number(fromSec) || 0, Number(fromSec) || 0, Number(toSec) || 0, Number(toSec) || 0, Number(limit) || 60)
    return rows.map((row) => ({
      creator: row.creator,
      orders: Number(row.orders) || 0,
      validOrders: Number(row.validOrders) || 0,
      gmv: Number(Number(row.gmv || 0).toFixed(2)),
      skus: Number(row.skus) || 0,
      liveOrders: Number(row.liveOrders) || 0,
      videoOrders: Number(row.videoOrders) || 0,
    }))
  }

  /** 某达人在时间窗内的 SKU 明细 */
  const creatorSkuBreakdown = ({ creator = '', fromSec = 0, toSec = 0 } = {}) => {
    const rows = db.prepare(`
      SELECT seller_sku AS sku, product_name AS name, COUNT(*) AS orders, SUM(amount) AS gmv
      FROM orders
      WHERE creator_name = ?
        AND (? = 0 OR create_time >= ?)
        AND (? = 0 OR create_time < ?)
      GROUP BY seller_sku
      ORDER BY orders DESC, gmv DESC
      LIMIT 100
    `).all(String(creator), Number(fromSec) || 0, Number(fromSec) || 0, Number(toSec) || 0, Number(toSec) || 0)
    return rows.map((row) => ({
      sku: row.sku || '',
      name: row.name || '',
      orders: Number(row.orders) || 0,
      gmv: Number(Number(row.gmv || 0).toFixed(2)),
    }))
  }

  /**
   * 待发货订单的最迟发货时间（rts_sla_time）列表。
   * 只取「未发货」状态的订单，按 deadline 升序（最先到期的排前面）。
   */
  const listDispatchDeadlines = ({ limit = 200, nowSec = 0 } = {}) => {
    const rows = db.prepare(`
      SELECT order_id, status, status_code, create_time, paid_time, amount, currency, product_name, seller_sku,
             rts_sla_time, tts_sla_time, delivery_sla_time, collection_due_time, cancel_order_sla_time
      FROM orders
      WHERE rts_sla_time > 0
        AND cancelled = 0
        AND status_code IN (100, 105, 111, 112)
      ORDER BY rts_sla_time ASC
      LIMIT ?
    `).all(Math.max(1, Math.min(1000, Number(limit) || 200)))
    return rows.map((row) => ({
      orderId: row.order_id,
      status: row.status,
      statusCode: row.status_code,
      createTime: Number(row.create_time) || 0,
      paidTime: Number(row.paid_time) || 0,
      amount: Number(row.amount) || 0,
      currency: row.currency || 'GBP',
      productName: row.product_name || '',
      sellerSku: row.seller_sku || '',
      rtsSlaTime: Number(row.rts_sla_time) || 0,
      ttsSlaTime: Number(row.tts_sla_time) || 0,
      deliverySlaTime: Number(row.delivery_sla_time) || 0,
      collectionDueTime: Number(row.collection_due_time) || 0,
      cancelOrderSlaTime: Number(row.cancel_order_sla_time) || 0,
      // 预售/长时效：发货窗 ≥ 7 天（正常 3-4 天）
      isPresale: (Number(row.rts_sla_time) - Number(row.paid_time || row.create_time)) >= 7 * 86400,
    }))
  }

  const countOrders = ({ fromSec = 0, toSec = 0 } = {}) => {
    const rows = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE create_time >= ? AND create_time < ?')
      .get(Number(fromSec) || 0, Number(toSec) || 4102444800).n
    return Number(rows || 0)
  }

  /** 读本地订单快照（create_time 升序，返回时可按需倒序） */
  const listOrders = ({ fromSec = 0, toSec = 0, limit = 5000 } = {}) =>
    db.prepare('SELECT * FROM orders WHERE create_time >= ? AND create_time < ? ORDER BY create_time ASC LIMIT ?')
      .all(Number(fromSec) || 0, Number(toSec) || 4102444800, Math.max(1, Math.min(100000, Number(limit) || 5000)))
      .map((row) => ({
        order_id: row.order_id,
        status: row.status,
        status_code: row.status_code,
        create_time: row.create_time,
        update_time: row.update_time,
        amount: row.amount,
        currency: row.currency,
        sample: Boolean(row.sample),
        cancelled: Boolean(row.cancelled),
        affiliate: Boolean(row.affiliate),
        ad: Boolean(row.ad),
        product_name: row.product_name,
        seller_sku: row.seller_sku,
        buyer: row.buyer,
        payment: row.payment_json ? safeParseJson(row.payment_json) : null,
        image: row.image || '',
        creator_name: row.creator_name || '',
        content_type: row.content_type || '',
        rts_sla_time: Number(row.rts_sla_time) || 0,
        tts_sla_time: Number(row.tts_sla_time) || 0,
        delivery_sla_time: Number(row.delivery_sla_time) || 0,
        collection_due_time: Number(row.collection_due_time) || 0,
        cancel_order_sla_time: Number(row.cancel_order_sla_time) || 0,
        paid_time: Number(row.paid_time) || 0,
      }))

  /** 批量写入订单的达人/广告标记（来源：statement_transactions 的佣金字段） */
  const markOrderFlags = (items = []) => {
    let changed = 0
    const stmt = db.prepare('UPDATE orders SET affiliate = ?, ad = ? WHERE order_id = ?')
    for (const item of items) {
      const info = stmt.run(item.affiliate ? 1 : 0, item.ad ? 1 : 0, String(item.orderId))
      changed += Number(info.changes) || 0
    }
    return changed
  }

  /** 把一批订单标记为达人/联盟订单（来自 /affiliate_seller 接口） */
  const markAffiliateOrders = (orderIds = []) => {
    let changed = 0
    const stmt = db.prepare('UPDATE orders SET affiliate = 1 WHERE order_id = ?')
    for (const id of orderIds) {
      const info = stmt.run(String(id))
      changed += Number(info.changes) || 0
    }
    return changed
  }

  /** 写入订单行（先删该单旧行，保证幂等） */
  const saveOrderLines = (orderId, lines = [], createTime = 0) => {
    db.prepare('DELETE FROM order_lines WHERE order_id = ?').run(String(orderId))
    const insert = db.prepare('INSERT OR REPLACE INTO order_lines (order_id, sku, product_name, quantity, unit_price, amount, create_time, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const line of lines) {
      const sku = String(line.sku || line.seller_sku || '').trim()
      if (!sku) continue
      // 兼容多种字段名：unit_price / sale_price；amount / sale_price
      const unitPrice = Number(line.unit_price != null ? line.unit_price : (line.sale_price != null ? line.sale_price : 0)) || 0
      const amount = Number(line.amount != null ? line.amount : (line.sale_price != null ? line.sale_price : 0)) || 0
      insert.run(
        String(orderId),
        sku,
        String(line.product_name || ''),
        Number(line.quantity) || 1,
        unitPrice,
        amount,
        Number(createTime) || 0,
        String(line.image || line.sku_image || ''),
      )
    }
  }

  /** SKU 销售聚合：销量 / GMV / 均价 / 最高价 / 最低价 */
  const skuSales = ({ fromSec = 0, toSec = 0, limit = 30 } = {}) =>
    db.prepare(`
      SELECT l.sku,
             MAX(l.product_name) AS product_name,
             SUM(l.quantity) AS quantity,
             SUM(l.amount) AS gmv,
             AVG(l.unit_price) AS avg_price,
             MAX(l.unit_price) AS max_price,
             MIN(l.unit_price) AS min_price,
             COUNT(*) AS orders
      FROM order_lines l
      JOIN orders o ON o.order_id = l.order_id
      WHERE l.create_time >= ? AND l.create_time < ?
        AND COALESCE(o.cancelled, 0) = 0
        AND COALESCE(o.sample, 0) = 0
        AND l.unit_price > 0
      GROUP BY l.sku
      ORDER BY gmv DESC
      LIMIT ?
    `).all(Number(fromSec) || 0, Number(toSec) || 4102444800, Math.max(1, Math.min(500, Number(limit) || 30)))
      .map((row) => ({
        sku: row.sku,
        productName: row.product_name || '',
        quantity: Number(row.quantity) || 0,
        gmv: Number(row.gmv) || 0,
        avgPrice: Number(row.avg_price) || 0,
        maxPrice: Number(row.max_price) || 0,
        minPrice: Number(row.min_price) || 0,
        orders: Number(row.orders) || 0,
      }))

  /** 批量写入售后单 */
  const upsertReturns = (items = []) => {
    const stmt = db.prepare(`
      INSERT INTO return_orders (return_id, order_id, status, return_type, reason, reason_text,
        refund_total, currency, create_time, update_time, tracking_number, shipping_provider,
        handover_method, seller_sku, product_name, product_image, seller_action, synced_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(return_id) DO UPDATE SET
        status = excluded.status,
        reason = excluded.reason,
        reason_text = excluded.reason_text,
        refund_total = excluded.refund_total,
        update_time = excluded.update_time,
        tracking_number = excluded.tracking_number,
        shipping_provider = excluded.shipping_provider,
        seller_action = excluded.seller_action,
        synced_at = excluded.synced_at
    `)
    let changed = 0
    for (const item of items) {
      if (!item.returnId) continue
      stmt.run(
        item.returnId, item.orderId || '', item.status || '', item.returnType || '',
        item.reason || '', item.reasonText || '', Number(item.refundTotal) || 0, item.currency || 'GBP',
        Number(item.createTime) || 0, Number(item.updateTime) || 0, item.trackingNumber || '',
        item.shippingProvider || '', item.handoverMethod || '', item.sku || '', item.productName || '',
        item.productImage || '', item.sellerAction || '', Date.now(),
      )
      changed += 1
    }
    return changed
  }

  /** 读售后单（支持状态筛选、订单号搜索、时间范围） */
  const listReturns = ({ status = '', search = '', fromSec = 0, toSec = 0, limit = 500 } = {}) => {
    const where = []
    const params = []
    if (status) { where.push('status = ?'); params.push(status) }
    if (search) { where.push('(order_id LIKE ? OR return_id LIKE ? OR product_name LIKE ?)'); params.push('%' + search + '%', '%' + search + '%', '%' + search + '%') }
    if (fromSec) { where.push('create_time >= ?'); params.push(Number(fromSec)) }
    if (toSec) { where.push('create_time < ?'); params.push(Number(toSec)) }
    const sql = 'SELECT * FROM return_orders' + (where.length ? (' WHERE ' + where.join(' AND ')) : '') +
      ' ORDER BY create_time DESC LIMIT ?'
    params.push(Math.max(1, Math.min(2000, Number(limit) || 500)))
    const rows = db.prepare(sql).all(...params)
    return rows.map((row) => ({
      returnId: row.return_id,
      orderId: row.order_id,
      status: row.status,
      returnType: row.return_type,
      reason: row.reason,
      reasonText: row.reason_text,
      refundTotal: Number(row.refund_total) || 0,
      currency: row.currency || 'GBP',
      createTime: Number(row.create_time) || 0,
      updateTime: Number(row.update_time) || 0,
      trackingNumber: row.tracking_number || '',
      shippingProvider: row.shipping_provider || '',
      handoverMethod: row.handover_method || '',
      sku: row.seller_sku || '',
      productName: row.product_name || '',
      productImage: row.product_image || '',
      sellerAction: row.seller_action || '',
      evidenceImages: (() => {
        try { return JSON.parse(row.evidence_images || '[]') } catch { return [] }
      })(),
      customerNote: row.customer_note || '',
    }))
  }

  /**
   * 写入某订单的售后凭证图片与客户备注。
   * 图片只做标注（用户自己去后台核对），备注才是要展示+复制的重点。
   */
  const saveReturnEvidence = (orderId, images = [], note = '') => {
    const id = String(orderId || '').trim()
    if (!id) return 0
    const payload = JSON.stringify((images || []).slice(0, 12))
    const noteText = String(note || '')
    const result = db.prepare(
      "UPDATE return_orders SET evidence_images = ?, customer_note = CASE WHEN ? != '' THEN ? ELSE customer_note END WHERE order_id = ?",
    ).run(payload, noteText, noteText, id)
    return Number(result.changes) || 0
  }

  /**
   * 按订单号或售后单号写入备注/凭证图。
   * 如果本地还没有这条售后单（导出的表可能比 API 同步更全），就补建一行，
   * 保证导入的信息不会丢。
   */
  const saveReturnEvidenceByOrderOrReturn = (orderId, returnId, images = [], note = '') => {
    const order = String(orderId || '').trim()
    const ret = String(returnId || '').trim()
    if (!order && !ret) return 0
    const payload = JSON.stringify((images || []).slice(0, 12))
    const noteText = String(note || '')
    let existing = null
    if (ret) existing = db.prepare('SELECT return_id FROM return_orders WHERE return_id = ?').get(ret)
    if (!existing && order) existing = db.prepare('SELECT return_id FROM return_orders WHERE order_id = ?').get(order)
    if (existing) {
      const result = db.prepare(
        "UPDATE return_orders SET evidence_images = CASE WHEN ? != '[]' THEN ? ELSE evidence_images END, customer_note = CASE WHEN ? != '' THEN ? ELSE customer_note END WHERE return_id = ?",
      ).run(payload, payload, noteText, noteText, existing.return_id)
      return Number(result.changes) || 0
    }
    const insert = db.prepare(`
      INSERT INTO return_orders (return_id, order_id, status, return_type, reason, reason_text,
        refund_total, currency, create_time, update_time, tracking_number, shipping_provider,
        handover_method, seller_sku, product_name, product_image, seller_action, synced_at,
        evidence_images, customer_note)
      VALUES (?, ?, '', '', '', '', 0, 'GBP', 0, 0, '', '', '', '', '', '', '', ?, ?, ?)
    `).run(ret || ('imported-' + order), order, Date.now(), payload, noteText)
    return Number(insert.changes) || 0
  }

  const countReturns = () => Number(db.prepare('SELECT COUNT(*) AS n FROM return_orders').get().n || 0)

  /** 某买家的订单汇总（客服页用） */
  const buyerOrders = (buyerId, { limit = 5 } = {}) => {
    const id = String(buyerId || '').trim()
    if (!id) return { count: 0, gmv: 0, lastTime: 0, orders: [] }
    const summary = db.prepare(`
      SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS gmv, COALESCE(MAX(create_time), 0) AS last
      FROM orders WHERE buyer = ?
    `).get(id)
    const rows = db.prepare(`
      SELECT order_id, status, create_time, amount, currency, product_name, seller_sku
      FROM orders WHERE buyer = ? ORDER BY create_time DESC LIMIT ?
    `).all(id, Math.max(1, Math.min(20, Number(limit) || 5)))
    return {
      count: Number(summary?.n) || 0,
      gmv: Number(Number(summary?.gmv || 0).toFixed(2)),
      lastTime: Number(summary?.last) || 0,
      orders: rows.map((row) => ({
        orderId: row.order_id,
        status: row.status,
        createTime: Number(row.create_time) || 0,
        amount: Number(row.amount) || 0,
        currency: row.currency || 'GBP',
        productName: row.product_name || '',
        sku: row.seller_sku || '',
      })),
    }
  }

  /** 本地最新订单的 create_time（秒），用于增量同步 */
  const latestOrderTime = () => Number(db.prepare('SELECT MAX(create_time) AS t FROM orders').get().t || 0)

  const countOrderLines = ({ fromSec = 0, toSec = 0 } = {}) =>
    Number(db.prepare('SELECT COUNT(*) AS n FROM order_lines WHERE create_time >= ? AND create_time < ?')
      .get(Number(fromSec) || 0, Number(toSec) || 4102444800).n || 0)

  const upsertProduct = (item) => db.prepare(`
    INSERT INTO shop_products (id, title, sku, price, stock, status, updated_at, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title, sku = excluded.sku, price = excluded.price,
      stock = excluded.stock, status = excluded.status, updated_at = excluded.updated_at, synced_at = excluded.synced_at
  `).run(String(item.id), String(item.title || ''), String(item.sku || ''), Number(item.price) || 0,
    Number(item.stock) || 0, String(item.status || ''), Number(item.updatedAt) || 0, Date.now())

  const upsertStatement = (item) => db.prepare(`
    INSERT INTO shop_statements (id, statement_time, status, amount, currency, synced_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      statement_time = excluded.statement_time, status = excluded.status,
      amount = excluded.amount, currency = excluded.currency, synced_at = excluded.synced_at
  `).run(String(item.id), Number(item.time) || 0, String(item.status || ''), Number(item.amount) || 0,
    String(item.currency || 'GBP'), Date.now())

  const countSnapshot = () => ({
    products: Number(db.prepare('SELECT COUNT(*) AS n FROM shop_products').get().n || 0),
    statements: Number(db.prepare('SELECT COUNT(*) AS n FROM shop_statements').get().n || 0),
  })

  const listProductSnapshot = (limit = 200) =>
    db.prepare('SELECT * FROM shop_products ORDER BY synced_at DESC LIMIT ?').all(Math.max(1, Math.min(1000, Number(limit) || 200)))
      .map((row) => ({ id: row.id, title: row.title, sku: row.sku, price: row.price, stock: row.stock, status: row.status, updatedAt: row.updated_at }))

  const listStatementSnapshot = (limit = 200) =>
    db.prepare('SELECT * FROM shop_statements ORDER BY statement_time DESC LIMIT ?').all(Math.max(1, Math.min(1000, Number(limit) || 200)))
      .map((row) => ({ id: row.id, time: row.statement_time, status: row.status, amount: row.amount, currency: row.currency }))

  return {
    file,
    upsertOrder,
    saveOrderLines,
    skuSales,
    latestOrderTime,
    buyerOrders,
    upsertReturns,
    listReturns,
    countReturns,
    saveReturnEvidence,
    saveReturnEvidenceByOrderOrReturn,
    countOrderLines,
    markOrderFlags,
    markAffiliateOrders,
    countOrders,
    listDispatchDeadlines,
    setOrderAttribution,
    creatorLeaderboard,
    creatorSkuBreakdown,
    listOrders,
    upsertProduct,
    upsertStatement,
    countSnapshot,
    listProductSnapshot,
    listStatementSnapshot,
    listConversations,
    saveReply,
    listReplies,
    upsertShop,
    getShop,
    listShops,
    deleteShop,
    touchShop,
    saveMessage,
    listMessages,
    countMessages,
    logWebhook,
    listWebhookLogs,
    close: () => db.close(),
  }
}

function mapShop(row) {
  return {
    shopCipher: row.shop_cipher,
    shopId: row.shop_id,
    sellerName: row.seller_name,
    region: row.region,
    accessToken: row.access_token,
    accessExpireAt: row.access_expire_at,
    refreshToken: row.refresh_token,
    refreshExpireAt: row.refresh_expire_at,
    authorizedAt: row.authorized_at,
    status: row.status,
    lastPollAt: row.last_poll_at,
    lastError: row.last_error,
  }
}
