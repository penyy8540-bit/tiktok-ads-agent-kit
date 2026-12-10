/**
 * 用真实 Chrome（无头）+ CDP 抓 TikTok 达人主页的作品列表。
 *
 * 为什么需要浏览器：TikTok 的 /api/post/item_list 需要 a_bogus 签名，
 * 纯 HTTP 请求拿不到数据。第三方工具（达人精灵等）要么逆向签名，要么跑真浏览器。
 * 这里走浏览器路线：在页面里挂 fetch/XHR 钩子，把 TikTok 自己带签名的请求响应截下来。
 *
 * 无第三方依赖：只用 node:child_process 启动 Chrome，用内置 WebSocket 连 CDP。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : '',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function findBrowser() {
  for (const candidate of CHROME_CANDIDATES) {
    if (!candidate) continue
    try { if (fs.existsSync(candidate)) return candidate } catch { /* ignore */ }
  }
  return ''
}

async function waitForDebugPort(port, timeoutMs = 25000) {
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

/** 在页面脚本执行前注入的钩子：把带签名的 item_list 响应截下来 */
const CAPTURE_HOOK = `(() => {
  window.__capturedPostLists = [];
  const record = (url, text) => {
    try {
      if (!url || String(url).indexOf('item_list') < 0) return;
      const json = JSON.parse(text);
      if (json && json.itemList) window.__capturedPostLists.push(json);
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
      this.__capturedUrl = url;
      return open.call(this, method, url, ...rest);
    };
    const sendMethod = OriginalXHR.prototype.send;
    OriginalXHR.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        try { record(this.__capturedUrl, this.responseText); } catch (e) {}
      });
      return sendMethod.apply(this, args);
    };
  }
})();`

function createCdp(socketUrl) {
  const socket = new WebSocket(socketUrl)
  let nextId = 1
  const pending = new Map()
  const send = (method, params = {}, timeoutMs = 15000) => new Promise((resolve, reject) => {
    const id = nextId++
    // 页面导航会让挂起的命令收不到响应，必须自带超时，否则抓取会永远卡住
    const timer = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        reject(new Error('CDP 命令超时：' + method))
      }
    }, timeoutMs)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    try {
      socket.send(JSON.stringify({ id, method, params }))
    } catch (error) {
      clearTimeout(timer)
      pending.delete(id)
      reject(error)
    }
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
  return {
    socket,
    send,
    ready: new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    }),
  }
}

/**
 * 抓取一个达人的作品列表。
 * @param {string} handle 达人账号（可带 @）
 * @param {{proxy?: string, maxScrolls?: number, port?: number, log?: Function}} options
 */
