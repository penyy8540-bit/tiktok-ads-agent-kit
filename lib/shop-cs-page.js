/**
 * 客服工作台（可交互版）：会话列表 + 消息流 + 知识库草稿 + 发送。
 *
 * 页面只负责渲染与交互，数据全部走 /api/cs/* 接口：
 *   GET  /api/cs/conversations
 *   GET  /api/cs/messages?conversationId=…
 *   POST /api/cs/draft  { conversationId }
 *   POST /api/cs/send   { conversationId, text, confidence? }
 *   POST /api/cs/mock   生成演示会话（scope 未批时用于联调）
 */

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))

const STYLE = `
:root{--bg:#0b0d12;--panel:#141824;--line:#242a3a;--ink:#e8ecf6;--muted:#8f97a8;--accent:#4f7cff;--ok:#39c07a;--bad:#e04a4a;--warn:#e7a33c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:13px/1.6 -apple-system,'Segoe UI','Microsoft YaHei',sans-serif}
.wrap{max-width:1200px;margin:0 auto;padding:18px}
h1{font-size:18px;margin:0 0 10px}h2{font-size:12.5px;margin:0 0 10px;color:var(--muted);font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.muted{color:var(--muted)}.mono{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--muted)}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;font-size:11px;border:1px solid rgba(57,192,122,.45);color:var(--ok)}
.tag.warn{border-color:rgba(231,163,60,.5);color:#ffd694}
.tag.bad{border-color:rgba(224,74,74,.45);color:var(--bad)}
a{color:var(--accent);text-decoration:none}
button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
button:disabled{opacity:.5;cursor:not-allowed}
textarea{width:100%;background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px;font:12.5px/1.6 inherit;resize:vertical}
.conv{padding:9px 8px;border-bottom:1px solid var(--line);cursor:pointer;border-radius:8px}
.conv:hover{background:rgba(255,255,255,.03)}
.conv.active{background:rgba(79,124,255,.14)}
.msg{display:flex;margin:8px 0}
.msg.out{justify-content:flex-end}
.bubble{max-width:76%;padding:8px 11px;border-radius:10px;border:1px solid var(--line);background:var(--panel)}
.msg.out .bubble{background:rgba(79,124,255,.18)}
.thread{max-height:300px;overflow:auto;padding:4px 2px}
.grid{display:grid;grid-template-columns:290px 1fr;gap:14px}
`

export function renderCsWorkbench({ shop = {}, demo = true } = {}) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>客服工作台</title><style>${STYLE}</style></head>
<body><div class="wrap">
  <h1>客服工作台</h1>
  <div class="row" style="margin-bottom:12px">
    <a href="/">总览</a><a href="/cs">客服工作台</a><a href="/data">店铺数据</a>
    ${demo ? '<span class="tag warn">还没有真实消息（可点「生成演示会话」联调）</span>' : '<span class="tag">实时</span>'}
    <span class="muted">店铺：${escapeHtml(shop.sellerName || 'SUPERLEX UK')} · ${escapeHtml(shop.shopId || '-')}</span>
    <span class="sp" style="flex:1"></span>
    <button class="ghost" id="btnMock">生成演示会话</button>
    <button class="ghost" id="btnRefresh">刷新</button>
  </div>

  <div class="grid">
    <div class="card">
      <h2>会话 <span id="convCount" class="muted"></span></h2>
      <input id="search" placeholder="搜索买家 / 消息内容" style="width:100%;margin-bottom:8px;background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font:12.5px inherit">
      <div id="conversations"><div class="muted">加载中…</div></div>
      <h2 style="margin-top:14px">知识库 <span class="muted" id="kbCount"></span></h2>
      <div id="knowledge" class="muted" style="font-size:12px">加载中…</div>
    </div>

    <div class="card">
      <h2 id="threadTitle">请选择左侧会话</h2>
      <div class="thread" id="thread"></div>

      <h2 style="margin-top:14px">回复草稿 <span class="muted">（知识库生成，人工确认后发送）</span></h2>
      <textarea id="draft" rows="4" placeholder="点「生成草稿」，或直接输入要发送的内容…"></textarea>
      <div class="row" style="margin-top:8px">
        <button id="btnDraft">生成草稿</button>
        <button id="btnSend">确认并发送</button>
        <button class="ghost" id="btnHandoff">转人工</button>
        <button class="ghost" id="btnClear">清空</button>
        <span class="muted" id="status" style="font-size:11.5px"></span>
      </div>
      <div class="muted" id="meta" style="font-size:11.5px;margin-top:6px"></div>
    </div>
  </div>

