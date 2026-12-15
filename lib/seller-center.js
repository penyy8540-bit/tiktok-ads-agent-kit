/**
 * 卖家中心（Seller Center）抓取：售后凭证图片这类 Open API 不提供的数据，
 * 用真实浏览器复用登录态抓内部接口响应。
 *
 * 设计：
 *  - 用一个专属浏览器 profile 目录（plugin-data/.../seller-profile）保存登录态，
 *    首次由用户手动登录，之后复用。
 *  - 抓取时无头启动同一 profile，在页面脚本前注入 fetch/XHR 钩子，
 *    把匹配 return/aftersale/refund 的响应全部截下来，再从 JSON 里递归找
 *    订单号 + 图片 URL 的配对。
 *  - 无第三方依赖：child_process 启浏览器 + 内置 WebSocket 连 CDP。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : '',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]

const RETURN_PATHS = [
  'https://seller-uk.tiktok.com/order/return/list',
  'https://seller-uk.tiktok.com/order/after_sale/list',
  'https://seller-uk.tiktok.com/compass/order/return',
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function findBrowser() {
  for (const candidate of CHROME_CANDIDATES) {
    if (!candidate) continue
    try { if (fs.existsSync(candidate)) return candidate } catch { /* ignore */ }
  }
  return ''
}

function captureHook() {
  return `(() => {
  window.__scCaptured = [];
  // 全量拦截 JSON：留言/凭证可能出现在任意接口里，不能只按 URL 关键字过滤
  const record = (url, text) => {
    try {
      if (!text || text.length < 20) return;
      if (text.length > 3000000) return;
      const trimmed = text.trim();
      if (trimmed[0] !== '{' && trimmed[0] !== '[') return;
      const json = JSON.parse(trimmed);
      window.__scCaptured.push({ url: String(url || '').slice(0, 300), json });
    } catch (e) {}
  };
  const originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (...args) {
      const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      return originalFetch.apply(this, args).then((response) => {
        try { response.clone().text().then((text) => record(url, text)).catch(() => {}); } catch (e) {}
        return response;
      });
    };
  }
  const OriginalXHR = window.XMLHttpRequest;
  if (OriginalXHR) {
    const open = OriginalXHR.prototype.open;
    OriginalXHR.prototype.open = function (method, url, ...rest) {
      this.__scUrl = url;
      return open.call(this, method, url, ...rest);
    };
    const sendMethod = OriginalXHR.prototype.send;
    OriginalXHR.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        try { record(this.__scUrl, this.responseText); } catch (e) {}
      });
      return sendMethod.apply(this, args);
    };
  }
})();`
}

async function waitDebugPort(port, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/json/version')
      if (response.ok) return true
    } catch { /* not ready */ }
    await sleep(400)
  }
  return false
}

function createCdp(socketUrl) {
  const socket = new WebSocket(socketUrl)
  let nextId = 1
  const pending = new Map()
  const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('CDP 超时：' + method)) }
    }, timeoutMs)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    try { socket.send(JSON.stringify({ id, method, params })) } catch (error) { clearTimeout(timer); pending.delete(id); reject(error) }
  })
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    }
  })
  return { socket, send, ready: new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  }) }
}

function launchBrowser({ browserPath, profileDir, port, headless, proxy }) {
  const args = [
    headless ? '--headless=new' : '--new-window',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--lang=zh-CN',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profileDir,
    '--window-size=1500,1000',
  ]
  if (proxy) args.push('--proxy-server=' + proxy)
  args.push('about:blank')
  return spawn(browserPath, args, { stdio: 'ignore', windowsHide: true })
}

/** 打开可见浏览器让用户登录卖家中心（登录态存进专属 profile） */
export function openSellerLogin({ profileDir, proxy, log = () => {} }) {
  const browserPath = findBrowser()
  if (!browserPath) throw new Error('没找到 Chrome/Edge')
  fs.mkdirSync(profileDir, { recursive: true })
  const port = 9666
  const child = launchBrowser({ browserPath, profileDir, port, headless: false, proxy })
  child.unref?.()
  log('[seller] 已打开浏览器，请在窗口里登录卖家中心')
  return { opened: true, profileDir, port }
}

