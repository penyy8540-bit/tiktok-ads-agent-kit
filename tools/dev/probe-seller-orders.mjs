/**
 * 探查卖家中心订单页内部接口：找「佣金收款人 / 联盟达人」字段。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const profileDir = path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-ads', 'seller-profile')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9671
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const child = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled', '--lang=zh-CN',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, '--window-size=1500,1000',
  'about:blank',
], { stdio: 'ignore', windowsHide: true })

const hook = `(() => {
  window.__cap = [];
  const record = (url, text) => {
    try {
      if (!text || text.length < 20 || text.length > 4000000) return;
      const t = text.trim();
      if (t[0] !== '{' && t[0] !== '[') return;
      window.__cap.push({ url: String(url || '').slice(0, 200), json: JSON.parse(t) });
    } catch (e) {}
  };
  const f = window.fetch;
  if (f) window.fetch = function (...args) {
    const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
    return f.apply(this, args).then((r) => { try { r.clone().text().then((t) => record(url, t)).catch(() => {}); } catch (e) {} return r; });
  };
  const X = window.XMLHttpRequest; const open = X.prototype.open; const send = X.prototype.send;
  X.prototype.open = function (m, u, ...rest) { this.__u = u; return open.call(this, m, u, ...rest); };
  X.prototype.send = function (...args) {
    this.addEventListener('load', () => { try { record(this.__u, this.responseText); } catch (e) {} });
    return send.apply(this, args);
  };
})();`

try {
  // 等调试口就绪
  let ready = false
  for (let i = 0; i < 40 && !ready; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); ready = r.ok } catch { /* wait */ }
    if (!ready) await sleep(500)
  }
  if (!ready) throw new Error('Chrome 调试口没起来')

  let page = null
  for (let i = 0; i < 25 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    } catch { /* retry */ }
    if (!page) await sleep(400)
  }
  if (!page) throw new Error('找不到标签页')

  const socket = new WebSocket(page.webSocketDebuggerUrl)
  let nextId = 1
  const pending = new Map()
  const send = (method, params = {}, timeout = 20000) => new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('超时 ' + method)) } }, timeout)
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v) },
      reject: (e) => { clearTimeout(timer); reject(e) },
    })
    socket.send(JSON.stringify({ id, method, params }))
  })
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result)
    }
  })
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval 失败')
    return r.result?.value
  }

  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: hook })

  const home = 'https://seller-uk.tiktok.com/'
  await send('Page.navigate', { url: home }); await sleep(7000)
  const state = await evaluate(`(() => ({ url: location.href, login: /login|signin/i.test(location.href), title: document.title }))()`)
  console.log('首页:', JSON.stringify(state))

  // 点「订单」菜单进入订单管理
  const clicked = await evaluate(`(() => {
    const links = Array.from(document.querySelectorAll('a, button, [role=menuitem], [class*=menu]'));
    const target = links.find((el) => { const t = String(el.innerText || el.textContent || '').trim(); return t === '订单' || t.startsWith('订单'); });
    if (!target) return { clicked: false, texts: links.slice(0, 20).map((e) => String(e.innerText || '').trim()).filter(Boolean).slice(0, 15) };
    target.click();
    return { clicked: true, text: String(target.innerText || '').trim() };
  })()`)
  console.log('点订单菜单:', JSON.stringify(clicked))
  await sleep(8000)
  console.log('当前 URL:', await evaluate('location.href'))

  // 滚动加载
  for (let i = 0; i < 3; i += 1) { await evaluate('window.scrollTo(0, document.body.scrollHeight)').catch(() => {}); await sleep(1800) }

  const summary = await evaluate(`(() => {
    const caps = window.__cap || [];
    return {
      total: caps.length,
      urls: caps.slice(0, 30).map((c) => c.url),
      hasCreatorWord: caps.some((c) => /佣金收款人|联盟达人|收款人/.test(JSON.stringify(c.json))),
      hasKeyword: caps.map((c) => c.url).filter((u) => /affiliate|creator|order/i.test(u)).slice(0, 20),
    };
  })()`)
  console.log('拦截响应:', JSON.stringify(summary, null, 1))

  // 找一条带达人字段的记录
  const found = await evaluate(`(() => {
    const caps = window.__cap || [];
    const hits = [];
    const walk = (node, depth, orderId) => {
      if (!node || typeof node !== 'object' || depth > 10) return;
      if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1, orderId); return; }
      let id = orderId;
      for (const [k, v] of Object.entries(node)) {
        if (/^(order_?id|id)$/i.test(k) && /^\\d{15,22}$/.test(String(v))) id = String(v);
      }
      for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'string' && /收款人|达人|creator|affiliate/i.test(v) && v.length < 80) {
          hits.push({ orderId: id, key: k, value: v });
        }
        if (typeof v === 'object') walk(v, depth + 1, id);
      }
    };
    for (const c of caps) walk(c.json, 0, '');
    const seen = new Set();
    const unique = hits.filter((h) => { const k = h.key + '|' + h.value; if (seen.has(k)) return false; seen.add(k); return true; });
    return { hits: unique.slice(0, 30), keys: Array.from(new Set(Object.keys((caps[0] && caps[0].json) || {}))) };
  })()`)
  console.log('达人字段命中:', JSON.stringify(found, null, 1).slice(0, 3000))
} catch (error) {
  console.log('失败:', error.message)
} finally {
  try { child.kill() } catch { /* ignore */ }
  await sleep(600)
  process.exit(0)
}