<script>
const $ = (id) => document.getElementById(id);
const state = { conversationId: '', conversations: [], confidence: 0 };
const setStatus = (text, kind) => {
  const node = $('status');
  node.textContent = text || '';
  node.style.color = kind === 'bad' ? 'var(--bad)' : kind === 'ok' ? 'var(--ok)' : 'var(--muted)';
};
const api = async (path, options) => {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + response.status));
  return data;
};
const fmt = (ms) => new Date(ms).toLocaleString('zh-CN');

async function loadConversations() {
  try {
    const data = await api('/api/cs/conversations');
    state.conversations = data.conversations || [];
    $('convCount').textContent = '(' + state.conversations.length + ')';
    if (!state.conversations.length) {
      $('conversations').innerHTML = '<div class="muted">还没有会话。点右上角「生成演示会话」可以造两条测试对话。</div>';
      return;
    }
    $('conversations').innerHTML = state.conversations.map((item, index) => {
      const active = item.conversationId === state.conversationId ? ' active' : '';
      return '<div class="conv' + active + '" data-conv="' + item.conversationId + '">' +
        '<div class="row" style="justify-content:space-between"><b>' + (item.buyer || item.conversationId) + '</b>' +
        (item.inbound ? '<span class="tag">' + item.inbound + ' 条买家消息</span>' : '') + '</div>' +
        '<div class="muted" style="font-size:12px">' + (item.lastMessage || '').slice(0, 60) + '</div>' +
        '<div class="mono">' + fmt(item.lastAt) + '</div></div>';
    }).join('');
    for (const node of $('conversations').querySelectorAll('[data-conv]')) {
      node.addEventListener('click', () => selectConversation(node.dataset.conv));
    }
    if (!state.conversationId && state.conversations.length) selectConversation(state.conversations[0].conversationId);
  } catch (error) {
    $('conversations').innerHTML = '<div class="tag bad">加载失败：' + error.message + '</div>';
  }
}

async function selectConversation(conversationId) {
  state.conversationId = conversationId;
  for (const node of $('conversations').querySelectorAll('[data-conv]')) {
    node.classList.toggle('active', node.dataset.conv === conversationId);
  }
  $('threadTitle').textContent = '会话：' + conversationId;
  $('thread').innerHTML = '<div class="muted">加载消息…</div>';
  try {
    const data = await api('/api/cs/messages?conversationId=' + encodeURIComponent(conversationId));
    const messages = (data.messages || []).slice().reverse();
    $('thread').innerHTML = messages.length
      ? messages.map((message) => {
        const mine = message.direction === 'out';
        return '<div class="msg' + (mine ? ' out' : '') + '"><div class="bubble">' +
          '<div>' + (message.content || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</div>' +
          '<div class="mono">' + new Date(message.createTime).toLocaleTimeString('zh-CN') + ' · ' + (mine ? '我方' : '买家') + '</div></div></div>';
      }).join('')
      : '<div class="muted">该会话没有消息</div>';
    $('thread').scrollTop = $('thread').scrollHeight;
  void autoDraft();
  } catch (error) {
    $('thread').innerHTML = '<div class="tag bad">加载失败：' + error.message + '</div>';
  }
}

$('btnRefresh').addEventListener('click', () => { void loadConversations(); setStatus('已刷新', 'ok'); });

$('btnMock').addEventListener('click', async () => {
  setStatus('生成中…');
  try {
    await api('/api/cs/mock', { method: 'POST' });
    setStatus('演示会话已生成', 'ok');
    state.conversationId = '';
    await loadConversations();
  } catch (error) { setStatus('生成失败：' + error.message, 'bad'); }
});

$('btnDraft').addEventListener('click', async () => {
  if (!state.conversationId) return setStatus('先选一个会话', 'bad');
  setStatus('生成草稿…');
  try {
    const data = await api('/api/cs/draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: state.conversationId }),
    });
    $('draft').value = data.draft || '';
    state.confidence = data.confidence || 0;
    $('meta').textContent = '意图：' + (data.intent || '-') + ' · 置信度 ' + data.confidence + ' · 语言 ' + (data.lang || '-') +
      (data.hits && data.hits.length ? ' · 命中关键词：' + data.hits.join(', ') : ' · 未命中知识库（建议转人工）');
    setStatus(data.confidence >= 0.5 ? '草稿已生成，请人工确认后发送' : '置信度偏低，建议转人工', data.confidence >= 0.5 ? 'ok' : 'bad');
  } catch (error) { setStatus('生成失败：' + error.message, 'bad'); }
});

