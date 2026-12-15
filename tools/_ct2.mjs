import fs from 'node:fs'

const steps = [
  { wait: 5000 },
  { evaluate: "(() => { window.__errs=[]; window.addEventListener('error',(e)=>window.__errs.push('ERR:'+e.message)); document.querySelector('[data-tab=realtime]')?.click(); return 'realtime'; })()" },
  { evaluate: "new Promise((resolve) => { const start = Date.now(); const t = setInterval(() => { if (document.querySelector('#rtTrendChart svg') || Date.now() - start > 60000) { clearInterval(t); resolve(true); } }, 700); })" },
  { wait: 1500 },
  { evaluate: "(() => ({ foot: (document.getElementById('rtTrendFoot')||{}).innerText?.replace(/\\n/g,' | '), cols: Array.from(document.querySelectorAll('#rtTrendFoot .rt-foot-col')).map(c => c.innerText.replace(/\\n/g,' / ')), errs: window.__errs }))()" },
  { evaluate: "(() => { const svg = document.querySelector('#rtTrendChart svg'); const rect = svg.getBoundingClientRect(); const hit = svg.querySelector('rect[fill=transparent]'); const r2 = hit.getBoundingClientRect(); hit.dispatchEvent(new MouseEvent('mousemove', { clientX: r2.left + r2.width * 0.3, clientY: r2.top + r2.height / 2, bubbles: true })); continue; })()" },
  { evaluate: "(() => { const tip = document.getElementById('rtTrendTip'); return { hidden: tip.hidden, text: tip.innerText?.replace(/\\n/g,' | '), shots: !!document.querySelector('#rtTrendChart svg') }; })()" }
]

fs.writeFileSync(process.argv[2], JSON.stringify(steps), 'utf8')
console.log('ok')