/** 用同一 profile 无头打开，判断是否已登录 */
export async function checkSellerLogin({ profileDir, proxy }) {
  const browserPath = findBrowser()
  if (!browserPath) throw new Error('没找到 Chrome/Edge')
  if (!fs.existsSync(profileDir)) return { loggedIn: false, reason: '还没登录过' }
  const port = 9667
  const child = launchBrowser({ browserPath, profileDir, port, headless: true, proxy })
  let cdp = null
  try {
    if (!(await waitDebugPort(port))) throw new Error('浏览器启动超时')
    let page = null
    for (let i = 0; i < 20 && !page; i += 1) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
        page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      } catch { /* retry */ }
      if (!page) await sleep(400)
    }
    if (!page) throw new Error('找不到标签页')
    cdp = createCdp(page.webSocketDebuggerUrl)
    await cdp.ready
    await cdp.send('Page.enable')
    await cdp.send('Page.navigate', { url: 'https://seller-uk.tiktok.com/' })
    await sleep(6000)
    const result = await cdp.send('Runtime.evaluate', {
      expression: `(() => ({ url: location.href, title: document.title, hasLogin: /login|signin/i.test(location.href), bodyLen: document.body ? document.body.innerText.length : 0 }))()`,
      returnByValue: true,
    })
    const value = result.result?.value || {}
    return { loggedIn: !value.hasLogin && value.bodyLen > 200, url: value.url, title: value.title }
  } finally {
    try { cdp?.socket?.close() } catch { /* ignore */ }
    try { child.kill() } catch { /* ignore */ }
    await sleep(600)
  }
}

/**
 * 抓售后列表 + 凭证图片。
 * 打开卖家中心退货管理页，滚动加载，拦截内部接口响应，
 * 再从 JSON 里递归找出「订单号 ↔ 图片 URL」的配对。
 */