$('btnSend').addEventListener('click', async () => {
  if (!state.conversationId) return setStatus('先选一个会话', 'bad');
  const text = $('draft').value.trim();
  if (!text) return setStatus('内容为空', 'bad');
  setStatus('发送中…');
  try {
    const data = await api('/api/cs/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: state.conversationId, text, confidence: state.confidence }),
    });
    setStatus('已发送 ✅', 'ok');
    $('draft').value = '';
    await selectConversation(state.conversationId);
  } catch (error) {
    setStatus('发送失败：' + error.message, 'bad');
  }
});

$('btnHandoff').addEventListener('click', async () => {
  if (!state.conversationId) return setStatus('先选一个会话', 'bad');
  setStatus('转人工处理中…');
  try {
    await api('/api/cs/handoff', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: state.conversationId }),
    });
    setStatus('已转人工，后续消息不会自动回复', 'ok');
  } catch (error) { setStatus('转人工失败：' + error.message, 'bad'); }
});

$('btnClear').addEventListener('click', () => { $('draft').value = ''; $('meta').textContent = ''; setStatus(''); });

$('search').addEventListener('input', () => {
  const query = $('search').value.trim().toLowerCase();
  for (const node of $('conversations').querySelectorAll('[data-conv]')) {
    const text = (node.innerText || '').toLowerCase();
    node.style.display = !query || text.includes(query) ? '' : 'none';
  }
});

async function loadKnowledge() {
  try {
    const data = await api('/api/cs/knowledge');
    const list = data.knowledge || [];
    $('kbCount').textContent = '(' + list.length + ')';
    $('knowledge').innerHTML = list.map((item) =>
      '<div style="padding:3px 0;border-bottom:1px dashed var(--line)">' +
      '<b>' + item.intent + '</b> <span class="mono">' + item.keywords + ' 关键词</span></div>').join('');
  } catch (error) {
    $('knowledge').innerHTML = '<span class="tag bad">加载失败</span>';
  }
}

/** 选中会话后，如果草稿为空就自动生成一版（不覆盖用户已输入的内容） */
async function autoDraft() {
  if (!state.conversationId) return;
  if (($('draft').value || '').trim()) return;
  try {
    const data = await api('/api/cs/draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: state.conversationId }),
    });
    $('draft').value = data.draft || '';
    state.confidence = data.confidence || 0;
    $('meta').textContent = '意图：' + (data.intent || '-') + ' · 置信度 ' + data.confidence + ' · 语言 ' + (data.lang || '-') +
      (data.hits && data.hits.length ? ' · 命中关键词：' + data.hits.join(', ') : ' · 未命中知识库（建议转人工）');
    setStatus(data.confidence >= 0.5 ? '已自动生成草稿，请确认后发送' : '置信度偏低，建议转人工', data.confidence >= 0.5 ? 'ok' : 'bad');
  } catch { /* 自动草稿失败不打扰用户 */ }
}

void loadConversations();
void loadKnowledge();
</script>
</div></body></html>`
}
