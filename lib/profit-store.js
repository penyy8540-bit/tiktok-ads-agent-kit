/**
 * 利润数据存储：来自「TikTok日报表_结果.xlsx」的 SKU × 天 P&L。
 *
 * 单独用一个 profit.db，避免和 tiktok-shop 的订单库耦合
 * （日报表可能来自不同系统、不同人维护，更新节奏也不同）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const NUMERIC_FIELDS = [
  'aovUsd', 'revenueExTax', 'revenueIncTax', 'cif', 'purchaseCost', 'firstLegCost',
  'lastMile', 'storage', 'adGmv', 'affiliateGmv', 'organicGmv', 'qty', 'sampleQty',
  'adOrders', 'affiliateOrders', 'miscFee', 'fxLoss', 'refundEstimate', 'smartMarketing',
  'platformCommission', 'affiliateCommission', 'adSpend', 'adRoi', 'adNetMargin',
  'sampleCost', 'affiliateRoi', 'affiliateNet', 'grossProfit', 'grossMargin',
  'agencyOrders', 'agencyCommission', 'agencyGmv', 'agencyNet', 'agencyRoi',
]

const FIELD_TO_COLUMN = {
  aovUsd: 'aov_usd',
  revenueExTax: 'revenue_ex_tax',
  revenueIncTax: 'revenue_inc_tax',
  cif: 'cif',
  purchaseCost: 'purchase_cost',
  firstLegCost: 'first_leg_cost',
  lastMile: 'last_mile',
  storage: 'storage',
  adGmv: 'ad_gmv',
  affiliateGmv: 'affiliate_gmv',
  organicGmv: 'organic_gmv',
  qty: 'qty',
  sampleQty: 'sample_qty',
  adOrders: 'ad_orders',
  affiliateOrders: 'affiliate_orders',
  miscFee: 'misc_fee',
  fxLoss: 'fx_loss',
  refundEstimate: 'refund_estimate',
  smartMarketing: 'smart_marketing',
  platformCommission: 'platform_commission',
  affiliateCommission: 'affiliate_commission',
  adSpend: 'ad_spend',
  adRoi: 'ad_roi',
  adNetMargin: 'ad_net_margin',
  sampleCost: 'sample_cost',
  affiliateRoi: 'affiliate_roi',
  affiliateNet: 'affiliate_net',
  grossProfit: 'gross_profit',
  grossMargin: 'gross_margin',
  agencyOrders: 'agency_orders',
  agencyCommission: 'agency_commission',
  agencyGmv: 'agency_gmv',
  agencyNet: 'agency_net',
  agencyRoi: 'agency_roi',
}

export function createProfitStore(dataDir) {
  const dbPath = path.join(dataDir, 'profit.db')
  // 懒加载：插件加载时不能占住文件句柄，否则测试/卸载删临时目录会 EPERM
  let db = null

  const ensureDb = () => {
    if (db) return db
    fs.mkdirSync(dataDir, { recursive: true })
    db = new DatabaseSync(dbPath)
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA busy_timeout = 15000')
    db.exec(`
    CREATE TABLE IF NOT EXISTS profit_daily (
      day TEXT NOT NULL,
      site TEXT NOT NULL DEFAULT '',
      shop TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL,
      currency TEXT DEFAULT 'USD',
      aov_usd REAL DEFAULT 0,
      revenue_ex_tax REAL DEFAULT 0,
      revenue_inc_tax REAL DEFAULT 0,
      cif REAL DEFAULT 0,
      purchase_cost REAL DEFAULT 0,
      first_leg_cost REAL DEFAULT 0,
      last_mile REAL DEFAULT 0,
      storage REAL DEFAULT 0,
      ad_gmv REAL DEFAULT 0,
      affiliate_gmv REAL DEFAULT 0,
      organic_gmv REAL DEFAULT 0,
      qty REAL DEFAULT 0,
      sample_qty REAL DEFAULT 0,
      ad_orders REAL DEFAULT 0,
      affiliate_orders REAL DEFAULT 0,
      misc_fee REAL DEFAULT 0,
      fx_loss REAL DEFAULT 0,
      refund_estimate REAL DEFAULT 0,
      smart_marketing REAL DEFAULT 0,
      platform_commission REAL DEFAULT 0,
      affiliate_commission REAL DEFAULT 0,
      ad_spend REAL DEFAULT 0,
      ad_roi REAL DEFAULT 0,
      ad_net_margin REAL DEFAULT 0,
      sample_cost REAL DEFAULT 0,
      affiliate_roi REAL DEFAULT 0,
      affiliate_net REAL DEFAULT 0,
      gross_profit REAL DEFAULT 0,
      gross_margin REAL DEFAULT 0,
      agency_orders REAL DEFAULT 0,
      agency_commission REAL DEFAULT 0,
      agency_gmv REAL DEFAULT 0,
      agency_net REAL DEFAULT 0,
      agency_roi REAL DEFAULT 0,
      imported_at INTEGER DEFAULT 0,
      PRIMARY KEY (day, site, shop, sku)
    );
    CREATE INDEX IF NOT EXISTS idx_profit_day ON profit_daily(day);
    CREATE INDEX IF NOT EXISTS idx_profit_sku ON profit_daily(sku);

    CREATE TABLE IF NOT EXISTS profit_imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT,
      imported_at INTEGER,
      rows INTEGER,
      days INTEGER,
      note TEXT
    );
  `)
    return db
  }

  const columns = ['day', 'site', 'shop', 'sku', 'currency'].concat(NUMERIC_FIELDS.map((field) => FIELD_TO_COLUMN[field]))
  const placeholders = columns.map(() => '?').join(', ')
  const updates = columns
    .filter((column) => !['day', 'site', 'shop', 'sku'].includes(column))
    .map((column) => column + ' = excluded.' + column)
    .join(', ')
  const insertSql = `INSERT INTO profit_daily (${columns.join(', ')}, imported_at)
    VALUES (${placeholders}, ?)
    ON CONFLICT(day, site, shop, sku) DO UPDATE SET ${updates}, imported_at = excluded.imported_at`

  function upsertRows(rows = []) {
    const database = ensureDb()
    const statement = database.prepare(insertSql)
    let count = 0
    database.exec('BEGIN')
    try {
      for (const row of rows) {
        if (!row.day || !row.sku) continue
        const values = [
          String(row.day),
          String(row.site || ''),
          String(row.shop || ''),
          String(row.sku),
          String(row.currency || 'USD'),
        ]
        for (const field of NUMERIC_FIELDS) {
          const value = Number(row[field])
          values.push(Number.isFinite(value) ? value : 0)
        }
        values.push(Date.now())
        statement.run(...values)
        count += 1
      }
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
    return count
  }

  function recordImport({ source = '', rows = 0, days = 0, note = '' } = {}) {
    ensureDb().prepare('INSERT INTO profit_imports (source, imported_at, rows, days, note) VALUES (?, ?, ?, ?, ?)')
      .run(String(source), Date.now(), Number(rows) || 0, Number(days) || 0, String(note).slice(0, 300))
  }

  function lastImport() {
    const row = ensureDb().prepare('SELECT * FROM profit_imports ORDER BY imported_at DESC LIMIT 1').get()
    if (!row) return null
    return {
      source: row.source || '',
      importedAt: Number(row.imported_at) || 0,
      rows: Number(row.rows) || 0,
      days: Number(row.days) || 0,
      note: row.note || '',
    }
  }

  /** 概况：按天聚合 + 费用结构 + KPI */
  function overview({ from = '', to = '', site = '' } = {}) {
    const database = ensureDb()
    const where = []
    const params = []
    if (from) { where.push('day >= ?'); params.push(from) }
    if (to) { where.push('day <= ?'); params.push(to) }
    if (site) { where.push('site = ?'); params.push(site) }
    const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : ''

    const totals = database.prepare(`
      SELECT
        COUNT(*) AS rows,
        COUNT(DISTINCT day) AS dayCount,
        COUNT(DISTINCT sku) AS skuCount,
        SUM(revenue_ex_tax) AS revenueExTax,
        SUM(revenue_inc_tax) AS revenueIncTax,
        SUM(qty) AS qty,
        SUM(sample_qty) AS sampleQty,
        SUM(gross_profit) AS grossProfit,
        SUM(ad_spend) AS adSpend,
        SUM(ad_gmv) AS adGmv,
        SUM(affiliate_gmv) AS affiliateGmv,
        SUM(organic_gmv) AS organicGmv,
        SUM(platform_commission) AS platformCommission,
        SUM(affiliate_commission) AS affiliateCommission,
        SUM(agency_commission) AS agencyCommission,
        SUM(cif) AS cif,
        SUM(purchase_cost) AS purchaseCost,
        SUM(first_leg_cost) AS firstLegCost,
        SUM(last_mile) AS lastMile,
        SUM(storage) AS storage,
        SUM(refund_estimate) AS refundEstimate,
        SUM(fx_loss) AS fxLoss,
        SUM(misc_fee) AS miscFee,
        SUM(smart_marketing) AS smartMarketing,
        SUM(sample_cost) AS sampleCost
      FROM profit_daily ${whereSql}
    `).get(...params) || {}

    const byDay = database.prepare(`
      SELECT day,
             SUM(revenue_ex_tax) AS revenueExTax,
             SUM(gross_profit) AS grossProfit,
             SUM(ad_spend) AS adSpend,
             SUM(qty) AS qty,
             SUM(affiliate_gmv) AS affiliateGmv,
             SUM(organic_gmv) AS organicGmv
      FROM profit_daily ${whereSql}
      GROUP BY day ORDER BY day ASC
    `).all(...params).map((row) => ({
      day: row.day,
      revenueExTax: Number(row.revenueExTax) || 0,
      grossProfit: Number(row.grossProfit) || 0,
      adSpend: Number(row.adSpend) || 0,
      qty: Number(row.qty) || 0,
      affiliateGmv: Number(row.affiliateGmv) || 0,
      organicGmv: Number(row.organicGmv) || 0,
    }))

    const bySku = database.prepare(`
      SELECT sku,
             MAX(shop) AS shop,
             SUM(qty) AS qty,
             SUM(revenue_ex_tax) AS revenueExTax,
             SUM(gross_profit) AS grossProfit,
             SUM(ad_spend) AS adSpend,
             SUM(ad_gmv) AS adGmv,
             SUM(affiliate_gmv) AS affiliateGmv,
             SUM(organic_gmv) AS organicGmv,
             SUM(platform_commission) AS platformCommission,
             SUM(affiliate_commission) AS affiliateCommission,
             SUM(last_mile) AS lastMile,
             SUM(cif) AS cif
      FROM profit_daily ${whereSql}
      GROUP BY sku ORDER BY grossProfit DESC
    `).all(...params).map((row) => {
      const revenue = Number(row.revenueExTax) || 0
      const profit = Number(row.grossProfit) || 0
      const adSpend = Number(row.adSpend) || 0
      return {
        sku: row.sku,
        shop: row.shop || '',
        qty: Number(row.qty) || 0,
        revenueExTax: revenue,
        grossProfit: profit,
        grossMargin: revenue > 0 ? (profit / revenue) : 0,
        adSpend,
        adRoi: adSpend > 0 ? ((Number(row.adGmv) || 0) / adSpend) : 0,
        affiliateGmv: Number(row.affiliateGmv) || 0,
        organicGmv: Number(row.organicGmv) || 0,
        platformCommission: Number(row.platformCommission) || 0,
        affiliateCommission: Number(row.affiliateCommission) || 0,
        lastMile: Number(row.lastMile) || 0,
        cif: Number(row.cif) || 0,
      }
    })

    const days = database.prepare(`SELECT DISTINCT day FROM profit_daily ${whereSql} ORDER BY day ASC`).all(...params).map((row) => row.day)

    const number = (value) => Number(value) || 0
    return {
      totals: {
        rows: number(totals.rows),
        dayCount: number(totals.dayCount),
        skuCount: number(totals.skuCount),
        revenueExTax: number(totals.revenueExTax),
        revenueIncTax: number(totals.revenueIncTax),
        qty: number(totals.qty),
        sampleQty: number(totals.sampleQty),
        grossProfit: number(totals.grossProfit),
        adSpend: number(totals.adSpend),
        adGmv: number(totals.adGmv),
        affiliateGmv: number(totals.affiliateGmv),
        organicGmv: number(totals.organicGmv),
        platformCommission: number(totals.platformCommission),
        affiliateCommission: number(totals.affiliateCommission),
        agencyCommission: number(totals.agencyCommission),
        cif: number(totals.cif),
        purchaseCost: number(totals.purchaseCost),
        firstLegCost: number(totals.firstLegCost),
        lastMile: number(totals.lastMile),
        storage: number(totals.storage),
        refundEstimate: number(totals.refundEstimate),
        fxLoss: number(totals.fxLoss),
        miscFee: number(totals.miscFee),
        smartMarketing: number(totals.smartMarketing),
        sampleCost: number(totals.sampleCost),
      },
      byDay,
      bySku,
      days,
      sites: database.prepare('SELECT DISTINCT site FROM profit_daily ORDER BY site').all().map((row) => row.site).filter(Boolean),
      lastImport: lastImport(),
    }
  }

  function close() {
    try { db?.close() } catch { /* ignore */ }
    db = null
  }

  return { upsertRows, recordImport, lastImport, overview, close }
}