export async function scrapeSellerReturns({ profileDir, proxy, maxScrolls = 6, log = () => {} }) {
  const browserPath = findBrowser()
  if (!browserPath) throw new Error('没找到 Chrome/Edge')
  if (!fs.existsSync(profileDir)) throw new Error('还没登录卖家中心，请先点「登录卖家中心」')
  const port = 9668
  const child = launchBrowser({ browserPath, profileDir, port, headless: true, proxy })
  let cdp = null
  try {
    if (!(await waitDebugPort(port))) throw new Error('浏览器启动超时')
    let page = null
    for (let i = 0; i < 25 && !page; i += 1) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
        page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      } catch { /* retry */ }
      if (!page) await sleep(400)
    }
    if (!page) throw new Error('找不到标签页')
    cdp = createCdp(page.webSocketDebuggerUrl)
    await cdp.ready
    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed')
      return result.result?.value
    }

    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: captureHook() })

    let navigated = ''
    for (const url of RETURN_PATHS) {
      await cdp.send('Page.navigate', { url })
      await sleep(7000)
      const state = await evaluate('(() => ({ url: location.href, login: /login|signin/i.test(location.href), bodyLen: document.body ? document.body.innerText.length : 0 }))()')
      if (state && state.login) throw new Error('登录已失效，请重新点「登录卖家中心」')
      navigated = state ? state.url : url
      const captured = await evaluate('(window.__scCaptured || []).length')
      if (Number(captured) > 0) break
    }

    // 先滚一遍把列表加载出来
    for (let i = 0; i < Math.max(2, Math.min(maxScrolls, 4)); i += 1) {
      await evaluate('window.scrollTo(0, document.body.scrollHeight)').catch(() => {})
      await sleep(1800)
    }
    // 逐行点开详情（客户备注和凭证图只在这里出现）
    const clicked = await evaluate(`(() => {
      const candidates = Array.from(document.querySelectorAll('[class*="expand"], [class*="arrow"], [class*="detail-toggle"], [aria-label*="展开"], [aria-label*="expand"]'));
      const visible = candidates.filter((el) => el && el.offsetParent !== null).slice(0, 25);
      let count = 0;
      for (const el of visible) {
        try { el.click(); count += 1; } catch (e) {}
      }
      return count;
    })()`).catch(() => 0)
    log('[seller] 尝试展开 ' + (clicked || 0) + ' 行')
    await sleep(4000)
    // 再滚一遍确保懒加载的详情也进来
    for (let i = 0; i < 3; i += 1) {
      await evaluate('window.scrollBy(0, 900)').catch(() => {})
      await sleep(1500)
    }

    // 递归解析：按订单号收集「凭证图」和「客户备注」
    const parsed = await evaluate(`(() => {
      const captured = window.__scCaptured || [];
      const isOrderId = (value) => /^\\d{17,20}$/.test(String(value || ''));
      const isImage = (value) => typeof value === 'string' && /^https?:\\/\\//.test(value) && /\\.(jpg|jpeg|png|webp)/i.test(value.split('?')[0]);
      const noteKeyRe = /(remark|note|comment|message|desc|buyer|customer|text|reason|content|feedback|reply)/i;
      const looksLikeSentence = (value) => typeof value === 'string' && value.trim().length >= 12 && /[a-zA-Z\u4e00-\u9fa5]/.test(value) && !/^https?:/.test(value);
      const store = new Map();
      const ensure = (orderId) => {
        if (!store.has(orderId)) store.set(orderId, { orderId, images: new Set(), notes: new Set(), reasons: new Set() });
        return store.get(orderId);
      };
      const walk = (node, orderId, depth) => {
        if (!node || depth > 9) return;
        if (Array.isArray(node)) { for (const item of node) walk(item, orderId, depth + 1); return; }
        if (typeof node !== 'object') return;
        let local = orderId;
        for (const [key, value] of Object.entries(node)) {
          if (typeof value === 'string' && isOrderId(value) && /order/i.test(key)) local = value;
        }
        if (!local) return;
        const entry = ensure(local);
        for (const [key, value] of Object.entries(node)) {
          if (typeof value !== 'string') continue;
          if (isImage(value)) { entry.images.add(value); continue; }
          if (!looksLikeSentence(value)) continue;
          if (/reason_text/i.test(key)) { entry.reasons.add(value); continue; }
          if (noteKeyRe.test(key)) entry.notes.add(value);
        }
        for (const value of Object.values(node)) walk(value, local, depth + 1);
      };
      for (const entry of captured) walk(entry.json, '', 0);
      const results = [];
      for (const entry of store.values()) {
        if (!entry.images.size && !entry.notes.size && !entry.reasons.size) continue;
        results.push({
          orderId: entry.orderId,
          images: Array.from(entry.images).slice(0, 12),
          note: Array.from(entry.notes)[0] || '',
          notes: Array.from(entry.notes).slice(0, 5),
          reasonText: Array.from(entry.reasons)[0] || '',
        });
      }
      return { capturedResponses: captured.length, count: results.length, results: results.slice(0, 400) };
    })()`)

    log('[seller] 拦截响应 ' + (parsed?.capturedResponses || 0) + ' 个，解析出 ' + (parsed?.count || 0) + ' 个订单的凭证')
    return { url: navigated, capturedResponses: parsed?.capturedResponses || 0, items: parsed?.results || [] }
  } finally {
    try { cdp?.socket?.close() } catch { /* ignore */ }
    try { child.kill() } catch { /* ignore */ }
    await sleep(600)
  }
}

/**
 * 抓订单的「佣金收款人 / 联盟达人」（API 不返回，只在卖家中心订单列表接口里）。
 * 复用同一套 CDP 拦截：打开订单管理页 → 收集所有 JSON → 递归找 订单号 ↔ 达人名。
 */