export async function scrapeCreatorVideos(handleInput, options = {}) {
  const handle = String(handleInput || '').trim().replace(/^@/, '').replace(/^https?:\/\/[^/]+\//, '').split(/[/?]/)[0]
  if (!handle) throw new Error('请填达人账号，例如 @midlifemum_finds')
  const log = options.log || (() => {})
  const browserPath = findBrowser()
  if (!browserPath) throw new Error('没找到 Chrome/Edge，无法使用达人主页抓取')

  const port = Number(options.port) || 9333
  const maxScrolls = Math.max(0, Math.min(20, Number(options.maxScrolls) || 4))
  const profileDir = path.join(os.tmpdir(), 'tt-scrape-' + Date.now())
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--lang=en-GB',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profileDir,
    '--window-size=1400,1000',
  ]
  if (options.proxy) args.push('--proxy-server=' + options.proxy)
  args.push('about:blank')

  log('[scrape] 启动浏览器抓取 @' + handle + ' proxy=' + (options.proxy || '无') + ' port=' + port)
  const child = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true })
  let cdp = null
  try {
    const ready = await waitForDebugPort(port)
    if (!ready) throw new Error('浏览器启动超时')

    let page = null
    for (let attempt = 0; attempt < 30 && !page; attempt += 1) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
        page = list.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
      } catch { /* retry */ }
      if (!page) await sleep(400)
    }
    if (!page) throw new Error('找不到可用的浏览器标签页')

    cdp = createCdp(page.webSocketDebuggerUrl)
    await cdp.ready
    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed')
      return result.result?.value
    }

    const startedAt = Date.now()
    const budgetMs = 90000
    const overBudget = () => Date.now() - startedAt > budgetMs

    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: CAPTURE_HOOK })

    // 等页面上出现捕获结果：先直接加载，没抓到就滚动催一催，还不行就重载一次。
    const waitCaptured = async (timeoutMs) => {
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const count = await evaluate('(window.__capturedPostLists || []).length').catch(() => 0)
        if (Number(count) > 0) return true
        await sleep(900)
      }
      return false
    }

    const profileUrl = 'https://www.tiktok.com/@' + handle
    let captured = false
    for (let attempt = 0; attempt < 2 && !captured && !overBudget(); attempt += 1) {
      if (attempt === 0) await cdp.send('Page.navigate', { url: profileUrl })
      else await cdp.send('Page.reload', { ignoreCache: false })
      await sleep(attempt === 0 ? 7000 : 6000)
      captured = await waitCaptured(attempt === 0 ? 9000 : 12000)
      if (!captured) {
        // 滚动触发分页请求
        for (let i = 0; i < 3; i += 1) {
          await evaluate('window.scrollBy(0, 1600)').catch(() => {})
          await sleep(1800)
          captured = await waitCaptured(2000)
          if (captured) break
        }
      }
      if (!captured) {
        const diag = await evaluate(`(() => ({
          title: document.title,
          href: location.href,
          bodyLength: document.body ? document.body.innerText.length : 0,
          loginWall: !!document.querySelector('[data-e2e="login-modal"], [class*="login-container"]'),
          captcha: !!document.querySelector('[class*="captcha"], iframe[src*="captcha"]'),
          videoLinks: document.querySelectorAll('a[href*="/video/"]').length,
        }))()`).catch(() => null)
        log('[scrape] 页面状态: ' + JSON.stringify(diag))
      }
      log('[scrape] 第 ' + (attempt + 1) + ' 次加载 ' + (captured ? '已捕获' : '未捕获'))
    }

    // 多滚几屏，把更多作品拉进来
    if (captured) {
      for (let i = 0; i < maxScrolls && !overBudget(); i += 1) {
        await evaluate('window.scrollBy(0, 1800)').catch(() => {})
        await sleep(2000)
      }
    }

    const collected = await evaluate(`(() => {
      const lists = window.__capturedPostLists || [];
      const userInfo = (() => {
        try {
          const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
          if (!el) return null;
          const scope = (JSON.parse(el.textContent).__DEFAULT_SCOPE__ || {})['webapp.user-detail'];
          const user = scope && scope.userInfo && scope.userInfo.user;
          if (!user) return null;
          return { uniqueId: user.uniqueId, nickname: user.nickname, followerCount: user.followerCount, heartCount: user.heartCount, videoCount: user.videoCount };
        } catch (e) { return null; }
      })();
      const items = [];
      const seen = new Set();
      for (const list of lists) {
        for (const item of (list.itemList || [])) {
          const id = String(item.id || '');
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const stats = item.stats || {};
          items.push({
            videoId: id,
            desc: String(item.desc || '').slice(0, 300),
            plays: Number(stats.playCount) || 0,
            likes: Number(stats.diggCount) || 0,
            comments: Number(stats.commentCount) || 0,
            shares: Number(stats.shareCount) || 0,
            createTime: Number(item.createTime) || 0,
            cover: (item.video && item.video.cover) || '',
          });
        }
      }
      return { userInfo, items };
    })()`)

    const items = (collected && collected.items) || []
    log('[scrape] @' + handle + ' 抓到 ' + items.length + ' 个作品')
    return {
      handle,
      userInfo: collected && collected.userInfo,
      items: items.map((item) => ({
        ...item,
        url: 'https://www.tiktok.com/@' + handle + '/video/' + item.videoId,
      })),
    }
  } finally {
    try { cdp?.socket?.close() } catch { /* ignore */ }
    try { child.kill() } catch { /* ignore */ }
    // 等浏览器退出后删掉临时 profile
    await sleep(800)
    try { fs.rmSync(profileDir, { recursive: true, force: true }) } catch { /* 可能还被占用，忽略 */ }
  }
}
