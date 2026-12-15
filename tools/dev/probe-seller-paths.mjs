/**
 * 快速探测卖家中心订单页的实际 URL（试多个路径，看哪个有内容 + 拦截到订单接口）。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'

const profileDir = path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-ads', 'seller-profile')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9672
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const child = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled', '--lang=zh-CN',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`, '--window-size=1500,1000',
  'about:blank',
], { stdio: 'ignore', windowsHide: true })

try {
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
  const send = (method, params = {}, timeout = 25000) => new Promise((resolve, reject) => {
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

  const candidates = [
    'https://seller-uk.tiktok.com/order/list',
    'https://seller-uk.tiktok.com/order/manage',
    'https://seller-uk.tiktok.com/order',
  ]
  for (const url of candidates) {
    await send('Page.navigate', { url })
    await sleep(6000)
    const state = await evaluate(`(() => ({
      url: location.href, title: document.title,
      len: document.body ? document.body.innerText.length : 0,
      frames: window.frames ? window.frames.length : 0,
      sample: document.body ? document.body.innerText.slice(0, 160).replace(/\\s+/g, ' ') : '',
    }))()`)
    console.log(url, '->', JSON.stringify(state))
  }
} catch (error) {
  console.log('失败:', error.message)
} finally {
  try { child.kill() } catch { /* ignore */ }
  await sleep(600)
  process.exit(0)
}