export async function scrapeSellerOrders({ profileDir, proxy, maxScrolls = 5, log = () => {} }) {
  const browserPath = findBrowser()
  if (!browserPath) throw new Error('没找到 Chrome/Edge')
  if (!fs.existsSync(profileDir)) throw new Error('还没登录卖家中心，请先在认证中心/售后管理点「登录卖家中心」')
  const port = 9669
  const child = launchBrowser({ browserPath, profileDir, port, headless: true, proxy })
  let cdp = null
  try {
    if (!(await waitDebugPort(port))) throw new Error('浏览器启动超时')
    let page = null
    for (let i = 0; i < 25 && !page; i += 1) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
        page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      } catch { /* retry */ }
      if (!page) await sleep(400)
    }
    if (!page) throw new Error('找不到标签页')
    cdp = createCdp(page.webSocketDebuggerUrl)
    await cdp.ready
    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed')
      return result.result?.value
    }

    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: captureHook() })

    const orderPaths = [
      'https://seller-uk.tiktok.com/order/list',
      'https://seller-uk.tiktok.com/order/manage',
      'https://seller-uk.tiktok.com/order',
    ]
    const visited = []
    for (const url of orderPaths) {
      await cdp.send('Page.navigate', { url })
      await sleep(7000)
      const state = await evaluate('(() => ({ url: location.href, login: /login|signin/i.test(location.href), bodyLen: document.body ? document.body.innerText.length : 0 }))()')
      visited.push(state && state.url)
      if (state && state.login) throw new Error('登录已失效，请重新点「登录卖家中心」')
      const captured = await evaluate('(window.__scCaptured || []).length')
      if (Number(captured) > 0) break
    }

    for (let i = 0; i < maxScrolls; i += 1) {
      await evaluate('window.scrollTo(0, document.body.scrollHeight)').catch(() => {})
      await sleep(1800)
    }

    // 递归解析：订单号 ↔ 达人/收款人名字 ↔ 来源（视频/直播）
    const parsed = await evaluate(`(() => {
      const captured = window.__scCaptured || [];
      const isOrderId = (value) => /^\\d{15,22}$/.test(String(value || ''));
      const store = new Map();
      const ensure = (orderId) => {
        if (!store.has(orderId)) store.set(orderId, { orderId, creators: new Set(), contents: new Set() });
        return store.get(orderId);
      };
      const creatorKeyRe = /(creator|affiliate|kol|influencer|agent|payee|commission.*(name|user|nick)|达人|收款人)/i;
      const contentKeyRe = /(content|source|anchor|live|video|类型|来源|场景)/i;
      const looksLikeName = (value) => typeof value === 'string' && value.trim().length >= 2 && value.trim().length <= 80 && !/^https?:/.test(value) && !/^\\d+$/.test(value.trim());
      const walk = (node, orderId, depth) => {
        if (!node || depth > 10) return;
        if (Array.isArray(node)) { for (const item of node) walk(item, orderId, depth + 1); return; }
        if (typeof node !== 'object') return;
        let local = orderId;
        for (const [key, value] of Object.entries(node)) {
          if (typeof value === 'string' && isOrderId(value) && /(order|^id$)/i.test(key)) local = value;
        }
        if (!local) return;
        const entry = ensure(local);
        for (const [key, value] of Object.entries(node)) {
          if (typeof value !== 'string') continue;
          if (creatorKeyRe.test(key) && looksLikeName(value) && value.trim().length >= 3) entry.creators.add(value.trim());
          if (contentKeyRe.test(key)) {
            const lower = value.toLowerCase();
            if (value.includes('直播') || lower.includes('live')) entry.contents.add('live');
            else if (value.includes('视频') || lower.includes('video')) entry.contents.add('video');
          }
        }
        for (const value of Object.values(node)) walk(value, local, depth + 1);
      };
      for (const entry of captured) walk(entry.json, '', 0);
      const results = [];
      for (const item of store.values()) {
        if (!item.creators.size && !item.contents.size) continue;
        const creator = Array.from(item.creators).filter((name) => !/^\\d+$/.test(name))[0] || '';
        if (!creator && !item.contents.size) continue;
        results.push({ orderId: item.orderId, creator, contentType: Array.from(item.contents)[0] || '' });
      }
      return { capturedResponses: captured.length, count: results.length, results: results.slice(0, 2000) };
    })()`)

    log('[seller] 订单接口拦截 ' + (parsed?.capturedResponses || 0) + ' 个，解析出 ' + (parsed?.count || 0) + ' 单达人信息')
    return { url: visited.filter(Boolean).pop() || '', capturedResponses: parsed?.capturedResponses || 0, items: parsed?.results || [] }
  } finally {
    try { cdp?.socket?.close() } catch { /* ignore */ }
    try { child.kill() } catch { /* ignore */ }
    await sleep(600)
  }
}
