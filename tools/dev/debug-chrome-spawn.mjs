import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const port = 9444
const profileDir = path.join(os.tmpdir(), 'tt-dbg-' + Date.now())

const args = [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled', '--lang=en-GB',
  '--proxy-server=http://127.0.0.1:7890',
  '--remote-debugging-port=' + port,
  '--user-data-dir=' + profileDir,
  '--window-size=1400,1000',
  'about:blank',
]
console.log('启动 chrome…')
const child = spawn(chrome, args, { stdio: 'ignore', windowsHide: true, detached: false })
console.log('pid:', child.pid)
child.on('error', (e) => console.log('spawn error:', e.message))
child.on('exit', (code) => console.log('chrome exited:', code))

for (let attempt = 0; attempt < 40; attempt += 1) {
  await sleep(500)
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/json/version')
    if (response.ok) {
      const info = await response.json()
      console.log('CDP 就绪:', info.Browser, '| 用时', (attempt + 1) * 500, 'ms')
      break
    }
  } catch { /* not ready */ }
  if (attempt === 39) console.log('CDP 未就绪')
}

try {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  console.log('标签页数:', list.length, '| 类型:', list.map((t) => t.type).join(','))
  const page = list.find((t) => t.type === 'page')
  console.log('页面 ws:', page ? page.webSocketDebuggerUrl.slice(0, 60) + '…' : '无')

  if (page) {
    const socket = new WebSocket(page.webSocketDebuggerUrl)
    const opened = await new Promise((resolve) => {
      socket.addEventListener('open', () => resolve('open'), { once: true })
      socket.addEventListener('error', (e) => resolve('error: ' + (e.message || 'unknown')), { once: true })
      setTimeout(() => resolve('timeout'), 8000)
    })
    console.log('WebSocket:', opened)
    try { socket.close() } catch {}
  }
} catch (error) {
  console.log('列表失败:', error.message)
}

try { child.kill() } catch {}
await sleep(1000)
try { fs.rmSync(profileDir, { recursive: true, force: true }) } catch {}
console.log('完成')
