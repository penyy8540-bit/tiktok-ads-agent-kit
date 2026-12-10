/**
 * 用 CDP 在 TikTok 达主页里挂 fetch/XHR 钩子，直接把 TikTok 自己的
 * /api/post/item_list 响应截下来（含完整 stats），不依赖签名。
 */
import fs from 'node:fs'

const handle = (process.argv[2] || 'midlifemum_finds').replace(/^@/, '')
const debugPort = Number(process.env.CDP_PORT || 9228)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  let page = null
  for (let attempt = 0; attempt < 40 && !page; attempt += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
      page = list.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
    } catch { /* not ready */ }
    if (!page) await sleep(500)
  }
  if (!page) throw new Error('chrome devtools not reachable')

  const socket = new WebSocket(page.webSocketDebuggerUrl)
  let nextId = 1
  const pending = new Map()
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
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
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval failed')
    return result.result?.value
  }

  await send('Page.enable')
  await send('Runtime.enable')

  // 关键：在页面脚本执行前注入钩子
  const hook = `
    (() => {
      window.__capturedPostLists = [];
      const record = (url, text) => {
        try {
          if (!url || url.indexOf('item_list') < 0) return;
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
    })();
  `
  await send('Page.addScriptToEvaluateOnNewDocument', { source: hook })

  await send('Page.navigate', { url: 'https://www.tiktok.com/@' + handle })
  await sleep(9000)

  // 滚动几屏，触发更多分页加载
  for (let i = 0; i < 4; i += 1) {
    await evaluate('window.scrollBy(0, 1800)')
    await sleep(2500)
  }

  const summary = await evaluate(`(() => {
    const lists = window.__capturedPostLists || [];
    const items = [];
    const seen = new Set();
    for (const list of lists) {
      for (const item of (list.itemList || [])) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push({
          id: item.id,
          desc: String(item.desc || '').slice(0, 80),
          plays: item.stats ? item.stats.playCount : null,
          likes: item.stats ? item.stats.diggCount : null,
          comments: item.stats ? item.stats.commentCount : null,
          shares: item.stats ? item.stats.shareCount : null,
          createTime: item.createTime || null,
          cover: item.video && item.video.cover ? item.video.cover : '',
        });
      }
    }
    return { capturedLists: lists.length, uniqueItems: items.length, items: items.slice(0, 40) };
  })()`)

  console.log('捕获到的接口响应数:', summary.capturedLists)
  console.log('去重作品数:', summary.uniqueItems)
  console.log('')
  for (const item of summary.items.slice(0, 10)) {
    console.log(' -', item.id, '| 播放', item.plays, '| 赞', item.likes, '| 评论', item.comments, '|', item.desc.slice(0, 40))
  }
  fs.writeFileSync(process.env.TEMP + '\\creator-items.json', JSON.stringify(summary, null, 1), 'utf8')
  console.log('')
  console.log('完整结果已写入 %TEMP%\\creator-items.json')
  socket.close()
}

main().catch((error) => { console.log('ERROR:', error.message); process.exit(1) })
