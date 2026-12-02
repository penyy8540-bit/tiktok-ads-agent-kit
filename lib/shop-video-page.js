/**
 * 定时发布页（8787 控制台）：新建任务、看队列、立即执行、取消。
 * 只负责渲染与交互，数据走 /api/video/*。
 */

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))

const STYLE = `
:root{--bg:#0b0d12;--panel:#141824;--line:#242a3a;--ink:#e8ecf6;--muted:#8f97a8;--accent:#4f7cff;--ok:#39c07a;--bad:#e04a4a;--warn:#e7a33c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.6 -apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
.wrap{max-width:1150px;margin:0 auto;padding:18px}
h1{font-size:18px;margin:0 0 10px}h2{font-size:13px;margin:0 0 10px;color:var(--muted);font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:14px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--muted)}
input,select,textarea{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font:12.5px inherit}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-size:11.5px}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;font-size:11px;border:1px solid var(--line)}
.tag.ok{color:var(--ok);border-color:rgba(57,192,122,.45)}
.tag.bad{color:var(--bad);border-color:rgba(224,74,74,.45)}
.tag.warn{color:var(--warn);border-color:rgba(231,163,60,.45)}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
a{color:var(--accent);text-decoration:none}
label{font-size:12px;color:var(--muted)}
`

export function renderVideoPage({ tasks = [], shop = {}, now = Date.now() } = {}) {
  const statusTag = (status) => {
    const map = { pending: 'warn', running: '', published: 'ok', failed: 'bad', cancelled: '', simulated: 'ok' }
    const label = { pending: '等待中', running: '发布中', published: '已发布', failed: '失败', cancelled: '已取消', simulated: '演练完成' }[status] || status
    return `<span class="tag ${map[status] || ''}">${label}</span>`
  }
  const rows = tasks.map((task) => {
    const when = task.scheduledAt ? new Date(task.scheduledAt).toLocaleString('zh-CN') : '-'
    const countdown = task.scheduledAt > now && task.status === 'pending'
      ? Math.round((task.scheduledAt - now) / 60000) + ' 分钟后'
      : ''
    return `<tr>
      <td>${escapeHtml(task.title)}${task.dryRun ? ' <span class="tag">演练</span>' : ''}</td>
      <td class="mono">${escapeHtml((task.productTitle || task.productId || '-').slice(0, 24))}</td>
      <td class="mono">${escapeHtml((task.fileName || task.filePath || '').slice(-28))}</td>
      <td>${when} <span class="muted">${countdown}</span><div class="mono">${escapeHtml(task.timezone || '')}</div></td>
      <td>${statusTag(task.status)}${task.error ? `<div class="mono" style="color:var(--bad)">${escapeHtml(task.error.slice(0, 90))}</div>` : ''}</td>
      <td class="mono">${escapeHtml(task.videoId || task.fileId || '-')}</td>
      <td>
        <button class="ghost" data-run="${task.id}">立即发布</button>
        <button class="ghost" data-cancel="${task.id}">取消</button>
      </td>
    </tr>`
  }).join('')

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>定时发布</title><style>${STYLE}</style></head>
<body><div class="wrap">
  <h1>定时发布</h1>
  <div class="row" style="margin-bottom:12px">
    <a href="/">总览</a><a href="/cs">客服工作台</a><a href="/data">店铺数据</a><a href="/video">定时发布</a>
    <span class="muted">店铺：${escapeHtml(shop.sellerName || '-')} · 本机调度（每 30 秒检查一次）</span>
  </div>

  <div class="card">
    <h2>新建发布任务</h2>
    <div class="row">
      <label>视频文件<input id="fFile" placeholder="本地绝对路径，如 D:\\videos\\a.mp4" style="width:320px"></label>
      <label>标题<input id="fTitle" placeholder="视频标题" style="width:260px"></label>
    </div>
    <div class="row" style="margin-top:8px">
      <label>商品 ID<input id="fProduct" placeholder="可选，如 1730016130098043675" style="width:220px"></label>
      <label>商品标题<input id="fProductTitle" placeholder="可选" style="width:200px"></label>
      <label>日期<input type="date" id="fDate"></label>
      <label>时间<input type="time" id="fTime" value="10:00"></label>
      <label>时区
        <select id="fTz">
          <option value="Europe/London">Europe/London（英国）</option>
          <option value="Europe/Berlin">Europe/Berlin（德国）</option>
          <option value="Asia/Shanghai">Asia/Shanghai（中国）</option>
          <option value="America/New_York">America/New_York（美东）</option>
        </select>
      </label>
      <label><input type="checkbox" id="fDry" checked> 演练模式（只上传不发布）</label>
      <button id="btnCreate">加入队列</button>
    </div>
    <div class="muted" style="margin-top:8px;font-size:11.5px">
      限制：mp4、≤20MB、宽高比 9:16~16:9。到点后本机调度器会调用官方 API 发布（TikTok 不支持预约，只能到点调用）。
    </div>
  </div>

  <div class="card">
    <h2>任务队列（${tasks.length}）</h2>
    <table><thead><tr><th>标题</th><th>商品</th><th>文件</th><th>计划时间</th><th>状态</th><th>video_id / file_id</th><th>操作</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7" class="muted">还没有任务</td></tr>'}</tbody></table>
  </div>

<script>
const $ = (id) => document.getElementById(id);
const api = async (url, options) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + response.status));
  return data;
};
const today = new Date();
$('fDate').value = today.toISOString().slice(0, 10);

$('btnCreate').addEventListener('click', async () => {
  try {
    const result = await api('/api/video/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: $('fFile').value.trim(),
        title: $('fTitle').value.trim(),
        productId: $('fProduct').value.trim(),
        productTitle: $('fProductTitle').value.trim(),
        date: $('fDate').value,
        time: $('fTime').value,
        timezone: $('fTz').value,
        dryRun: $('fDry').checked,
      }),
    });
    location.reload();
    void result;
  } catch (error) { alert('创建失败：' + error.message); }
});

for (const button of document.querySelectorAll('[data-run]')) {
  button.addEventListener('click', async () => {
    if (!confirm('立即发布这条任务？')) return;
    try { await api('/api/video/tasks/' + button.dataset.run + '/run', { method: 'POST' }); location.reload(); }
    catch (error) { alert('执行失败：' + error.message); }
  });
}
for (const button of document.querySelectorAll('[data-cancel]')) {
  button.addEventListener('click', async () => {
    try { await api('/api/video/tasks/' + button.dataset.cancel + '/cancel', { method: 'POST' }); location.reload(); }
    catch (error) { alert('取消失败：' + error.message); }
  });
}
</script>
</div></body></html>`
}
