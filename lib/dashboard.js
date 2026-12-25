/**
 * Local dashboard for the TikTok Ads plugin.
 *
 * IA: 左侧账户选择（全选 = 合并，多选 = 分开对比）→ 展示台 KPI/趋势图 → 广告组
 * → 下钻到 SKU/素材 → 点击任意对象查看「按天涨幅曲线」。
 *
 * Runs a small HTTP server on 127.0.0.1 inside the DSH host and serves one
 * self-contained page (no build step, no CDN, hand-rolled SVG charts).
 */
import fs from 'node:fs'
import http from 'node:http'
import { URL } from 'node:url'

const PAGE = String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TikTok 广告监控台</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--bg:#0b0d12;--bg2:#11141c;--panel:#151926;--panel2:#1b2030;--line:#242a3a;--line2:#2f3648;
--ink:#e9ecf3;--muted:#8f97a8;--accent:#4f7cff;--good:#2fbf87;--warn:#e7a33c;--bad:#ef4d5a;--chip:#1e2432}
body{margin:0;background:var(--bg);color:var(--ink);font:13.5px/1.5 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.app{display:flex;min-height:100vh}
aside{width:236px;flex:0 0 236px;background:var(--bg2);border-right:1px solid var(--line);padding:18px 14px;position:sticky;top:0;height:100vh;overflow:auto}
.brand{display:flex;align-items:center;gap:9px;font-size:15px;font-weight:650;margin-bottom:18px}
.dot{width:9px;height:9px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent)}
h4{margin:18px 0 8px;font-size:11px;letter-spacing:.08em;color:var(--muted);text-transform:uppercase}
.acct{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:8px;cursor:pointer;color:var(--ink)}
.acct:hover{background:var(--panel)}
.acct input{accent-color:var(--accent)}
.acct small{color:var(--muted);margin-left:auto;font-size:11px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:var(--chip);color:var(--muted);cursor:pointer;font-size:12px}
.chip[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
nav{display:flex;flex-direction:column;gap:4px;margin-top:18px}
nav button{text-align:left;padding:9px 11px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--muted);cursor:pointer;font:inherit}
nav button[aria-current=true]{background:var(--panel);border-color:var(--line2);color:var(--ink)}
main{flex:1;padding:18px 22px;max-width:1560px}
.head{display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap}
.head h2{font-size:16px;margin:0;font-weight:600}
.head .sub{color:var(--muted);font-size:12px}
.head .sp{flex:1}
button.act{padding:7px 13px;border-radius:8px;border:1px solid var(--line2);background:var(--panel2);color:var(--ink);cursor:pointer;font:inherit}
button.act:hover{border-color:var(--accent)}
button.act.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.kpi{background:linear-gradient(180deg,var(--panel),#121622);border:1px solid var(--line);border-radius:12px;padding:13px 15px}
.kpi .k{color:var(--muted);font-size:11.5px}
.kpi .v{font-size:22px;font-weight:680;margin-top:3px;font-variant-numeric:tabular-nums}
.grid2{display:grid;grid-template-columns:1.55fr 1fr;gap:12px}
@media(max-width:1150px){.grid2{grid-template-columns:1fr}}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 15px;margin-bottom:12px}
.card h3{margin:0 0 10px;font-size:13px;font-weight:600;color:var(--ink);display:flex;align-items:center;gap:8px}
.card h3 .muted{color:var(--muted);font-weight:400;font-size:11.5px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:7px 9px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:360px}
th{color:var(--muted);font-weight:500;font-size:11.5px;position:sticky;top:0;background:var(--panel)}
tbody tr:hover{background:var(--panel2)}
tbody tr.click{cursor:pointer}
.num{text-align:right}
.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.empty{color:var(--muted);text-align:center;padding:22px 0;font-size:12.5px}
.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11.5px;border:1px solid var(--line2);background:var(--chip)}
.pill.critical{border-color:#5c2730;color:#ff9e9e;background:#2a1418}
.pill.warning{border-color:#5c4a24;color:#ffd694;background:#241f12}
.spark{width:96px;height:22px}
.charttip{position:fixed;z-index:80;display:none;pointer-events:none;background:rgba(11,14,20,.96);border:1px solid var(--line2);border-radius:9px;padding:7px 9px;font-size:11.5px;line-height:1.55;min-width:140px;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.charttip .t{color:var(--muted);margin-bottom:3px}
.charttip .r{display:flex;align-items:center;gap:6px;color:var(--muted)}
.charttip .r i{width:8px;height:8px;border-radius:2px;display:inline-block}
.charttip .r b{margin-left:auto;color:var(--ink);font-variant-numeric:tabular-nums}
.charttip .r.sep{border-top:1px solid var(--line);margin-top:4px;padding-top:4px}
.modal{position:fixed;inset:0;background:rgba(4,6,10,.72);display:none;align-items:center;justify-content:center;padding:24px;z-index:50}
.modal[open]{display:flex}
.sheet{background:var(--bg2);border:1px solid var(--line2);border-radius:14px;width:min(980px,96vw);max-height:88vh;overflow:auto;padding:18px 20px}
.sheet h3{margin:0 0 4px;font-size:15px}
.sheet .meta{color:var(--muted);font-size:12px;margin-bottom:12px}
.close{float:right;background:transparent;border:1px solid var(--line2);color:var(--muted);border-radius:8px;padding:4px 10px;cursor:pointer}
.chartwrap{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 6px 2px}
.legend{display:flex;gap:14px;flex-wrap:wrap;margin:6px 0 2px;color:var(--muted);font-size:11.5px}
.legend i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
footer{color:var(--muted);font-size:11.5px;margin-top:16px}
.loading{color:var(--muted);font-size:12px}
input{background:#0f1320;border:1px solid var(--line2);color:var(--ink);border-radius:8px;padding:6px 9px;font:inherit}
select{background:#0f1320;border:1px solid var(--line2);color:var(--ink);border-radius:8px;padding:6px 9px;font:inherit}
.aiLine{display:flex;gap:8px;padding:5px 0;border-bottom:1px dashed var(--line);font-size:12.5px}
.aiLine:last-child{border-bottom:0}
.aiLine .n{color:var(--muted);min-width:18px}
.aiTag{font-size:11px;padding:1px 7px;border-radius:6px;border:1px solid transparent;white-space:nowrap}
.aiTag.critical{background:#2a1418;border-color:#5c2730;color:#ff9e9e}
.aiTag.warning{background:#241f12;border-color:#5c4a24;color:#ffd694}
.aiTag.good{background:rgba(47,191,135,.15);border-color:rgba(47,191,135,.45);color:#8ce3bd}
.expFile{display:flex;align-items:center;gap:10px;font-size:12.5px;padding:4px 0}
.expFile .n{color:#9fb6ff;cursor:copy}
.warnCard{border-color:#5c4a24;background:#241f12}
.warnCard h3{color:#ffd694;margin-bottom:6px}
.horseGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
@media(max-width:1250px){.horseGrid{grid-template-columns:1fr}}
.horse{background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:10px}
.horse h4{margin:0 0 8px;font-size:12px;display:flex;align-items:center;gap:6px;text-transform:none;letter-spacing:0}
.horse h4 span{color:var(--muted);font-weight:400;margin-left:auto;font-size:11.5px}
.horseRow{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px dashed var(--line);font-size:11.5px}
.horseRow:last-child{border-bottom:0}
.horseRow .id{color:#9fb6ff;cursor:copy;font-variant-numeric:tabular-nums}
.horseRow .m{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums}
.horseRow .act{padding:1px 7px;font-size:11px}
.diagTag{font-size:11px;padding:1px 7px;border-radius:6px;border:1px solid transparent}
.diagTag.kill{background:#2a1418;border-color:#5c2730;color:#ff9e9e}
.diagTag.fix{background:#241f12;border-color:#5c4a24;color:#ffd694}
.diagTag.scale{background:rgba(47,191,135,.15);border-color:rgba(47,191,135,.45);color:#8ce3bd}
.diagTag.watch,.diagTag.ok{background:var(--chip);border-color:var(--line2);color:var(--muted)}
.filterbar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:9px 14px;margin:-4px 0 12px;background:rgba(17,20,28,.92);border:1px solid var(--line);border-radius:12px;backdrop-filter:blur(6px)}
.filterbar.faded{opacity:.45;pointer-events:none}
.tzClock{font-variant-numeric:tabular-nums;font-size:12px;color:#9fb6ff;background:rgba(79,124,255,.12);border:1px solid rgba(79,124,255,.35);border-radius:7px;padding:2px 8px;min-width:78px;text-align:center}
.bclock{margin-left:auto;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.fbgroup{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fblabel{color:var(--muted);font-size:11px;letter-spacing:.04em}
.fbDates{display:flex;align-items:center;gap:6px}
.fbDates input[type=date]{padding:4px 7px;font-size:12px}
.fbDates .act{padding:4px 10px;font-size:12px}
.fbHint{font-size:11.5px;margin-left:auto}
#accountList{gap:6px}
#accountList .acct{padding:4px 9px;border:1px solid var(--line);border-radius:999px;background:var(--chip);font-size:12px;color:var(--muted)}
#accountList .acct:has(input:checked){border-color:var(--accent);color:#fff;background:rgba(79,124,255,.16)}
#accountList .acct input{accent-color:var(--accent)}
#accountList .acct small{font-size:10.5px}
.board{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(max-width:1180px){.board{grid-template-columns:minmax(0,1fr)}}
@media(max-width:1250px){.board{grid-template-columns:1fr}}
.bcard{padding:12px 14px}
.bhead{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:nowrap}
.badge{font-size:11px;padding:1px 7px;border-radius:6px;border:1px solid transparent;font-weight:600;letter-spacing:.02em}
.badge.kind-account{background:rgba(79,124,255,.16);border-color:rgba(79,124,255,.5);color:#9fb6ff}
.badge.kind-campaign{background:rgba(47,191,135,.15);border-color:rgba(47,191,135,.45);color:#8ce3bd}
.badge.kind-items{background:rgba(231,163,60,.15);border-color:rgba(231,163,60,.45);color:#ffd08a}
.bkpis span{cursor:pointer;padding:3px 9px;border-radius:9px;border:1px solid transparent;transition:background .12s,border-color .12s}
.bkpis span:hover{background:rgba(255,255,255,.04)}
.bkpis span.on{border-color:var(--line2);background:rgba(79,124,255,.10)}
.bkpis span i:before{content:'';display:inline-block;width:9px;height:9px;border:1px solid var(--line2);border-radius:3px;margin-right:5px;vertical-align:-1px}
.bkpis span.on i:before{content:'✓';color:#fff;background:var(--accent);border-color:var(--accent);font-size:8px;line-height:9px;text-align:center}
.btitle{font-weight:600;font-size:13px;flex:1 1 auto;min-width:0;max-width:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bhead .act{padding:3px 8px;font-size:11.5px}
.bkpis{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:8px}
.bkpis span{display:flex;flex-direction:column;font-size:11.5px;color:var(--muted)}
.bkpis b{font-size:15px;color:var(--ink);font-variant-numeric:tabular-nums;margin-top:1px}
.blive{font-size:11.5px;color:var(--muted);margin:2px 0 0;font-variant-numeric:tabular-nums}
.expandedBox{margin-top:10px;border-top:1px solid var(--line);padding-top:8px}
#expandModal .sheet{max-height:92vh}
#expandBody .expandedTable{max-height:60vh}
.cardTz{flex:0 0 auto;margin-left:6px;padding:2px 6px;font-size:11px;border-radius:6px;max-width:120px}
.bsplit{display:grid;grid-template-columns:1.55fr minmax(0,1fr);gap:14px;margin-top:8px;align-items:start}
@media(max-width:1100px){.bsplit{grid-template-columns:1fr}}
.bleft{min-width:0}
.bright{min-width:0;border-left:1px solid var(--line);padding-left:14px}
@media(max-width:1100px){.bright{border-left:0;padding-left:0}}
.brightHead{font-size:12px;color:var(--muted);margin-bottom:6px}
.cmpDivider{display:none}
.cmpBtn{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--muted);background:transparent;border:1px solid var(--line2);border-radius:8px;padding:4px 10px;cursor:pointer;font-variant-numeric:tabular-nums;margin-left:auto;transition:background .15s,border-color .15s,color .15s}
.cmpBtn:hover{background:rgba(255,255,255,.05);color:var(--ink)}
.cmpBtn.on{color:#c7d6ff;border-color:rgba(79,124,255,.55);background:rgba(79,124,255,.12)}
.cmpChev{font-size:10px;opacity:.75}
.cmpEditor{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--muted);margin:0 0 4px;padding:6px 8px;border:1px dashed var(--line2);border-radius:8px}
.cmpEditor input{padding:2px 6px;font-size:11.5px;border-radius:6px;background:var(--panel2);color:var(--ink);border:1px solid var(--line)}
.boostPick{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;font-size:12px}
.boostPick select,.boostPick input{padding:4px 8px;border-radius:7px;background:var(--panel2);color:var(--ink);border:1px solid var(--line);font-size:12px}
.boostPick select{min-width:280px}
.boostPick input{min-width:220px}
.boostMini{display:flex;gap:16px;flex-wrap:wrap;margin:6px 0 8px;font-size:12px;color:var(--muted)}
.boostMini b{color:var(--ink);font-size:14px;font-variant-numeric:tabular-nums}
.boostBadge{font-size:11px;color:#ffd694;background:rgba(231,163,60,.12);border:1px solid rgba(231,163,60,.4);border-radius:7px;padding:1px 7px;white-space:nowrap}
.boostBadge.on{color:#ffb84d;border-color:rgba(231,163,60,.75)}
.boostPanel{margin-top:8px;border-top:1px dashed var(--line);padding-top:7px;font-size:11.5px}
.boostHead{display:flex;align-items:center;gap:8px;color:var(--muted);margin-bottom:5px}
.boostForm{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;padding:6px 8px;border:1px dashed var(--line2);border-radius:8px}
.boostForm input,.boostLink input{padding:2px 6px;font-size:11.5px;border-radius:6px;background:var(--panel2);color:var(--ink);border:1px solid var(--line)}
.boostForm input[type=number]{width:56px}
.boostRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:3px 0;border-bottom:1px dashed var(--line)}
.boostRow:last-of-type{border-bottom:0}
.boostWhen{color:#ffd694;font-variant-numeric:tabular-nums}
.boostDelta{color:var(--muted);margin-left:auto}
.boostLink{display:flex;align-items:center;gap:6px;margin-top:6px}
.boostLink input{flex:1;min-width:120px}
.cmpCumulative{margin-top:6px;padding-top:5px;border-top:1px dashed var(--line2)}
.cmpCumTitle{font-size:10.5px;color:var(--muted);margin-bottom:2px}
.chips .chip input{accent-color:var(--accent);margin:0}

/* ==================== 实时数据页 ==================== */
.rt-sku{display:inline-block;padding:0 5px;border-radius:4px;background:rgba(79,124,255,.16);color:#9db8ff;font-family:ui-monospace,Consolas,monospace;font-size:10.5px}
.rt-thumb{width:30px;height:30px;border-radius:7px;object-fit:cover;background:rgba(255,255,255,.06);flex:0 0 auto}
.rt-thumb-ph{display:inline-flex;align-items:center;justify-content:center;font-size:12px;color:#9db8ff;background:rgba(79,124,255,.18)}
.rt-status-txt{color:var(--muted)}
.rt-hover{position:fixed;z-index:120;width:308px;padding:12px 13px;border-radius:12px;
  background:rgba(15,19,28,.98);border:1px solid rgba(255,255,255,.13);
  box-shadow:0 18px 44px rgba(0,0,0,.62);pointer-events:none;font-size:12px}
.rt-hover-head{display:flex;gap:10px;align-items:flex-start}
.rt-hover-img{width:52px;height:52px;border-radius:9px;object-fit:cover;background:rgba(255,255,255,.06);flex:0 0 auto}
.rt-hover-title{min-width:0;flex:1}
.rt-hover-name{font-size:12px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rt-hover-meta{font-size:10.5px;color:var(--muted);margin-top:4px;display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.rt-hover-money{margin-top:10px;padding-top:9px;border-top:1px dashed rgba(255,255,255,.1);display:flex;flex-direction:column;gap:4px}
.rt-hover-money>div{display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted)}
.rt-hover-money b{font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
.rt-hover-money b.neg{color:#f08a8a}
.rt-hover-money .sum{margin-top:3px;padding-top:5px;border-top:1px solid rgba(255,255,255,.09);color:var(--ink);font-size:12px}
.rt-hover-money .rev{margin-top:2px;color:#7ef0b0}
.rt-hover-money .rev b{color:#7ef0b0;font-size:13px}
.rt-hover-foot{margin-top:9px;font-size:10px;color:var(--muted);text-align:right}
.rt-row{cursor:pointer;transition:background .12s ease}
.rt-row:hover{background:rgba(79,124,255,.08)}
.rt-modal{position:fixed;inset:0;background:rgba(4,6,10,.66);display:none;align-items:center;justify-content:center;z-index:80}
.rt-modal.on{display:flex}
.rt-modal-box{width:440px;max-width:92vw;max-height:86vh;overflow:auto;background:#12161f;border:1px solid var(--line);border-radius:14px;padding:16px 18px;box-shadow:0 22px 60px rgba(0,0,0,.6)}
.rt-modal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:13px}
.rt-modal-x{background:transparent;border:0;color:var(--muted);font-size:18px;cursor:pointer;line-height:1}
.rt-modal-sku{font-size:12px;color:var(--muted);margin-bottom:10px}
.rt-money{width:100%;border-collapse:collapse;font-size:12.5px}
.rt-money td{padding:6px 0;border-bottom:1px dashed rgba(255,255,255,.07)}
.rt-money td.num{text-align:right;font-variant-numeric:tabular-nums}
.rt-money tr.neg td.num{color:#f08a8a}
.rt-money tr.sub td{color:var(--muted)}
.rt-money tr.total td{font-weight:650;border-bottom:1px solid var(--line);padding-top:9px}
.rt-revenue{display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding:10px 12px;border-radius:10px;
  background:rgba(57,192,122,.1);border:1px solid rgba(57,192,122,.35);font-size:12.5px}
.rt-revenue b{font-size:17px;color:#7ef0b0}
.rt-modal-note{font-size:10.5px;color:var(--muted);margin-top:8px;line-height:1.6}
.rt-modal-foot{font-size:11px;color:var(--muted);margin-top:8px}
.rt-sku-table{width:100%;border-collapse:collapse;font-size:12px}
.rt-sku-table th{text-align:left;color:var(--muted);font-size:10.5px;font-weight:600;padding:6px 8px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--panel);z-index:1}
.rt-sku-table td{padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
.rt-sku-table td.num,.rt-sku-table th.num{text-align:right;font-variant-numeric:tabular-nums}
.rt-sku-table tbody tr:hover{background:rgba(255,255,255,.03)}
.cs-main{display:grid;grid-template-columns:320px 1fr;gap:14px;align-items:start}
.cs-right{display:flex;flex-direction:column;gap:14px;min-width:0}
.cs-list-card{margin:0}
.cs-thread-card{margin:0;display:flex;flex-direction:column}
.cs-buyer-card{margin:0}
.cs-conv-list{display:flex;flex-direction:column;max-height:620px;overflow:auto}
.cs-conv{display:grid;grid-template-columns:38px 1fr auto;gap:9px;align-items:center;padding:9px 8px;border-radius:10px;cursor:pointer;border-bottom:1px solid var(--line)}
.cs-conv:hover{background:rgba(79,124,255,.08)}
.cs-conv.active{background:rgba(79,124,255,.16);border-bottom-color:transparent}
.cs-avatar{width:36px;height:36px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.08)}
.cs-avatar-ph{width:36px;height:36px;border-radius:50%;background:rgba(79,124,255,.25);display:flex;align-items:center;justify-content:center;font-size:13px;color:#9db8ff}
.cs-conv-mid{min-width:0}
.cs-conv-name{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cs-conv-last{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.cs-conv-right{text-align:right;white-space:nowrap}
.cs-conv-time{font-size:10px;color:var(--muted);font-family:ui-monospace,Consolas,monospace}
.cs-unread{display:inline-block;min-width:18px;padding:0 5px;border-radius:9px;background:#e04a4a;color:#fff;font-size:10px;line-height:17px;text-align:center;margin-top:3px}
.cs-thread{display:flex;flex-direction:column;gap:9px;max-height:560px;overflow:auto;padding:4px 2px}
.cs-msg{display:flex;gap:8px;align-items:flex-end}
.cs-msg.out{flex-direction:row-reverse}
.cs-bubble{max-width:74%;padding:8px 11px;border-radius:11px;border:1px solid var(--line);background:var(--panel);font-size:12.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
.cs-msg.out .cs-bubble{background:rgba(79,124,255,.18);border-color:rgba(79,124,255,.35)}
.cs-msg-time{font-size:9.5px;color:var(--muted);margin-bottom:3px;font-family:ui-monospace,Consolas,monospace}
.cs-msg-limited{align-self:center;max-width:82%;text-align:center;font-size:11px;color:#e7a33c;
  background:rgba(231,163,60,.08);border:1px dashed rgba(231,163,60,.4);border-radius:8px;padding:6px 12px;
  display:flex;flex-direction:column;gap:2px}
.cs-limited-hint{font-size:10px;color:var(--muted)}
.cs-limited-order{font-size:11px;color:#9db8ff;font-family:ui-monospace,Consolas,monospace}
.cs-loadmore-wrap{padding:8px 4px 2px}
.cs-msg-system{align-self:center;max-width:80%;text-align:center;font-size:10.5px;color:var(--muted);
  background:rgba(255,255,255,.03);border:1px dashed var(--line);border-radius:8px;padding:4px 10px;line-height:1.5}
.cs-msg-who{font-size:10px;color:var(--muted);margin-bottom:2px}
.cs-buyer{font-size:12.5px;display:flex;flex-direction:column;gap:10px}
.cs-buyer-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.cs-buyer-facts{display:flex;gap:18px;flex-wrap:wrap;margin-left:auto}
.cs-buyer-facts>div{display:flex;flex-direction:column;gap:2px;font-size:11px}
.cs-buyer-facts b{font-size:13px;font-weight:600}
.cs-order-list{border-top:1px dashed var(--line);padding-top:8px}
.cs-order-title{font-size:11px;color:var(--muted);margin-bottom:5px}
.cs-order-row{display:grid;grid-template-columns:74px 1fr auto auto;gap:10px;align-items:center;
  font-size:11.5px;padding:4px 0;border-bottom:1px dashed rgba(255,255,255,.05)}
.cs-order-prod{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cs-buyer-avatar{width:56px;height:56px;border-radius:50%;object-fit:cover;grid-row:span 2}
.cs-buyer-name{font-size:14px;font-weight:600}
.cs-buyer-meta{font-size:11px;color:var(--muted);font-family:ui-monospace,Consolas,monospace}
.cs-empty{padding:26px 10px;text-align:center;color:var(--muted);font-size:12px}
.rt-card-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:2px}
.rt-card-title{white-space:nowrap;margin:0}
.rt-chart-filter{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:6px 0 10px;padding-bottom:9px;border-bottom:1px dashed var(--line)}
.rt-legend{display:inline-flex;align-items:center;gap:14px;font-size:11px;color:var(--muted);font-weight:400;white-space:nowrap;flex-wrap:nowrap}
.rt-legend-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.rt-cmp-chip{white-space:nowrap}
.video-grid{display:grid;grid-template-columns:minmax(300px,380px) 1fr;gap:14px;align-items:start}
.video-player-card{position:sticky;top:12px}
.video-player-wrap{display:flex;flex-direction:column;gap:10px}
.video-frame{width:100%;aspect-ratio:9/16;max-height:520px;border:0;border-radius:12px;background:#000}
.video-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.video-stat{background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:10px;padding:8px;text-align:center}
.video-stat .k{font-size:10.5px;color:var(--muted)}
.video-stat .v{font-size:17px;font-weight:650;font-variant-numeric:tabular-nums;margin-top:2px}
.video-stat .d{font-size:10px;color:#39c07a;margin-top:1px}
.video-open{font-size:11px;color:#9db8ff;text-decoration:none}
.video-list{display:flex;flex-direction:column;max-height:620px;overflow:auto}
.video-row{display:grid;grid-template-columns:56px 1fr auto;gap:11px;align-items:center;padding:9px 6px;border-bottom:1px solid var(--line);cursor:pointer}
.video-row:hover{background:rgba(79,124,255,.07)}
.video-row.on{background:rgba(79,124,255,.14)}
.video-thumb{width:52px;height:52px;border-radius:9px;object-fit:cover;background:rgba(255,255,255,.06)}
.video-name{font-size:12px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.video-meta{font-size:10.5px;color:var(--muted);margin-top:3px;display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.video-nums{text-align:right;font-size:11.5px;font-variant-numeric:tabular-nums;white-space:nowrap}
.video-nums b{font-size:14px;display:block}
.video-delta-up{color:#39c07a;font-size:10.5px}
.video-delta-flat{color:var(--muted);font-size:10.5px}
.video-del{background:transparent;border:1px solid var(--line);color:var(--muted);border-radius:6px;font-size:10px;padding:2px 6px;cursor:pointer;margin-left:6px}
.video-del:hover{color:#f08a8a;border-color:rgba(240,138,138,.5)}
.video-kind{font-size:10px;padding:1px 6px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.video-kind.owned{color:#9db8ff;border-color:rgba(79,124,255,.45);background:rgba(79,124,255,.12)}
.video-kind.creator{color:#ffd694;border-color:rgba(231,163,60,.45);background:rgba(231,163,60,.12)}
.rt-up{color:#39c07a}
.rt-down{color:#e04a4a}
/* ==================== 素材监控（卡片网格 + 弹窗） ==================== */
.vurl-input{flex:1;min-width:300px;background:#0f131c;border:1px solid var(--line);color:var(--ink);
  border-radius:8px;padding:7px 10px;font:12px inherit}
.vurl-input::placeholder{color:#5c6478}
.vselect{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font:12px inherit}
.vgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:12px}
.vgrid-card{background:rgba(255,255,255,.02);border:1px solid var(--line);border-radius:12px;overflow:hidden;
  cursor:pointer;transition:all .14s ease}
.vgrid-card:hover{border-color:rgba(79,124,255,.55);transform:translateY(-2px);box-shadow:0 10px 26px rgba(0,0,0,.34)}
.vgrid-cover{position:relative;aspect-ratio:9/12;background:#0b0d12;overflow:hidden}
.vgrid-thumb{width:100%;height:100%;object-fit:cover;display:block}
.vgrid-thumb-ph{display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px}
.vgrid-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:34px;height:34px;border-radius:50%;
  background:rgba(0,0,0,.55);color:#fff;font-size:13px;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px)}
.vgrid-local{position:absolute;left:6px;top:6px;background:rgba(57,192,122,.9);color:#04120a;font-size:9.5px;
  padding:1px 5px;border-radius:4px;font-weight:600}
.vgrid-body{padding:8px 9px 10px}
.vgrid-title{font-size:11.5px;line-height:1.45;height:33px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.vgrid-meta{display:flex;align-items:center;gap:5px;font-size:10px;color:var(--muted);margin-top:5px;white-space:nowrap;overflow:hidden}
.vgrid-stats{display:flex;gap:8px;margin-top:6px;font-size:10px;color:var(--muted)}
.vgrid-stats b{display:block;font-size:12px;color:var(--ink);font-weight:600}
.vgrid-spark{margin-top:6px;height:22px;opacity:.85}
.vgrid-error{margin-top:5px;font-size:9.5px;color:#f08a8a}
.auth-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:4px}
.auth-card{background:#111621;border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.auth-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.auth-icon{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;
  font-size:9.5px;font-weight:700;letter-spacing:.4px}
.auth-icon-ads{background:rgba(79,124,255,.16);color:#9db8ff;border:1px solid rgba(79,124,255,.35)}
.auth-icon-shop{background:rgba(95,224,160,.14);color:#7ef0b0;border:1px solid rgba(95,224,160,.32)}
.auth-sub{font-size:10.5px}
.auth-pill{margin-left:auto;font-size:10.5px;padding:2px 8px;border-radius:20px;border:1px solid var(--line);color:var(--muted)}
.auth-pill.on{background:rgba(95,224,160,.14);border-color:rgba(95,224,160,.4);color:#7ef0b0}
.auth-pill.warn{background:rgba(231,163,60,.14);border-color:rgba(231,163,60,.4);color:#ffd694}
.auth-pill.off{background:rgba(255,255,255,.04)}
.auth-body{display:flex;flex-direction:column;gap:5px}
.auth-row{display:flex;justify-content:space-between;gap:12px;font-size:11.5px;color:var(--muted)}
.auth-row b{color:var(--ink);font-weight:600;text-align:right;word-break:break-all}
.auth-shops{margin-top:6px;display:flex;flex-direction:column;gap:4px}
.auth-shop{display:flex;justify-content:space-between;gap:10px;font-size:11px;padding:4px 0;
  border-top:1px dashed rgba(255,255,255,.05)}
.auth-form{display:flex;flex-direction:column;gap:7px;margin-top:12px}
.auth-form-row{display:flex;gap:8px}
.auth-actions{display:flex;gap:8px;margin-top:12px}
.pf-two{display:grid;grid-template-columns:1.15fr 1fr;gap:14px;margin-bottom:14px}
.pf-legend{display:flex;gap:14px;justify-content:flex-end;margin-top:6px;font-size:11px;color:var(--muted)}
.pf-legend i{display:inline-block;width:14px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}
.pf-costs{display:flex;flex-direction:column;gap:7px}
.pf-cost-row{display:grid;grid-template-columns:88px 1fr 62px 48px;align-items:center;gap:8px;font-size:11.5px}
.pf-cost-label{color:var(--muted)}
.pf-cost-bar{height:6px;background:rgba(255,255,255,.05);border-radius:3px;overflow:hidden}
.pf-cost-bar i{display:block;height:100%;background:linear-gradient(90deg,#4f7cff,#7a5cf0);border-radius:3px}
.pf-cost-value{text-align:right;font-weight:600}
.pf-cost-share{text-align:right;color:var(--muted);font-size:10.5px}
.pf-risks{display:flex;flex-direction:column;gap:6px}
.pf-risk-row{display:grid;grid-template-columns:1fr 70px 62px 58px;align-items:center;gap:6px;font-size:11.5px;
  padding:5px 0;border-bottom:1px dashed rgba(255,255,255,.05)}
.pf-risk-row b{font-weight:600}
.pf-risk-row span{text-align:right;color:var(--muted)}
.pf-good{color:#5fe0a0}
.pf-bad{color:#f08a8a}
.rtn-note-cell{max-width:260px}
.rtn-note{display:inline-block;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  vertical-align:middle;font-size:11.5px}
.rtn-copy{background:rgba(79,124,255,.14);border:1px solid rgba(79,124,255,.35);color:#9db8ff;
  border-radius:5px;padding:0 6px;font-size:10px;cursor:pointer;margin-left:5px;line-height:1.7}
.rtn-copy:hover{background:rgba(79,124,255,.28)}
.rtn-imgcount{display:inline-block;background:rgba(57,192,122,.16);border:1px solid rgba(57,192,122,.4);
  color:#7ef0b0;border-radius:5px;padding:0 6px;font-size:10px;margin-right:5px;vertical-align:middle}
.rtn-tag{display:inline-block;background:rgba(231,163,60,.14);border:1px dashed rgba(231,163,60,.45);
  color:#ffd694;border-radius:5px;padding:0 6px;font-size:10px}
.rtn-thumb{width:26px;height:26px;border-radius:5px;object-fit:cover;margin-right:6px;vertical-align:middle;background:rgba(255,255,255,.06)}
.rt-badge-ok{background:rgba(57,192,122,.16);color:#7ef0b0;border:1px solid rgba(57,192,122,.4)}
.rt-src{display:inline-block;font-size:9.5px;padding:1px 6px;border-radius:10px;border:1px solid transparent;line-height:1.5}
.rt-src.video{background:rgba(79,124,255,.14);border-color:rgba(79,124,255,.35);color:#9db8ff}
.rt-src.pre{background:rgba(247,168,63,.16);border-color:rgba(247,168,63,.45);color:#ffce85}
.rt-deadline{display:inline-block;font-size:9.5px;color:#b7c3dc;background:rgba(255,255,255,.05);
  border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:1px 6px}
.rt-deadline-warn{color:#ffc46b}
.rt-src.live{background:rgba(224,74,120,.16);border-color:rgba(224,74,120,.4);color:#ff9ab5}
.rt-creator{display:inline-block;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:10px;color:#c9a6ff;background:rgba(160,110,255,.13);border:1px solid rgba(160,110,255,.3);
  border-radius:10px;padding:1px 6px;vertical-align:middle}
.rt-creator-table td{padding-top:7px;padding-bottom:7px}
.cd-sub{font-size:11.5px;color:var(--muted);margin:14px 0 6px;font-weight:600}
.rt-badge-warn{background:rgba(231,163,60,.16);color:#ffd694;border:1px solid rgba(231,163,60,.4)}
.rt-badge-bad{background:rgba(224,74,74,.16);color:#f08a8a;border:1px solid rgba(224,74,74,.4)}
.vgroup-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;padding-bottom:10px;border-bottom:1px dashed var(--line)}
.vgroup-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.vgroup-input{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:7px;
  padding:4px 9px;font:11.5px inherit;width:150px}
.vgrid-group-select{width:100%;margin-top:6px;background:#0f131c;border:1px solid var(--line);color:var(--ink);
  border-radius:6px;padding:2px 4px;font:10.5px inherit;cursor:pointer}
.vdelta-list{display:flex;flex-direction:column;gap:7px;padding:4px 2px}
.vdelta-row{display:grid;grid-template-columns:180px 1fr 90px;gap:10px;align-items:center;cursor:pointer;font-size:11.5px}
.vdelta-row:hover .vdelta-name{color:#9db8ff}
.vdelta-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
.vdelta-track{height:12px;border-radius:6px;background:rgba(255,255,255,.05);overflow:hidden}
.vdelta-track i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#3f68e0,#5b8cff)}
.vdelta-value{text-align:right;font-variant-numeric:tabular-nums;color:#9db8ff;font-weight:600}
.rt-kpi-click{cursor:pointer;transition:border-color .12s ease}
.rt-kpi-click:hover{border-color:rgba(79,124,255,.6)}
.cmodal-box{width:min(720px,94vw);max-height:86vh;display:flex;flex-direction:column}
.cmodal-list{overflow:auto;padding:10px 16px;display:flex;flex-direction:column;gap:12px;min-height:200px;max-height:64vh}
.c-item{display:flex;gap:10px;align-items:flex-start}
.c-item-select{cursor:pointer;padding:6px;border-radius:9px;border:1px solid transparent}
.c-item-select:hover{background:rgba(79,124,255,.07);border-color:rgba(79,124,255,.3)}
.c-item-select input{accent-color:#4f7cff;margin-top:3px}
.c-cover{width:44px;height:58px;border-radius:6px;object-fit:cover;flex:0 0 auto;background:rgba(255,255,255,.06)}
.c-cover-ph{display:inline-block}
.c-avatar{width:34px;height:34px;border-radius:50%;object-fit:cover;flex:0 0 auto;background:rgba(255,255,255,.08)}
.c-avatar-ph{display:inline-flex;align-items:center;justify-content:center;font-size:13px;color:#9db8ff;background:rgba(79,124,255,.2)}
.c-body{min-width:0;flex:1}
.c-head{display:flex;align-items:center;gap:8px;font-size:12px}
.c-likes{margin-left:auto;color:#f08a8a;font-size:11px}
.c-text{font-size:12.5px;line-height:1.55;margin-top:3px;word-break:break-word}
.c-meta{font-size:10.5px;color:var(--muted);margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.c-trans-btn{background:rgba(79,124,255,.14);border:1px solid rgba(79,124,255,.35);color:#9db8ff;
  border-radius:6px;padding:1px 7px;font-size:10px;cursor:pointer}
.c-trans-btn:hover{background:rgba(79,124,255,.26)}
.c-trans{display:none;margin-top:4px;padding:5px 9px;border-left:2px solid rgba(79,124,255,.5);
  background:rgba(79,124,255,.08);border-radius:0 6px 6px 0;font-size:12px;color:#cfe0ff;line-height:1.5}
.c-trans.show{display:block}
.cmodal-foot{display:flex;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid var(--line)}
.vmodal{position:fixed;inset:0;background:rgba(4,6,10,.72);display:none;align-items:center;justify-content:center;z-index:90}
.vmodal.on{display:flex}
.vmodal-box{width:min(1080px,94vw);max-height:90vh;overflow:hidden;background:#12161f;border:1px solid var(--line);
  border-radius:16px;box-shadow:0 26px 70px rgba(0,0,0,.66);display:flex;flex-direction:column}
.vmodal-head{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}
.vmodal-meta{font-size:11px;color:var(--muted)}
.vmodal-head .rt-modal-x{margin-left:auto}
.vmodal-body{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px;padding:14px 16px;overflow:auto;align-items:start}
.vmodal-side{min-width:0;overflow:hidden}
.vmodal-side .rt-chart-wrap{overflow:hidden}
.vmodal-player{background:#000;border-radius:12px;overflow:hidden;position:relative;min-height:380px;max-height:56vh;
  display:flex;align-items:center;justify-content:center}
.vmodal-video{width:100%;height:100%;max-height:62vh;object-fit:contain;background:#000}
.vmodal-fallback{position:relative;width:100%;height:100%;min-height:420px}
.vmodal-fallback img{width:100%;height:100%;object-fit:cover;opacity:.5}
.vmodal-fallback-hint{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:10px;text-align:center;font-size:12px;color:var(--ink);padding:16px}
.vmodal-side{min-width:0;display:flex;flex-direction:column}
.vmodal-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px}
.vmodal-kpi{background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:9px;padding:7px 9px}
.vmodal-kpi span{display:block;font-size:10px;color:var(--muted)}
.vmodal-kpi b{font-size:15px;font-weight:650;font-variant-numeric:tabular-nums}
.vmodal-actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.rt-seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:rgba(255,255,255,.02)}
.rt-seg-btn{background:transparent;border:0;color:var(--muted);font-size:11.5px;padding:4px 12px;cursor:pointer;font-weight:400;line-height:1.6}
.rt-seg-btn+.rt-seg-btn{border-left:1px solid var(--line)}
.rt-seg-btn:hover{color:var(--ink)}
.rt-seg-btn.on{background:rgba(79,124,255,.2);color:#cfe0ff;font-weight:600}
.rt-cmp-filter{display:inline-flex;align-items:center;gap:6px}
.rt-cmp-label{font-size:11px;color:var(--muted);font-weight:400}
.rt-cmp-chip{background:rgba(255,255,255,.03);border:1px solid var(--line);color:var(--muted);border-radius:999px;
  padding:3px 10px;font-size:11px;cursor:pointer;font-weight:400;transition:all .12s ease}
.rt-cmp-chip:hover{color:var(--ink);border-color:rgba(79,124,255,.45)}
.rt-cmp-chip.on{background:rgba(231,163,60,.16);border-color:rgba(231,163,60,.55);color:#ffd694}
.rt-cmp-date{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:7px;padding:3px 6px;font:11px inherit;font-weight:400}
.rt-legend{display:inline-flex;align-items:center;gap:12px;margin-left:6px;font-size:11px;color:var(--muted);font-weight:400}
.rt-legend-item{display:inline-flex;align-items:center;gap:5px}
.rt-legend-item i{width:14px;height:3px;border-radius:2px;display:inline-block}
.rt-legend-item i.dash{height:0;border-top:2px dashed #e7a33c;border-radius:0}
.rt-tip-row i.dash{height:0;border-top:2px dashed #e7a33c;border-radius:0;width:10px}
.rt-tip-note{margin-top:3px;font-size:10px;color:#e7a33c;opacity:.8}
.rt-tip-sep{margin:7px 0 4px;padding-top:6px;border-top:1px dashed rgba(255,255,255,.14);font-size:10px;color:var(--muted)}
.rt-tip-hint{margin-left:auto;font-size:10px;color:var(--muted)}
.rt-tip{min-width:196px}
.rt-tip-row{display:flex;align-items:center;gap:6px}
.rt-funcbar{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px 10px;margin-bottom:14px}
.rt-funcrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)}
.rt-func-label{font-size:11.5px;color:var(--muted);letter-spacing:.4px}
#rtTrendChart{display:block;height:auto}
.rt-topbar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:2px 2px 10px}
.rt-topbar-left{display:flex;align-items:center;gap:12px;flex-wrap:wrap;flex:1}
.rt-title{font-size:19px;margin:0;font-weight:650;letter-spacing:.3px}
.rt-purpose{font-size:11.5px;color:var(--muted)}
.rt-clock{font-family:ui-monospace,Consolas,monospace;font-size:12.5px;color:var(--muted);letter-spacing:.5px}
.rt-topbar-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rt-select{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--muted)}
.rt-select select{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:7px;padding:4px 6px;font:12px inherit}

.live-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:11.5px;
  border:1px solid rgba(57,192,122,.45);color:#7ef0b0;background:rgba(57,192,122,.08)}
.live-pill.syncing{border-color:rgba(79,124,255,.5);color:#9db8ff;background:rgba(79,124,255,.1)}
.live-pill.stale{border-color:rgba(231,163,60,.5);color:#ffd694;background:rgba(231,163,60,.08)}
.live-dot{width:7px;height:7px;border-radius:50%;background:#39c07a;display:inline-block;animation:rtPulse 1.8s ease-in-out infinite}
.live-pill.syncing .live-dot{background:#4f7cff}
.live-pill.stale .live-dot{background:#e7a33c;animation:none}
.rt-feed-live{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#7ef0b0;letter-spacing:1px}
@keyframes rtPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.82)}}

.rt-progress{height:2px;background:rgba(255,255,255,.06);border-radius:2px;overflow:hidden;margin-bottom:12px}
.rt-progress span{display:block;height:100%;width:0;background:linear-gradient(90deg,#4f7cff,#39c07a);transition:width .95s linear}

.rt-hero{display:grid;grid-template-columns:1.35fr 1fr 1fr 1fr;gap:12px;margin-bottom:14px}
.rt-hero-card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px 16px;position:relative;overflow:hidden}
.rt-hero-main{border-color:rgba(79,124,255,.35);background:linear-gradient(160deg,rgba(79,124,255,.12),rgba(20,24,36,1) 60%)}
.rt-hero-label{font-size:11.5px;color:var(--muted);letter-spacing:.4px;margin-bottom:6px}
.rt-hero-value{font-size:30px;font-weight:680;letter-spacing:-.5px;line-height:1.1;font-variant-numeric:tabular-nums}
.rt-hero-main .rt-hero-value{font-size:36px}
.rt-hero-delta{font-size:11.5px;margin-top:5px;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.rt-delta-up{color:#39c07a}
.rt-delta-down{color:#e04a4a}
.rt-delta-flat{color:var(--muted)}
.rt-hero-sub{font-size:10.5px;color:var(--muted);margin-top:4px}
.rt-hero-action{cursor:pointer;transition:border-color .15s ease,transform .15s ease}
.rt-hero-action:hover{border-color:rgba(79,124,255,.45);transform:translateY(-1px)}
.rt-spark{display:flex;align-items:flex-end;gap:2px;height:26px;margin-top:8px}
.rt-spark i{flex:1;min-width:2px;background:rgba(79,124,255,.55);border-radius:1px 1px 0 0}
.rt-spark i.hot{background:#4f7cff}

.rt-main{display:grid;grid-template-columns:1.15fr .85fr;gap:14px;align-items:start}
.rt-left,.rt-right{display:flex;flex-direction:column;gap:14px;min-width:0}
.rt-card{margin:0}
.rt-card h3{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-height:22px;display:flex;align-items:center;gap:10px}

.rt-chart-wrap{position:relative}
.rt-tip{position:absolute;z-index:20;min-width:140px;padding:8px 10px;border-radius:9px;pointer-events:none;
  background:rgba(12,15,22,.96);border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 22px rgba(0,0,0,.45);font-size:11.5px}
.rt-tip-h{font-weight:500;margin-bottom:5px;color:#dbe5ff;letter-spacing:.2px}
.rt-tip-grid{display:grid;grid-template-columns:1fr 1fr;gap:2px 18px}
.rt-tip-col{display:flex;flex-direction:column;align-items:center;gap:1px}
.rt-tip-col.today .rt-tip-num{color:#6f9dff}
.rt-tip-col.compare .rt-tip-num{color:#e7a33c}
.rt-tip-col.today .rt-tip-k{color:#8fb0ff}
.rt-tip-col.compare .rt-tip-k{color:#e7a33c}
.rt-tip-k{font-size:9.5px;color:var(--muted);letter-spacing:.2px;white-space:nowrap}
.rt-tip-num{font-size:14px;font-weight:500;line-height:1.35;letter-spacing:.2px;font-variant-numeric:tabular-nums}
.rt-tip-num.cum{font-size:12.5px;font-weight:500;opacity:.95}
.rt-tip-row{display:flex;align-items:center;gap:6px;color:var(--muted);line-height:1.5}
.rt-tip-row i{width:7px;height:7px;border-radius:2px;display:inline-block;flex:0 0 auto}
.rt-bar-value{position:absolute;top:-15px;left:50%;transform:translateX(-50%);font-size:9.5px;color:#9db8ff;white-space:nowrap;font-variant-numeric:tabular-nums}
.rt-chart{display:flex;align-items:flex-end;gap:3px;height:150px;padding-top:18px}
.rt-chart .rt-bar{width:100%;min-width:3px;position:relative;background:linear-gradient(180deg,#4f7cff,#25408f);border-radius:3px 3px 0 0;opacity:.9;flex:0 0 auto}
.rt-chart .rt-bar.past{opacity:.35}
.rt-chart .rt-bar.ghost{position:absolute;bottom:0;left:0;right:0;background:transparent;border:1px dashed rgba(255,255,255,.28);border-bottom:0;border-radius:3px 3px 0 0}
.rt-chart .rt-col{flex:1;min-width:3px;display:flex;flex-direction:column;justify-content:flex-end;position:relative;height:100%}
.rt-chart .rt-col.now::after{content:'';position:absolute;left:-2px;right:-2px;top:-4px;bottom:-2px;border-left:1px solid rgba(57,192,122,.6);border-right:1px solid rgba(57,192,122,.35);pointer-events:none}
.rt-chart-foot{display:flex;justify-content:center;align-items:stretch;font-size:11.5px;margin-top:8px;gap:10px;flex-wrap:wrap}
.rt-foot-cmp{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:18px;width:100%}
.rt-foot-col{display:flex;flex-direction:column;align-items:center;gap:1px}
.rt-foot-col.today .rt-foot-v{color:#6f9dff}
.rt-foot-col.compare .rt-foot-v{color:#e7a33c}
.rt-foot-col.today .rt-foot-c{color:#6f9dff}
.rt-foot-col.compare .rt-foot-c{color:#e7a33c}
.rt-foot-k{font-size:10.5px;color:var(--muted);letter-spacing:.3px}
.rt-foot-v{font-size:19px;font-weight:500;line-height:1.2;letter-spacing:.2px;font-variant-numeric:tabular-nums}
.rt-foot-c{font-size:10px;letter-spacing:2px}
.rt-foot-mid{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:52px}
.rt-foot-diff{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}
.rt-foot-now{font-size:10px;color:var(--muted)}
.rt-now-flag{color:#7ef0b0;font-size:11px}

.rt-status{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.rt-status-item{background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:10px;padding:9px 10px;cursor:pointer;transition:border-color .15s ease}
.rt-status-item:hover{border-color:rgba(79,124,255,.4)}
.rt-status-item .k{font-size:10.5px;color:var(--muted)}
.rt-status-item .v{font-size:17px;font-weight:640;font-variant-numeric:tabular-nums;margin-top:2px}
.rt-status-item.warn .v{color:#ffd694}
.rt-status-item.bad .v{color:#f08a8a}

.rt-type-pills{display:flex;gap:8px;flex-wrap:wrap}
.rt-type-pill{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;cursor:pointer;
  border:1px solid var(--line);background:rgba(255,255,255,.02);font-size:12px;user-select:none;transition:all .15s ease}
.rt-type-pill input{display:none}
.rt-type-pill .cnt{font-size:10.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.rt-type-pill.on{border-color:rgba(79,124,255,.55);background:rgba(79,124,255,.12);color:#dbe5ff}
.rt-type-pill.on .cnt{color:#9db8ff}
.rt-type-pill.off{opacity:.45;text-decoration:line-through}

.rt-feed-card{display:flex;flex-direction:column}
.rt-feed{display:flex;flex-direction:column;max-height:640px;overflow:auto}
.rt-row{display:grid;grid-template-columns:58px 30px 1fr auto;gap:9px;align-items:center;padding:8px 6px;border-bottom:1px solid var(--line);position:relative}
.rt-row.is-new{animation:rtFlash 2.6s ease-out}
@keyframes rtFlash{0%{background:rgba(57,192,122,.25)}100%{background:transparent}}
.rt-row .t{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--muted)}
.rt-row .mid{min-width:0}
.rt-row .name{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rt-row .sub{font-size:10px;color:var(--muted);display:flex;gap:6px;align-items:center;margin-top:2px;flex-wrap:wrap}
.rt-row .amt{font-size:13px;font-weight:620;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.rt-badge{font-size:10px;padding:1px 6px;border-radius:5px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.rt-badge.b-normal{border-color:rgba(79,124,255,.4);color:#9db8ff}
.rt-badge.b-sample{border-color:rgba(160,110,255,.45);color:#c4a7ff}
.rt-badge.b-affiliate{border-color:rgba(231,163,60,.5);color:#ffd694}
.rt-badge.b-ad{border-color:rgba(224,74,74,.5);color:#f08a8a}
.rt-badge.b-both{border-color:rgba(231,60,180,.5);color:#ff9bd8}
.rt-badge.b-cancelled{border-color:rgba(140,140,150,.4);color:#9aa0ae}
.rt-empty{padding:26px 10px;text-align:center;color:var(--muted);font-size:12px}
@media (max-width:1180px){.rt-hero{grid-template-columns:1fr 1fr}.rt-main{grid-template-columns:1fr}}
.barchart{display:flex;align-items:flex-end;gap:4px;height:130px;padding-top:6px}
.barchart .bar{flex:1;min-width:4px;background:linear-gradient(180deg,#4f7cff,#2b4ea8);border-radius:3px 3px 0 0;position:relative}
.barchart .bar span{position:absolute;top:-16px;left:50%;transform:translateX(-50%);font-size:9.5px;color:var(--muted);white-space:nowrap}
.barchart .bar:hover{background:linear-gradient(180deg,#7aa0ff,#4f7cff)}
.vidform{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 14px;align-items:end}
.vidform label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--muted)}
.vidform input,.vidform select{background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font:12.5px inherit}
.vidform label.chk{flex-direction:row;align-items:center;gap:6px;color:var(--ink)}
.navGroup{margin-bottom:4px}
.navGroupHead{display:flex;align-items:center;justify-content:space-between;width:100%;background:transparent;border:0;color:var(--muted);font:12px/1.6 inherit;padding:8px 10px;cursor:pointer;border-radius:8px}
.navGroupHead:hover{background:rgba(255,255,255,.04);color:var(--ink)}
.navGroupHead .chev{transition:transform .15s ease;font-size:10px;opacity:.7}
.navGroup.collapsed .navGroupHead .chev{transform:rotate(-90deg)}
.navGroup.collapsed .navChildren{display:none}
.navChildren{display:flex;flex-direction:column;gap:2px;margin-left:6px;border-left:1px solid var(--line);padding-left:6px}
.cmpSummary{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--muted);margin:4px 0 2px}
.cmpSummary b{color:var(--ink);font-weight:600}
.cmpUp{color:var(--good)}
.cmpDown{color:var(--bad)}
.cardItems{max-height:300px;overflow:auto;border:1px solid var(--line);border-radius:8px}
.cardItems table{margin:0;font-size:11.5px}
.cardItems thead th{position:sticky;top:0;background:var(--panel);z-index:2}
.cardItems td{padding:4px 7px}
.cardClockBig{flex:0 0 auto;font-variant-numeric:tabular-nums;font-size:16px;font-weight:600;color:#c7d6ff;margin-left:auto}
.expFile .dl{background:var(--accent);border:1px solid var(--accent);color:#fff;border-radius:7px;padding:3px 10px;font-size:11.5px;text-decoration:none}
.expandedTools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;font-size:11.5px;color:var(--muted)}
.expandedTable{max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px}
.expandedTable table{margin:0;font-size:11.5px}
.expandedTable thead th{position:sticky;top:0;background:var(--panel);z-index:2}
.expandedTable td{padding:5px 7px}
.st-kill{color:#ff9e9e;font-size:11px}
.st-watch{color:#ffd694;font-size:11px}
.st-scale{color:#8ce3bd;font-size:11px}
.st-normal{color:var(--muted);font-size:11px}
.favBtn{background:transparent;border:0;cursor:pointer;font-size:13px;color:#5b6478;padding:0 2px}
.favBtn.on{color:#f5c542}
.rowNote{background:transparent;border:1px solid transparent;border-radius:6px;padding:2px 5px;width:110px;font-size:11px;color:var(--ink)}
.rowNote:focus{background:#0f1320;border-color:var(--line2)}
.bItems{margin-top:8px;border-top:1px solid var(--line);padding-top:6px}
.bItem{display:flex;align-items:center;gap:10px;font-size:11.5px;padding:2px 0}
.bItem .link{font-variant-numeric:tabular-nums}
.pid{font-variant-numeric:tabular-nums;color:#9fb6ff;border-bottom:1px dashed rgba(159,182,255,.5);cursor:copy}
th.sortable{cursor:pointer;user-select:none}
th.sortable:hover{color:var(--ink)}
.drillTools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.scrollbox{max-height:min(56vh,620px);overflow:auto;border:1px solid var(--line);border-radius:10px}
.scrollbox table{margin:0}
.scrollbox thead th{position:sticky;top:0;z-index:2;background:var(--panel)}
#drillCard .grid2{grid-template-columns:0.85fr 1.5fr}
.skuSearch{width:200px}
.spinner{display:inline-block;width:14px;height:14px;border:2px solid var(--line2);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes spin{to{transform:rotate(360deg)}}
.loadingBox{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12.5px;padding:16px 4px}
.drillTools .muted{font-size:11.5px}
.pid:hover{color:#c7d6ff}
.bItem .act{padding:1px 8px;font-size:11px}
.balerts{display:flex;flex-direction:column;gap:3px;margin:2px 0 8px}
.balerts .a{font-size:11.5px;padding:3px 8px;border-radius:7px;border:1px solid transparent}
.balerts .a.critical{background:#2a1418;border-color:#5c2730;color:#ff9e9e}
.balerts .a.warning{background:#241f12;border-color:#5c4a24;color:#ffd694}
.bcard.half{grid-column:span 1}
.brow{display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap}
.bnote{flex:1;min-width:200px;background:transparent;border-color:transparent;border-bottom:1px dashed var(--line2);border-radius:0;padding:3px 4px}
.bnote:focus{background:#0f1320;border:1px solid var(--line2);border-radius:8px}
.bnote::placeholder{color:#5d6577}
.bsig{font-size:11px;color:var(--muted);letter-spacing:.02em}
.dlg{position:fixed;inset:0;background:rgba(4,6,10,.75);display:none;align-items:center;justify-content:center;padding:20px;z-index:60}
.dlg[open]{display:flex}
.dlgbox{background:var(--bg2);border:1px solid var(--line2);border-radius:14px;width:min(860px,96vw);max-height:90vh;overflow:auto;padding:18px 20px}
.dlgbox h3{margin:0 0 12px;font-size:15px}
.field{display:flex;gap:10px;align-items:center;margin-bottom:10px;flex-wrap:wrap}
.field label{color:var(--muted);font-size:12px;min-width:64px}
.itemlist{max-height:280px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px}
.srow{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--line);border-radius:9px;margin-bottom:6px;background:var(--panel)}
.srow .stext{flex:1;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srow .act{padding:3px 10px;font-size:11.5px}
.itemrow{display:flex;align-items:center;gap:8px;padding:6px 6px;border-radius:7px;cursor:pointer;font-size:12.5px}
.itemrow:hover{background:var(--panel2)}
.itemrow input{accent-color:var(--accent)}
.itemrow .muted{margin-left:auto;font-size:11.5px}
.proxyBanner{margin:0 0 10px;padding:9px 12px;border-radius:10px;font-size:12.5px;line-height:1.55;
  background:rgba(224,74,74,.10);border:1px solid rgba(224,74,74,.45);color:#ffb4b4}
.proxyBanner b{color:#ffd9d9}
.itemrow .itemid{font-variant-numeric:tabular-nums;font-size:12px}
.dlgfoot{display:flex;gap:10px;justify-content:flex-end;margin-top:14px;align-items:center}
</style></head><body>
<div class="app">
<aside>
  <div class="brand"><span class="dot"></span>TikTok 广告监控台</div>
  <nav>
    <div class="navGroup" data-group="ads">
      <button class="navGroupHead" data-group-toggle="ads">📊 广告数据 <span class="chev">▾</span></button>
      <div class="navChildren">
        <button data-tab="adsauth" aria-current="false">认证中心</button>
        <button data-tab="watch" aria-current="true">盯盘</button>
        <button data-tab="campaigns" aria-current="false">广告组</button>
        <button data-tab="skusales" aria-current="false">SKU 销售</button>
        <button data-tab="ai" aria-current="false" hidden>AI 监控投放</button>
        <button data-tab="export" aria-current="false">数据导出</button>
        <button data-tab="videos" aria-current="false">素材数据</button>
        <button data-tab="products" aria-current="false">商品信息</button>
        <button data-tab="diagnosis" aria-current="false" hidden>诊断 beta</button>
      </div>
    </div>
    <div class="navGroup" data-group="shop">
      <button class="navGroupHead" data-group-toggle="shop">📦 数据 <span class="chev">▾</span></button>
      <div class="navChildren">
        <button data-tab="shopdata" aria-current="false">店铺概览</button>
        <button data-tab="orders" aria-current="false">订单展示</button>
        <button data-tab="realtime" aria-current="false">实时数据</button>
        <button data-tab="returns" aria-current="false">售后管理</button>
        <button data-tab="profit" aria-current="false">利润看板</button>
      </div>
    </div>
    <div class="navGroup" data-group="video">
      <button class="navGroupHead" data-group-toggle="video">🎬 视频发布 <span class="chev">▾</span></button>
      <div class="navChildren">
        <button data-tab="video" aria-current="false">定时发布</button>
      </div>
    </div>
    <div class="navGroup" data-group="cs">
      <button class="navGroupHead" data-group-toggle="cs">💬 客服工作 <span class="chev">▾</span></button>
      <div class="navChildren">
        <button data-tab="cs" aria-current="false">客服工作台</button>
      </div>
    </div>
    <div class="navGroup" data-group="system">
      <button class="navGroupHead" data-group-toggle="system">⚙ 其他 <span class="chev">▾</span></button>
      <div class="navChildren">
        <button data-tab="desk" aria-current="false" hidden>展示台</button>
        <button data-tab="alerts" aria-current="false" hidden>告警 <span id="alertBadge"></span></button>
        <button data-tab="settings" aria-current="false" hidden>设置</button>
      </div>
    </div>
  </nav>
</aside>
<main>
  <div class="head">
    <h2 id="pageTitle">展示台</h2>
    <span class="sub" id="pageSub"></span>
    <span class="sp"></span>
    <button class="act" id="btnAlerts" title="告警">告警 <span id="alertBadge2"></span></button>
    <button class="act" id="btnSettings" title="设置">⚙</button>
    <button class="act" id="btnRefresh">刷新</button>
    <button class="act primary" id="btnScan">立即扫描</button>
  </div>

  <div id="proxyBanner" class="proxyBanner" hidden></div>

  <div class="filterbar" id="filterBar">
    <div class="fbgroup" id="fbAccounts">
      <span class="fblabel">账户</span>
      <div id="accountList" class="chips"><div class="loadingBox"><span class="spinner"></span>加载账户…</div></div>
    </div>
    <div class="fbgroup" id="fbRange">
      <span class="fblabel">时间</span>
      <div class="chips" id="rangeChips">
        <button class="chip" data-mode="today" aria-pressed="false">今日</button>
        <button class="chip" data-days="1" aria-pressed="false">昨天</button>
        <button class="chip" data-days="3" aria-pressed="false">3 天</button>
        <button class="chip" data-days="7" aria-pressed="true">7 天</button>
        <button class="chip" data-days="14" aria-pressed="false">14 天</button>
        <button class="chip" data-days="30" aria-pressed="false">30 天</button>
        <button class="chip" data-mode="custom" aria-pressed="false">自定义</button>
      </div>
      <div id="customRange" hidden class="fbDates">
        <input type="date" id="rangeStart" title="开始日期">
        <span class="muted">→</span>
        <input type="date" id="rangeEnd" title="结束日期">
        <button class="act" id="applyRange">应用并刷新</button>
      </div>
    </div>
    <div class="fbgroup">
      <span class="fblabel">时区</span>
      <select id="tzSelect">
        <option value="account">跟随账户</option>
        <option value="UTC">UTC</option>
        <option value="Europe/London">英国 London</option>
        <option value="Europe/Berlin">德国/欧洲 Berlin</option>
        <option value="Europe/Paris">法国 Paris</option>
        <option value="Europe/Madrid">西班牙 Madrid</option>
        <option value="Europe/Rome">意大利 Rome</option>
        <option value="America/New_York">美东 New York</option>
        <option value="America/Chicago">美中 Chicago</option>
        <option value="America/Denver">美山 Denver</option>
        <option value="America/Los_Angeles">美西 Los Angeles</option>
        <option value="America/Sao_Paulo">巴西 São Paulo</option>
        <option value="America/Mexico_City">墨西哥 Mexico City</option>
        <option value="Asia/Dubai">中东 Dubai</option>
        <option value="Asia/Kolkata">印度 Kolkata</option>
        <option value="Asia/Jakarta">印尼 Jakarta</option>
        <option value="Asia/Singapore">新加坡 Singapore</option>
        <option value="Asia/Manila">菲律宾 Manila</option>
        <option value="Asia/Bangkok">泰国 Bangkok</option>
        <option value="Asia/Ho_Chi_Minh">越南 Ho Chi Minh</option>
        <option value="Asia/Shanghai">中国 Shanghai</option>
        <option value="Asia/Tokyo">日本 Tokyo</option>
        <option value="Asia/Seoul">韩国 Seoul</option>
        <option value="Australia/Sydney">澳洲 Sydney</option>
        <option value="Pacific/Auckland">新西兰 Auckland</option>
      </select>
      <span class="tzClock" id="tzClock">--:--:--</span>
    </div>
    <span class="fbHint muted" id="filterHint"></span>
  </div>

  <section id="tab-desk">
    <div class="kpis" id="kpis"></div>
    <div class="grid2">
      <div class="card">
        <h3>趋势 <span class="muted" id="chartHint">合并视图</span>
          <span class="chips" id="metricChips" style="margin-left:auto">
            <button class="chip" data-metric="cost" aria-pressed="true">消耗</button>
            <button class="chip" data-metric="revenue" aria-pressed="false">GMV</button>
            <button class="chip" data-metric="roi" aria-pressed="false">ROI</button>
            <button class="chip" data-metric="orders" aria-pressed="false">订单</button>
          </span>
        </h3>
        <div class="chartwrap"><div id="mainChart"></div></div>
        <div class="legend" id="mainLegend"></div>
      </div>
      <div class="card"><h3>广告账户</h3><div id="accountTable"></div></div>
    </div>
  </section>

  <section id="tab-watch" hidden>
    <div class="card">
      <h3>盯盘看板 <span class="muted" id="boardSummary">模块化：每个模块盯一个对象（账户 / 广告组 / 多条素材），60 秒自动刷新</span>
        <span class="sp" style="flex:1"></span>
        <span class="chips" id="boardInterval" title="自动刷新间隔">
          <button class="chip" data-interval="15">15s</button>
          <button class="chip" data-interval="30">30s</button>
          <button class="chip" data-interval="60" aria-pressed="true">60s</button>
        </span>
        <span class="muted" id="boardLive" style="font-size:11.5px"></span>
        <button class="act" id="btnExportBoard" title="把当前看板数据导出为 CSV">导出 CSV</button>
        <button class="act primary" id="btnAddModule">+ 添加盯盘模块</button>
        <button class="act" id="btnRefreshBoard">刷新</button>
      </h3>
      <div class="muted" id="boardHint" style="font-size:12px">还没有模块，点右上角「+ 添加盯盘模块」开始。<span id="boardStatus"></span></div>
    </div>
    <div id="boardGrid" class="board"></div>
  </section>

  <section id="tab-products" hidden>
    <div class="card">
      <h3>导入商品信息 <span class="muted">卖家中心导出的商品表，用来和广告数据合并</span></h3>
      <div class="muted" style="font-size:12px;line-height:1.7;margin-bottom:8px">
        <b>怎么导出：</b>打开
        <a class="link" href="https://seller.eu.tiktokshopglobalselling.com/product/batch/edit-prods?entry-from=manage&shop_region=GB" target="_blank" rel="noopener">卖家中心</a>
        → 商品 → 批量操作 → <b>编辑商品</b> → ①「选择商品」（在售 / 全选）→ ②模板选 <b>「全部信息」</b> → 生成模板 → 等状态「已完成」→ 点「已下载」，
        得到的 xlsx 直接拖到这里（含 product_id / 商家 SKU / 商品名称 / 价格 / 状态）。
        图文步骤见仓库 <code>docs/PRODUCT-IMPORT.md</code>。
      </div>
      <div class="tools">
        <label>店铺区域
          <select id="prodRegion">
            <option value="GB">GB（英国）</option>
            <option value="DE">DE（德国）</option>
            <option value="FR">FR（法国）</option>
            <option value="IT">IT（意大利）</option>
            <option value="ES">ES（西班牙）</option>
          </select>
        </label>
        <input type="file" id="prodFile" accept=".xlsx,.csv">
        <button class="act primary" id="prodUpload">导入</button>
        <button class="act" id="prodGuide">复制导入指引</button>
        <span class="muted" id="prodStatus"></span>
      </div>
      <div class="muted" id="prodMeta" style="font-size:12px;margin-top:6px"></div>
    </div>
    <div class="card">
      <h3>商品 × 广告 <span class="muted" id="prodJoinHint"></span>
        <span class="sp" style="flex:1"></span>
        <input id="prodSearch" placeholder="搜索 SKU / 商品名" style="width:200px">
      </h3>
      <div id="prodTable" class="scrollbox"></div>
    </div>
  </section>

  <section id="tab-ai" hidden>
    <div class="kpis" id="aiKpis"></div>
    <div class="card">
      <h3>巡检结论 <span class="muted" id="aiRange"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="aiCopy">复制巡检摘要</button>
      </h3>
      <div id="aiConclusions"></div>
    </div>
    <div class="card">
      <h3>建议动作</h3>
      <div id="aiActions"></div>
    </div>
    <div class="card">
      <h3>盯盘告警</h3>
      <div id="aiAlerts"></div>
    </div>
    <div class="card" id="boostCard">
      <h3>素材加热监控 <span class="muted" id="boostMeta">选一个素材，记录加热时段并看加热前后变化</span></h3>
      <div class="boostPick">
        <select id="boostPickSelect"><option value="">选择今日有消耗的素材…</option></select>
        <input id="boostPickInput" placeholder="或直接粘贴作品ID">
        <button class="act primary" id="boostPickBtn">查看</button>
        <span class="muted" id="boostStatus"></span>
      </div>
      <div id="boostView"></div>
    </div>
  </section>

  <section id="tab-export" hidden>
    <div class="card">
      <h3>数据导出 <span class="muted">格式与桌面「每日广告订单」一致（每天一个 xlsx：商品明细 / 素材明细 / SKU销量 / 说明）</span></h3>
      <div class="tools">
        <label>开始 <input type="date" id="expStart"></label>
        <label>结束 <input type="date" id="expEnd"></label>
        <button class="act primary" id="expRun">开始导出</button>
        <span class="muted" id="expStatus"></span>
      </div>
      <div class="muted" style="font-size:12px;margin-top:6px">导出目录：桌面\广告\每日广告订单（已存在的日期会覆盖）</div>
      <div id="expResult" style="margin-top:10px"></div>
    </div>
  </section>

  <section id="tab-diagnosis" hidden>
    <div class="card warnCard">
      <h3>⚠ 待开发 · 数据口径未校准</h3>
      <div class="muted" style="font-size:12px">
        这块是刚做的雏形：素材/SKU 的分桶阈值、去重、账户级归因都还没对齐 TikTok 后台口径，
        <b>当前数据可能不准，仅供参考</b>，别直接照着下决策。后续会对齐口径后再正式启用。
      </div>
    </div>
    <div class="kpis" id="diagKpis"></div>
    <div class="card">
      <h3>素材赛马场 <span class="muted" id="diagCreativeHint">待删 / 观察 / 加热，按浪费金额排序</span></h3>
      <div class="horseGrid" id="diagCreative"></div>
    </div>
    <div class="card">
      <h3>SKU 作战室 <span class="muted" id="diagSkuHint">红灯止损 / 黄灯检查 / 绿灯扩量</span></h3>
      <div id="diagSku"></div>
    </div>
  </section>

  <section id="tab-campaigns" hidden>
    <div class="card">
      <h3>广告组 <span class="muted" id="campaignCount"></span></h3>
      <div id="campaignTable" class="scrollbox"></div>
    </div>
    <div class="card" id="drillCard" hidden>
      <h3 id="drillTitle">下钻</h3>
      <div class="grid2">
        <div><h3 style="font-size:12px;color:var(--muted)">商品 / SKU</h3><div id="drillSku" class="scrollbox"></div></div>
        <div>
          <h3 style="font-size:12px;color:var(--muted)">素材
            <input id="drillSearch" class="skuSearch" placeholder="搜索作品ID / 前缀" style="margin-left:8px">
          </h3>
          <div id="drillCreative" class="scrollbox"></div>
        </div>
      </div>
    </div>
  </section>

  <section id="tab-skusales" hidden>
    <div class="card">
      <h3>SKU 销售 <span class="muted" id="skuSalesMeta"></span>
        <span class="sp" style="flex:1"></span>
        <input id="skuSalesSearch" class="skuSearch" placeholder="搜索 SKU / 商品名" style="width:220px">
      </h3>
      <div class="kpis" id="skuSalesKpis"></div>
      <div id="skuSalesTable" class="scrollbox"></div>
    </div>
  </section>

  <section id="tab-adsauth" hidden>
    <div class="card">
      <h3>认证中心 <span class="muted" id="authCenterMeta"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="authCenterRefresh">刷新状态</button>
      </h3>
      <div class="auth-grid">
        <div class="auth-card" id="authAdsCard">
          <div class="auth-head">
            <span class="auth-icon auth-icon-ads">AD</span>
            <div>
              <b>广告 API</b>
              <div class="muted auth-sub">TikTok Ads / GMV Max 数据</div>
            </div>
            <span class="auth-pill" id="authAdsPill">未授权</span>
          </div>
          <div class="auth-body" id="authAdsBody"></div>
          <div class="auth-actions">
            <button class="act" id="authAdsLogin">去授权</button>
            <button class="act" id="authAdsRelogin2">重新授权</button>
            <button class="act" id="authAdsLogout" style="border-color:rgba(224,74,74,.4);color:#f08a8a">退出账号</button>
          </div>
        </div>

        <div class="auth-card" id="authShopCard">
          <div class="auth-head">
            <span class="auth-icon auth-icon-shop">SHOP</span>
            <div>
              <b>店铺 API</b>
              <div class="muted auth-sub">TikTok Shop 订单 / 售后 / 客服</div>
            </div>
            <span class="auth-pill" id="authShopPill">未配置</span>
          </div>
          <div class="auth-body" id="authShopBody"></div>
          <div class="auth-form" id="authShopForm">
            <input id="authShopAppKey" class="vurl-input" placeholder="app_key" autocomplete="off">
            <input id="authShopAppSecret" class="vurl-input" type="password" placeholder="app_secret" autocomplete="off">
            <input id="authShopServiceId" class="vurl-input" placeholder="service_id（可选）" autocomplete="off">
            <div class="auth-form-row">
              <button class="act" id="authShopSave">保存应用</button>
              <button class="act" id="authShopAuthorize">生成授权链接</button>
            </div>
          </div>
        </div>
      </div>
      <div class="muted" id="authCenterHint" style="font-size:11.5px;margin-top:10px"></div>
    </div>

    <div class="card">
      <h3>广告授权状态 <span class="muted" id="adsAuthMeta"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="adsAuthRelogin">重新授权</button>
        <button class="act" id="adsAuthRefresh">刷新</button>
      </h3>
      <div class="kpis" id="adsAuthKpis"></div>
      <div class="muted" id="adsAuthHint" style="font-size:12px"></div>
    </div>

    <div class="card">
      <h3>所有广告户 <span class="muted" id="adsAdvertiserMeta"></span></h3>
      <div id="adsAdvertisers" class="scrollbox"></div>
    </div>

    <div class="card">
      <h3>商务中心（BC） <span class="muted" id="adsBcMeta"></span></h3>
      <div id="adsBcs"></div>
    </div>
  </section>

  <section id="tab-shopdata" hidden>
    <div class="card">
      <h3>店铺概览 <span class="muted" id="shopMeta"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="shopSync">同步到本地</button>
        <button class="act" id="shopExport">导出 CSV</button>
        <button class="act" id="shopRefresh">刷新</button>
      </h3>
      <div class="kpis" id="shopKpis"></div>
      <div class="row" style="margin:8px 0 4px">
        <input id="shopSearch" placeholder="搜索商品名 / SKU / 商品ID" style="width:280px;background:#0f131c;border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px 8px;font:12.5px inherit">
        <span class="muted" id="shopSnapshot" style="font-size:11.5px"></span>
      </div>
      <div class="muted" id="shopHint" style="font-size:12px"></div>
    </div>
    <div class="card">
      <h3>近 30 天结算趋势 <span class="muted" id="shopTrendMeta"></span></h3>
      <div id="shopTrend" class="barchart"></div>
    </div>
    <div class="card">
      <h3>商品 <span class="muted" id="shopProductMeta"></span></h3>
      <div id="shopProducts" class="scrollbox"></div>
    </div>
    <div class="card">
      <h3>结算单 <span class="muted" id="shopStatementMeta"></span></h3>
      <div id="shopStatements" class="scrollbox"></div>
    </div>
  </section>

  <section id="tab-orders" hidden>
    <div class="card">
      <h3>订单展示 <span class="muted" id="orderMeta"></span>
        <span class="sp" style="flex:1"></span>
        <span class="muted" id="orderScopeBadge" style="font-size:11.5px"></span>
        <button class="act" id="orderSync">同步订单</button>
        <button class="act" id="orderFinanceSync">同步达人/广告标记</button>
        <button class="act" id="orderImportBtn">导入后台导出表</button>
        <input type="file" id="orderImportFile" accept=".xlsx,.csv" hidden>
        <button class="act" id="orderRefresh">刷新</button>
      </h3>
      <div class="chips" id="orderGranularity" style="margin-bottom:8px">
        <button class="chip" data-granularity="day">日</button>
        <button class="chip" data-granularity="week">周</button>
        <button class="chip" data-granularity="month">月</button>
        <button class="chip" data-granularity="year">年</button>
        <button class="chip" data-granularity="custom">自定义</button>
      </div>
      <div class="row" id="orderCustomRange" hidden style="margin-bottom:8px">
        <input type="date" id="orderFrom"><span class="muted">~</span><input type="date" id="orderTo">
        <button class="act" id="orderApplyCustom">应用</button>
      </div>
      <div class="kpis" id="orderKpis"></div>
      <div class="chips" id="orderStatusTabs">
        <button class="chip" data-status="all">全部</button>
        <button class="chip" data-status="processing">处理中</button>
        <button class="chip" data-status="awaiting_shipment">待发货</button>
        <button class="chip" data-status="shipped">已发货</button>
        <button class="chip" data-status="completed">已完成</button>
        <button class="chip" data-status="cancelled">已取消</button>
      </div>
    </div>
    <div class="card">
      <h3>趋势 <span class="muted" id="orderTrendMeta"></span></h3>
      <div id="orderTrend" class="barchart"></div>
    </div>
    <div class="card">
      <h3>订单明细 <span class="muted" id="orderListMeta"></span></h3>
      <div id="orderList" class="scrollbox"></div>
    </div>
  </section>

  <section id="tab-realtime" hidden>
    <!-- 顶部：实时状态条 -->
    <div class="rt-funcbar">
    <div class="rt-topbar">
      <div class="rt-topbar-left">
        <h2 class="rt-title">实时出单</h2>
        <span class="live-pill" id="rtLivePill"><i class="live-dot"></i><span id="rtLiveText">已同步</span></span>
        <span class="rt-clock" id="rtClock">--:--:--</span>
        <span class="rt-purpose">今日卖得怎么样 · 比昨天同时段如何 · 哪类订单在跑 · 多少要发货</span>
      </div>
      <div class="rt-topbar-right">
        <label class="rt-select">时区
          <select id="rtTz">
            <option value="Europe/London">伦敦</option>
            <option value="Europe/Berlin">柏林</option>
            <option value="Asia/Shanghai">上海</option>
            <option value="America/New_York">纽约</option>
          </select>
        </label>
        <label class="rt-select">货币
          <select id="rtCurrency">
            <option value="GBP">£ GBP</option>
            <option value="USD">$ USD</option>
            <option value="EUR">€ EUR</option>
            <option value="CNY">¥ CNY</option>
          </select>
        </label>
        <label class="rt-select">刷新
          <select id="rtInterval">
            <option value="5000">5 秒</option>
            <option value="10000" selected>10 秒</option>
            <option value="30000">30 秒</option>
            <option value="0">关闭</option>
          </select>
        </label>
        <button class="act" id="rtRefresh">立即刷新</button>
      </div>
    </div>
    <div class="rt-funcrow">
      <span class="rt-func-label">订单类型</span>
      <div class="rt-type-pills" id="rtTypePills"></div>
      <span class="muted" style="font-size:10.5px;margin-left:auto">达人/广告靠结算佣金判定（滞后 3-4 天）</span>
      <button class="act" id="rtGoSellerLogin" style="padding:4px 10px;font-size:11.5px">登录卖家中心</button>
      <button class="act" id="rtSyncAffiliate" style="padding:4px 10px;font-size:11.5px" title="需要 Partner Center 开通 seller.affiliate_collaboration.read 权限">同步联盟订单</button>
      <button class="act" id="rtGoScrapeCreators" style="padding:4px 10px;font-size:11.5px">抓取后台达人名</button>
      <button class="act" id="rtGoImport" style="padding:4px 10px;font-size:11.5px">导入后台导出表 → 实时打标</button>
    </div>
    <div class="rt-progress"><span id="rtProgressBar"></span></div>
    </div>

    <!-- 四指标头 -->
    <div class="rt-hero">
      <div class="rt-hero-card rt-hero-main">
        <div class="rt-hero-label">今日 GMV</div>
        <div class="rt-hero-value" id="rtGmv">—</div>
        <div class="rt-hero-delta" id="rtGmvDelta"></div>
        <div class="rt-spark" id="rtSparkGmv"></div>
      </div>
      <div class="rt-hero-card">
        <div class="rt-hero-label">今日订单</div>
        <div class="rt-hero-value" id="rtOrders">—</div>
        <div class="rt-hero-delta" id="rtOrdersDelta"></div>
        <div class="rt-spark" id="rtSparkOrders"></div>
      </div>
      <div class="rt-hero-card">
        <div class="rt-hero-label">今日广告消耗</div>
        <div class="rt-hero-value" id="rtSpend">—</div>
        <div class="rt-hero-delta" id="rtSpendDelta"></div>
        <div class="rt-spark" id="rtSparkSpend"></div>
      </div>
      <div class="rt-hero-card rt-hero-action" id="rtActualCard">
        <div class="rt-hero-label">实际出单</div>
        <div class="rt-hero-value" id="rtActual">—</div>
        <div class="rt-hero-delta" id="rtActualDelta"></div>
        <div class="rt-hero-sub">已排除取消 / 寄样订单</div>
      </div>
    </div>

    <!-- 主体：左图表/状态，右实时流水 -->
    <div class="rt-main">
      <div class="rt-left">
        <div class="card rt-card">
          <div class="rt-card-head">
            <h3 class="rt-card-title">今日走势</h3>
            <span class="rt-legend" id="rtTrendLegend"></span>
            <span style="flex:1"></span>
            <span class="rt-seg">
              <button class="rt-seg-btn on" data-rt-metric="amount">GMV</button>
              <button class="rt-seg-btn" data-rt-metric="count">单量</button>
            </span>
            <span class="rt-seg">
              <button class="rt-seg-btn on" data-rt-mode="hour">每小时</button>
              <button class="rt-seg-btn" data-rt-mode="cum">累计</button>
            </span>
          </div>
          <div class="rt-chart-filter">
            <span class="rt-cmp-label">对比</span>
            <button class="rt-cmp-chip" data-cmp-days="1">昨天</button>
            <button class="rt-cmp-chip" data-cmp-days="2">前天</button>
            <button class="rt-cmp-chip" data-cmp-days="7">上周同日</button>
            <button class="rt-cmp-chip" data-cmp-days="30">上月同日</button>
            <input type="date" id="rtCompareDate" class="rt-cmp-date">
          </div>
          <div class="rt-chart-wrap"><div class="rt-chart" id="rtTrendChart"></div><div class="rt-tip" id="rtTrendTip" hidden></div></div>
          <div class="rt-chart-foot" id="rtTrendFoot"></div>
        </div>

        <div class="card rt-card">
          <h3>SKU 销售（今日） <span class="muted" id="rtSkuMeta"></span></h3>
          <div id="rtSkuTable" class="scrollbox"></div>
        </div>

      </div>

      <div class="rt-right">
        <div class="card rt-card rt-feed-card">
          <h3>最新出单 <span class="muted" id="rtListMeta"></span>
            <span class="sp" style="flex:1"></span>
            <input type="date" id="rtFeedDate" class="rt-cmp-date" title="选择日期查看该日出单流水；留空 = 今天">
            <span class="rt-feed-live"><i class="live-dot"></i>LIVE</span>
          </h3>
          <div class="rt-feed" id="rtList"></div>
        </div>
      </div>
    </div>

    <div class="card rt-card" style="margin-top:14px">
      <h3>每日达人销量榜 <span class="muted" id="rtCreatorMeta"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="rtGoImportFromBoard" style="padding:4px 10px;font-size:11.5px">导入后台导出表</button>
      </h3>
      <div id="rtCreatorBoard" class="scrollbox"></div>
    </div>

    <div class="card rt-card" style="margin-top:14px">
      <h3>待发货 · 最迟发货时间 <span class="muted" id="rtDeadlineMeta"></span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="rtDeadlineRefresh" style="padding:4px 10px;font-size:11.5px">刷新</button>
      </h3>
      <div id="rtDeadlineBoard" class="scrollbox"></div>
    </div>

    <div class="vmodal" id="creatorDetailModal">
      <div class="vmodal-box" style="width:min(860px,94vw)">
        <div class="vmodal-head">
          <b id="creatorDetailTitle">达人明细</b>
          <span class="muted" id="creatorDetailMeta" style="font-size:11px"></span>
          <button class="rt-modal-x" id="creatorDetailClose">×</button>
        </div>
        <div class="vmodal-body" style="grid-template-columns:1fr">
          <div>
            <h4 class="cd-sub">SKU 拆分</h4>
            <div id="creatorDetailSkus" class="scrollbox" style="max-height:240px"></div>
            <h4 class="cd-sub">当日订单（点订单可看金额明细）</h4>
            <div id="creatorDetailOrders" class="scrollbox" style="max-height:280px"></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section id="tab-video" hidden>
    <div class="card">
      <h3>新建发布任务 <span class="muted">本机调度：到点自动调用官方 API</span>
        <span class="sp" style="flex:1"></span>
        <button class="act" id="videoRefresh">刷新</button>
      </h3>
      <div class="vidform">
        <label>视频文件<input id="vidFile" placeholder="本地绝对路径，例如 D:\\videos\\a.mp4"></label>
        <label>标题<input id="vidTitle" placeholder="视频标题"></label>
        <label>商品 ID<input id="vidProduct" placeholder="可选，如 1730016130098043675"></label>
        <label>商品标题<input id="vidProductTitle" placeholder="可选"></label>
        <label>日期<input type="date" id="vidDate"></label>
        <label>时间<input type="time" id="vidTime" value="10:00"></label>
        <label>时区
          <select id="vidTz">
            <option value="Europe/London">Europe/London（英国）</option>
            <option value="Europe/Berlin">Europe/Berlin（德国）</option>
            <option value="Asia/Shanghai">Asia/Shanghai（中国）</option>
            <option value="America/New_York">America/New_York（美东）</option>
          </select>
        </label>
        <label class="chk"><input type="checkbox" id="vidDry" checked> 演练模式（只上传不发布）</label>
        <button class="act primary" id="vidCreate">加入队列</button>
      </div>
      <div class="muted" id="vidHint" style="font-size:11.5px;margin-top:6px">限制：mp4、≤20MB、宽高比 9:16~16:9。TikTok 不支持预约，由本机到点调用接口。</div>
    </div>

    <div class="card">
      <h3>任务队列 <span class="muted" id="vidMeta"></span></h3>
      <div id="vidList" class="scrollbox"></div>
    </div>
  </section>

  <section id="tab-cs" hidden>
    <div class="rt-funcbar">
      <div class="rt-topbar">
        <div class="rt-topbar-left">
          <h2 class="rt-title">客服消息</h2>
          <span class="live-pill" id="csLivePill"><i class="live-dot"></i><span id="csLiveText">已同步</span></span>
          <span class="rt-clock" id="csClock">--:--:--</span>
          <span class="rt-purpose" id="csPurpose">买家会话 · 未读消息 · 实时同步</span>
        </div>
        <div class="rt-topbar-right">
          <label class="rt-cmp-label"><input type="checkbox" id="csOnlyUnread" style="vertical-align:middle;margin-right:4px">只看未读</label>
          <label class="rt-select">刷新
            <select id="csInterval">
              <option value="5000">5 秒</option>
              <option value="10000" selected>10 秒</option>
              <option value="30000">30 秒</option>
              <option value="0">关闭</option>
            </select>
          </label>
          <button class="act" id="csRefresh">立即刷新</button>
        </div>
      </div>
      <div class="rt-progress"><span id="csProgressBar"></span></div>
    </div>

    <div class="cs-main">
      <div class="card rt-card cs-list-card">
        <h3>会话 <span class="muted" id="csConvMeta"></span></h3>
        <div class="cs-conv-list" id="csConvList"></div>
        <div class="cs-loadmore-wrap"><button class="act" id="csLoadMore" style="width:100%;font-size:11.5px">加载更多会话</button></div>
      </div>

      <div class="cs-right">
        <div class="card rt-card cs-thread-card">
          <h3 id="csThreadTitle">请选择左侧会话</h3>
          <div class="cs-thread" id="csThread"></div>
        </div>
        <div class="card rt-card cs-buyer-card" id="csBuyerCard" hidden>
          <h3>买家信息</h3>
          <div class="cs-buyer" id="csBuyer"></div>
        </div>
      </div>
    </div>
  </section>

  <section id="tab-profit" hidden>
    <div class="rt-funcbar">
      <div class="rt-topbar">
        <div class="rt-topbar-left">
          <h2 class="rt-title">利润看板</h2>
          <span class="live-pill" id="pfLivePill"><i class="live-dot"></i><span id="pfLiveText">—</span></span>
          <span class="rt-purpose" id="pfPurpose">SKU × 天 完整成本模型（CIF / 头程 / 尾程 / 佣金 / 广告 / 汇损）</span>
        </div>
        <div class="rt-topbar-right">
          <button class="act" id="pfScan">扫描日报并导入</button>
          <button class="act" id="pfRefresh">刷新</button>
        </div>
      </div>
      <div class="rt-funcrow">
        <span class="rt-func-label">站点</span>
        <div id="pfSiteChips" class="vgroup-chips"></div>
        <span class="sp" style="flex:1"></span>
        <span class="muted" id="pfRange" style="font-size:11px"></span>
      </div>
    </div>

    <div class="rt-hero" id="pfKpis"></div>

    <div class="card rt-card" style="margin-bottom:14px">
      <h3>GMV 与毛利走势 <span class="muted" id="pfChartMeta"></span></h3>
      <div id="pfChart" style="height:190px"></div>
    </div>

    <div class="pf-two">
      <div class="card rt-card">
        <h3>费用结构 <span class="muted">占不含税 GMV 比例</span></h3>
        <div id="pfCosts" class="pf-costs"></div>
      </div>
      <div class="card rt-card">
        <h3>风险 SKU <span class="muted">毛利率 &lt; 5% 或 广告 ROI &lt; 1</span></h3>
        <div id="pfRisks" class="pf-risks"></div>
      </div>
    </div>

    <div class="card rt-card">
      <h3>SKU 利润排行 <span class="muted" id="pfSkuMeta"></span></h3>
      <div class="scrollbox" id="pfTable"></div>
    </div>
  </section>

  <section id="tab-returns" hidden>
    <div class="rt-funcbar">
      <div class="rt-topbar">
        <div class="rt-topbar-left">
          <h2 class="rt-title">售后管理</h2>
          <span class="live-pill" id="rtnLivePill"><i class="live-dot"></i><span id="rtnLiveText">已同步</span></span>
          <span class="rt-purpose" id="rtnPurpose">退换货 / 仅退款 申请记录</span>
        </div>
        <div class="rt-topbar-right">
          <button class="act" id="rtnSellerLogin">登录卖家中心</button>
          <button class="act" id="rtnSellerScrape">抓取凭证图片</button>
          <button class="act" id="rtnImport">导入后台导出表</button>
          <input type="file" id="rtnImportFile" accept=".xlsx,.xls,.csv" hidden>
          <button class="act" id="rtnExport">导出表格</button>
          <button class="act" id="rtnSync">同步售后数据</button>
        </div>
      </div>
      <div class="rt-funcrow">
        <input id="rtnSearch" class="vurl-input" placeholder="搜订单号 / 售后单号 / 商品名">
        <span class="rt-func-label">状态</span>
        <div id="rtnStatusChips" class="vgroup-chips"></div>
      </div>
    </div>

    <div class="rt-hero" style="grid-template-columns:repeat(3,1fr)">
      <div class="rt-hero-card"><div class="rt-hero-label">售后单数</div><div class="rt-hero-value" id="rtnCount">—</div><div class="rt-hero-sub">当前筛选结果</div></div>
      <div class="rt-hero-card"><div class="rt-hero-label">退款金额合计</div><div class="rt-hero-value" id="rtnRefund">—</div><div class="rt-hero-sub">当前筛选结果</div></div>
      <div class="rt-hero-card"><div class="rt-hero-label">本地已存</div><div class="rt-hero-value" id="rtnLocal">—</div><div class="rt-hero-sub">条售后记录</div></div>
    </div>

    <div class="card rt-card">
      <h3>售后单列表 <span class="muted" id="rtnMeta"></span></h3>
      <div class="scrollbox" id="rtnTable"></div>
    </div>
  </section>

  <section id="tab-videos" hidden>
    <div class="rt-funcbar">
      <div class="rt-topbar">
        <div class="rt-topbar-left">
          <h2 class="rt-title">素材监控</h2>
          <span class="live-pill" id="videoLivePill"><i class="live-dot"></i><span id="videoLiveText">已同步</span></span>
          <span class="rt-clock" id="videoClock">--:--:--</span>
          <span class="rt-purpose" id="videoPurpose">多条素材一起盯播放量 · 点卡片看详情和曲线</span>
        </div>
        <div class="rt-topbar-right">
          <label class="rt-cmp-label"><input type="checkbox" id="videoAutoRefresh" checked style="vertical-align:middle;margin-right:4px">今日实时刷新</label>
          <button class="act" id="videoRefreshAll">立即刷新</button>
        </div>
      </div>
      <div class="rt-funcrow">
        <span class="rt-func-label">添加素材</span>
        <input id="videoUrlInput" class="vurl-input" placeholder="粘贴 TikTok 视频链接，可一次多个（空格 / 逗号 / 换行分隔）">
        <select id="videoKind" class="vselect">
          <option value="unknown">未分类</option>
          <option value="owned">自有素材</option>
          <option value="creator">达人素材</option>
        </select>
        <label class="rt-cmp-label"><input type="checkbox" id="videoDownload" style="vertical-align:middle;margin-right:4px">下载到本地（离线播放）</label>
        <button class="act" id="videoAddBtn">添加监控</button>
      </div>
      <div class="rt-funcrow">
        <span class="rt-func-label">达人导入</span>
        <input id="creatorHandleInput" class="vurl-input" placeholder="填达人账号（如 @midlifemum_finds），抓该达人主页的作品列表并批量导入">
        <button class="act" id="creatorScrapeBtn">抓取达人作品</button>
      </div>
      <div class="rt-progress"><span id="videoProgressBar"></span></div>
    </div>

    <div class="rt-hero" style="grid-template-columns:repeat(4,1fr)">
      <div class="rt-hero-card"><div class="rt-hero-label">监控素材</div><div class="rt-hero-value" id="videoCount">—</div><div class="rt-hero-sub">个</div></div>
      <div class="rt-hero-card"><div class="rt-hero-label">累计播放</div><div class="rt-hero-value" id="videoTotalPlays">—</div><div class="rt-hero-sub" id="videoTotalPlaysSub">全部素材合计</div></div>
      <div class="rt-hero-card"><div class="rt-hero-label">24 小时新增播放</div><div class="rt-hero-value" id="videoDelta24">—</div><div class="rt-hero-sub">对比 24 小时前</div></div>
      <div class="rt-hero-card"><div class="rt-hero-label">累计互动</div><div class="rt-hero-value" id="videoTotalEngage">—</div><div class="rt-hero-sub">点赞 + 评论 + 分享</div></div>
    </div>

    <div class="card rt-card">
      <div class="rt-card-head">
        <h3 class="rt-card-title">监控列表</h3>
        <span class="muted" id="videoListMeta"></span>
        <span class="sp" style="flex:1"></span>
        <select id="videoSort" class="vselect">
          <option value="plays">按播放量</option>
          <option value="delta">按 24h 新增</option>
          <option value="recent">按最近更新</option>
        </select>
      </div>
      <div class="vgroup-bar">
        <span class="rt-cmp-label">分组</span>
        <div id="videoGroupChips" class="vgroup-chips"></div>
        <span class="sp" style="flex:1"></span>
        <input id="videoGroupName" class="vgroup-input" placeholder="新分组名称">
        <button class="act" id="videoGroupAdd" style="padding:4px 10px;font-size:11.5px">新建分组</button>
      </div>
      <div id="videoGrid" class="vgrid"></div>
    </div>

    <div class="card rt-card">
      <div class="rt-card-head">
        <h3 class="rt-card-title">各素材近 24 小时新增播放</h3>
        <span class="rt-legend" id="videoLegend"></span>
      </div>
      <div class="rt-chart-wrap"><div class="rt-chart" id="videoChart24"></div><div class="rt-tip" id="videoTip24" hidden></div></div>
      <div class="rt-chart-foot"><span class="muted" id="videoChartFoot"></span></div>
    </div>
  </section>

  <div class="vmodal" id="videoModal">
    <div class="vmodal-box">
      <div class="vmodal-head">
        <b id="videoModalTitle">素材详情</b>
        <span class="vmodal-meta" id="videoModalMeta"></span>
        <button class="rt-modal-x" id="videoModalX">×</button>
      </div>
      <div class="vmodal-body">
        <div class="vmodal-player" id="videoModalPlayer"></div>
        <div class="vmodal-side">
          <div class="vmodal-kpis" id="videoModalKpis"></div>
          <div class="rt-chart-filter" style="margin:0 0 6px">
            <span class="rt-cmp-label">日期</span>
            <button class="rt-cmp-chip on" data-video-range="today">今天（实时）</button>
            <button class="rt-cmp-chip" data-video-range="yesterday">昨天</button>
            <button class="rt-cmp-chip" data-video-range="7d">近 7 天</button>
            <button class="rt-cmp-chip" data-video-range="30d">近 30 天</button>
          </div>
          <div class="rt-chart-filter" style="margin:0 0 8px">
            <span class="rt-cmp-label">粒度</span>
            <button class="rt-cmp-chip on" data-video-grain="hour">按小时（每小时新增播放）</button>
            <button class="rt-cmp-chip" data-video-grain="day">按天（每天新增播放）</button>
            <button class="rt-cmp-chip" id="videoBackToHour" hidden>← 返回小时</button>
          </div>
          <div class="rt-chart-filter" style="margin:0 0 8px" id="videoModalGroupRow" hidden>
            <span class="rt-cmp-label">分组</span>
            <select id="videoModalGroupSelect" class="vselect" style="padding:3px 6px;font-size:11px"></select>
          </div>
          <div class="rt-chart-wrap"><div class="rt-chart" id="videoModalChart"></div><div class="rt-tip" id="videoModalTip" hidden></div></div>
          <div class="rt-chart-foot"><span class="muted" id="videoModalFoot"></span></div>
          <div class="vmodal-actions">
            <button class="act" id="videoModalDownload">下载到本地</button>
            <button class="act" id="videoModalOpen">打开原链接</button>
            <button class="act" id="videoModalRemove">删除监控</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="vmodal" id="creatorModal">
    <div class="vmodal-box cmodal-box">
      <div class="vmodal-head">
        <b id="creatorTitle">达人作品</b>
        <span class="vmodal-meta" id="creatorMeta"></span>
        <button class="rt-modal-x" id="creatorModalX">×</button>
      </div>
      <div class="cmodal-list" id="creatorList"></div>
      <div class="cmodal-foot">
        <button class="act" id="creatorImportAll">全部导入</button>
        <button class="act" id="creatorImportSelected">导入选中</button>
        <span class="muted" id="creatorHint"></span>
      </div>
    </div>
  </div>

  <div class="vmodal" id="commentsModal">
    <div class="vmodal-box cmodal-box">
      <div class="vmodal-head">
        <b id="commentsTitle">评论</b>
        <span class="vmodal-meta" id="commentsMeta"></span>
        <button class="rt-modal-x" id="commentsModalX">×</button>
      </div>
      <div class="cmodal-list" id="commentsList"></div>
      <div class="cmodal-foot">
        <button class="act" id="commentsMore">加载更多评论</button>
        <span class="muted" id="commentsHint"></span>
      </div>
    </div>
  </div>

  <section id="tab-alerts" hidden>
    <div class="card"><h3>当前异常 <span class="muted" id="scanInfo"></span></h3><div id="activeAlerts"></div></div>
    <div class="card"><h3>历史</h3><div id="historyAlerts"></div></div>
  </section>

  <section id="tab-settings" hidden>
    <div class="card">
      <h3>监控范围 <span class="muted" id="watchInfo"></span></h3>
      <div class="tools">
        <label class="chip" id="w-all" style="cursor:pointer">全部账户</label>
        <label class="chip" id="w-sel" style="cursor:pointer">只监控左侧勾选的账户</label>
        <span class="muted">（自动扫描按这个范围；点「立即扫描」则用当前勾选）</span>
      </div>
    </div>
    <div class="card">
      <h3>监控规则</h3>
      <div class="tools">
        <label>窗口 <input id="s-days" size="4"> 天</label>
        <label>消耗 ≥ <input id="s-spend" size="6"> USD</label>
        <label>ROI 目标 <input id="s-roi" size="5"></label>
        <label>低于目标 <input id="s-ratio" size="4"> 倍告警</label>
        <label>扫描间隔 <input id="s-interval" size="4"> 分钟</label>
      </div>
      <div class="tools">
        <label>素材·止损阈值 ≥ <input id="s-creative-spend" size="5"> $（0 单判待删）</label>
        <label>看板·烧钱速度 ≥ <input id="s-speed" size="5"> $/小时（且 0 单告警）</label>
        <label>看板·断流 ≥ <input id="s-stall" size="4"> 分钟告警</label>
      </div>
    </div>
    <div class="card">
      <h3>飞书告警</h3>
      <div class="tools"><input id="s-feishu" style="flex:1;min-width:320px" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/...">
        <button class="act primary" id="btnSave">保存</button><span class="muted" id="saveInfo"></span></div>
    </div>
  </section>
  <footer>本页面由插件在本机启动（仅 127.0.0.1 可访问）；数据来自 TikTok 官方 Ads API。</footer>
</main></div>

<div class="charttip" id="chartTip"></div>

<div class="modal" id="expandModal">
  <div class="sheet" style="width:min(1180px,96vw)">
    <button class="close" id="expandClose">关闭</button>
    <h3 id="expandTitle">素材实时明细</h3>
    <div class="meta" id="expandMeta"></div>
    <div id="expandBody"></div>
  </div>
</div>

<div class="modal" id="modal">
  <div class="sheet">
    <button class="close" id="modalClose">关闭</button>
    <h3 id="modalTitle">详情</h3>
    <div class="meta" id="modalMeta"></div>
    <div class="kpis" id="modalKpis"></div>
    <div class="tools">
      <span class="chips" id="modalRangeChips">
        <button class="chip" data-days="3">3 天</button>
        <button class="chip" data-days="7">7 天</button>
        <button class="chip" data-days="14">14 天</button>
        <button class="chip" data-days="30">30 天</button>
        <button class="chip" data-mode="custom">自定义</button>
      </span>
      <span class="chips" id="modalCustomRange" hidden>
        <input type="date" id="modalStart" title="开始日期">
        <span class="muted">→</span>
        <input type="date" id="modalEnd" title="结束日期">
        <button class="act" id="modalApply">应用</button>
      </span>
      <span class="chips" id="modalMetricChips">
        <button class="chip" data-metric="cost" aria-pressed="true">消耗</button>
        <button class="chip" data-metric="revenue" aria-pressed="false">GMV</button>
        <button class="chip" data-metric="roi" aria-pressed="false">ROI</button>
        <button class="chip" data-metric="orders" aria-pressed="false">订单</button>
      </span>
    </div>
    <div class="chartwrap"><div id="modalChart"></div></div>
  </div>
</div>

<div class="dlg" id="dlg">
  <div class="dlgbox">
    <h3>添加盯盘模块</h3>
    <div class="muted" style="font-size:12px;margin-bottom:12px">一个模块盯一个对象：整个账户 / 某个广告组 / 某个广告组下的多条素材。</div>
    <div class="field"><label>搜索</label>
      <input id="dlgSearch" style="flex:1" placeholder="粘贴 素材ID 或 广告组ID（可多个，空格/逗号分隔）">
      <button class="act" id="dlgSearchGo">搜索</button>
      <button class="act" id="dlgSearchRebuild" title="重建索引（最近 7 天有消耗的对象）">重建索引</button>
    </div>
    <div id="dlgResults" class="muted" style="font-size:12px;margin:-4px 0 10px"></div>
    <div class="field"><label>账户</label><select id="dlgAccount" style="flex:1"></select></div>
    <div class="field"><label>广告组</label><select id="dlgCampaign" style="flex:1"><option value="">（整个账户）</option></select></div>
    <div class="field"><label>素材</label><div style="flex:1" id="dlgItems"><div class="loading">先选账户 / 广告组</div></div></div>
    <div class="field"><label>默认指标</label><select id="dlgLeft"><option value="cost">消耗 + 订单</option><option value="revenue">GMV + 订单</option></select>
      <span class="muted" style="font-size:11.5px">添加后可在卡片上点选任意指标（最多 2 个 → 双 Y 轴）</span></div>
    <div class="field"><label>备注</label><input id="dlgNote" style="flex:1" placeholder="例如：测新素材 / 观察前 3 小时消耗"></div>
    <div class="dlgfoot"><span class="muted" id="dlgStatus"></span>
      <button class="act" id="dlgCancel">取消</button>
      <button class="act primary" id="dlgAdd">添加到看板</button></div>
  </div>
</div>

<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (v) => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v) => Number(v || 0).toLocaleString('en-US');
const pct = (v) => (Number(v) || 0).toFixed(2) + '%';
const roiClass = (roi) => (roi >= 10 ? 'good' : roi >= 5 ? 'warn' : 'bad');
const fmtDate = (d) => { const s = String(d || ''); return /^\d{2}:\d{2}$/.test(s) ? s : s.slice(5); };

const state = { days: 7, today: false, custom: null, tab: 'realtime', tz: 'account', timezones: {}, tzTimer: null, drillSort: { field: 'cost', dir: 'desc' }, drillStatus: 'all', drillCreatives: [], drillSearch: '', products: null, expanded: {}, expandedCompare: {}, cardQueue: [], cardBusy: false, compareMetric: 'cost', compareEditor: null, videoTasks: null, shopQuery: '', orderGranularity: 'day', orderStatus: 'all', rtCurrency: 'GBP', rtTz: 'Europe/London', rtInterval: 10000, rtTrendMetric: 'amount', rtTrendMode: 'hour', csInterval: 10000, csConversationsSummary: null, csMessages: null, csActive: null, csBuyerOrders: null, csConvToken: '', rtFilters: { normal: true, sample: true, cancelled: true, ad: true, affiliate: true }, shopSort: { field: 'price', dir: 'desc' }, skuSales: null, skuSalesQuery: '', skuSalesSort: { field: 'orders', dir: 'desc' }, shopData: null, boosts: null, links: {}, boostEditor: null, boostForm: {}, metric: 'cost', selected: new Set(), accounts: [], drill: null, modal: null, watch: { accountId: '', campaignId: '', itemId: '', metric: 'cost', timer: null, campaigns: [] } };

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(path + ' HTTP ' + res.status);
  return res.json();
}
const accountQuery = () => (state.selected.size ? Array.from(state.selected).join(',') : '');
const rangeQuery = () => {
  const parts = ['days=' + state.days, 'today=' + (state.today ? '1' : '0')];
  if (state.custom && state.custom.start && state.custom.end) {
    parts.push('start=' + encodeURIComponent(state.custom.start), 'end=' + encodeURIComponent(state.custom.end));
  }
  return parts.join('&');
};

/* ---------------- SVG 折线图（无依赖） ---------------- */
function lineChart(seriesList, metric, opts) {
  const width = (opts && opts.width) || 760, height = (opts && opts.height) || 260;
  const pad = { left: 54, right: 16, top: 14, bottom: 26 };
  const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
  const dates = [...new Set(seriesList.flatMap((s) => s.points.map((p) => p.date)))].sort();
  if (!dates.length) return '<div class="empty">暂无数据</div>';
  const valueOf = (point) => Number(point[metric]) || 0;
  const values = seriesList.flatMap((s) => s.points.map(valueOf));
  const maxV = Math.max(1, ...values) * 1.12;
  const x = (date) => pad.left + (dates.length === 1 ? innerW / 2 : (dates.indexOf(date) / (dates.length - 1)) * innerW);
  const y = (value) => pad.top + innerH - (value / maxV) * innerH;
  const ticks = 4;
  const moneyMetric = metric === 'cost' || metric === 'revenue';
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" data-w="' + width + '" data-pl="' + pad.left + '" data-pr="' + pad.right + '" preserveAspectRatio="none">';
  for (let i = 0; i <= ticks; i++) {
    const vy = pad.top + (innerH / ticks) * i;
    const label = maxV * (1 - i / ticks);
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + vy + '" y2="' + vy + '" stroke="#242a3a" stroke-width="1"/>';
    svg += '<text x="' + (pad.left - 8) + '" y="' + (vy + 4) + '" fill="#8f97a8" font-size="10.5" text-anchor="end">' +
      (moneyMetric ? '$' + Math.round(label) : metric === 'roi' ? label.toFixed(1) : Math.round(label)) + '</text>';
  }
  const step = Math.max(1, Math.ceil(dates.length / 9));
  dates.forEach((date, i) => {
    if (i % step !== 0 && i !== dates.length - 1) return;
    svg += '<text x="' + x(date) + '" y="' + (height - 8) + '" fill="#8f97a8" font-size="10.5" text-anchor="middle">' + esc(fmtDate(date)) + '</text>';
  });
  for (const series of seriesList) {
    const byDate = new Map(series.points.map((p) => [p.date, p]));
    let path = '';
    dates.forEach((date, i) => {
      const point = byDate.get(date);
      if (!point) return;
      path += (path ? ' L' : 'M') + x(date).toFixed(1) + ' ' + y(valueOf(point)).toFixed(1);
      void i;
    });
    if (!path) continue;
    svg += '<path d="' + path + '" fill="none" stroke="' + series.color + '" stroke-width="2" stroke-linejoin="round"/>';
    for (const point of series.points) {
      svg += '<circle cx="' + x(point.date) + '" cy="' + y(valueOf(point)) + '" r="2.6" fill="' + series.color + '"><title>' +
        esc(point.date) + ' · ' + esc(series.name) + ' · ' + (moneyMetric ? money(valueOf(point)) : valueOf(point)) + '</title></circle>';
    }
  }
  svg += '</svg>';
  return svg;
}
function sparkline(points, metric) {
  if (!points || !points.length) return '';
  const values = points.map((p) => Number(p[metric]) || 0);
  const max = Math.max(1, ...values);
  const w = 96, h = 22;
  const path = values.map((v, i) => (i === 0 ? 'M' : 'L') + ((i / Math.max(1, values.length - 1)) * w).toFixed(1) + ' ' + (h - (v / max) * (h - 2) - 1).toFixed(1)).join(' ');
  return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '"><path d="' + path + '" fill="none" stroke="#4f7cff" stroke-width="1.6"/></svg>';
}
const PALETTE = ['#4f7cff', '#2fbf87', '#e7a33c', '#ef4d5a', '#a06bff', '#38bdf8'];
const TZ_LIST = [["account","跟随全局"],["UTC","UTC"],["Europe/London","英国 London"],["Europe/Berlin","德国 Berlin"],["Europe/Paris","法国 Paris"],["Europe/Madrid","西班牙 Madrid"],["Europe/Rome","意大利 Rome"],["America/New_York","美东 New York"],["America/Chicago","美中 Chicago"],["America/Denver","美山 Denver"],["America/Los_Angeles","美西 Los Angeles"],["America/Sao_Paulo","巴西 São Paulo"],["America/Mexico_City","墨西哥 Mexico"],["Asia/Dubai","中东 Dubai"],["Asia/Kolkata","印度 Kolkata"],["Asia/Jakarta","印尼 Jakarta"],["Asia/Singapore","新加坡 Singapore"],["Asia/Manila","菲律宾 Manila"],["Asia/Bangkok","泰国 Bangkok"],["Asia/Ho_Chi_Minh","越南 Vietnam"],["Asia/Shanghai","中国 Shanghai"],["Asia/Tokyo","日本 Tokyo"],["Asia/Seoul","韩国 Seoul"],["Australia/Sydney","澳洲 Sydney"],["Pacific/Auckland","新西兰 Auckland"]];
function TZ_OPTIONS_HTML(current) {
  return TZ_LIST.map(([value, label]) => '<option value="' + value + '"' + (value === current ? ' selected' : '') + '>' + label + '</option>').join('');
}

const CHART_METRICS = {
  cost: { key: 'cost', label: '消耗', color: '#4f7cff', unit: 'money' },
  orders: { key: 'orders', label: '订单', color: '#e7a33c', unit: 'count' },
  revenue: { key: 'revenue', label: 'GMV', color: '#2fbf87', unit: 'money' },
  roi: { key: 'roi', label: 'ROI', color: '#a06bff', unit: 'ratio' },
  cpo: { key: 'cpo', label: '单均', color: '#38bdf8', unit: 'money' },
};

function ensureChartTip() {
  let tip = document.getElementById('chartTip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'chartTip';
    tip.className = 'charttip';
    document.body.appendChild(tip);
  }
  return tip;
}

/**
 * Bind a hover tooltip to a chart: shows every metric value at the hovered time
 * point (instead of relying on the native SVG <title>).
 * @param {Element|null} wrap 元素（含 svg）
 * @param {Array<object>} points 数据点
 * @param {string[]} metricKeys 要展示的指标
 */
function bindChartTip(wrap, points, metricKeys) {
  if (!wrap || !Array.isArray(points) || points.length === 0) return;
  const svg = wrap.querySelector('svg');
  if (!svg || svg.dataset.tipBound) return;
  svg.dataset.tipBound = '1';
  const width = Number(svg.dataset.w) || 760;
  const padLeft = Number(svg.dataset.pl) || 54;
  const padRight = Number(svg.dataset.pr) || 16;
  const tip = ensureChartTip();
  const ns = 'http://www.w3.org/2000/svg';
  let crosshair = svg.querySelector('.crosshair');
  if (!crosshair) {
    crosshair = document.createElementNS(ns, 'line');
    crosshair.setAttribute('class', 'crosshair');
    crosshair.setAttribute('stroke', '#6b7488');
    crosshair.setAttribute('stroke-width', '1');
    crosshair.setAttribute('stroke-dasharray', '3 3');
    crosshair.setAttribute('y1', '12');
    crosshair.setAttribute('y2', String((svg.viewBox.baseVal.height || 240) - 26));
    crosshair.style.display = 'none';
    svg.appendChild(crosshair);
  }
  // 前缀和：截至当前小时的累计消耗/订单
  const cumulative = (() => {
    let cost = 0;
    let orders = 0;
    return points.map((point) => {
      cost += Number(point.cost) || 0;
      orders += Number(point.orders) || 0;
      return { cost, orders };
    });
  })();
  const highlightDots = (pointX) => {
    for (const circle of svg.querySelectorAll('circle')) {
      const cx = Number(circle.getAttribute('cx'));
      if (Math.abs(cx - pointX) <= 1.6) {
        if (!circle.dataset.baseR) circle.dataset.baseR = circle.getAttribute('r') || '2.6';
        circle.setAttribute('r', '4.6');
        circle.setAttribute('stroke', '#0b0d12');
        circle.setAttribute('stroke-width', '1.4');
      } else if (circle.dataset.baseR) {
        circle.setAttribute('r', circle.dataset.baseR);
        circle.removeAttribute('stroke');
        circle.removeAttribute('stroke-width');
      }
    }
  };
  const clearDots = () => {
    for (const circle of svg.querySelectorAll('circle')) {
      if (circle.dataset.baseR) {
        circle.setAttribute('r', circle.dataset.baseR);
        circle.removeAttribute('stroke');
        circle.removeAttribute('stroke-width');
      }
    }
  };
  const fmt = (metric, value) => {
    const meta = CHART_METRICS[metric] || { unit: 'count' };
    if (meta.unit === 'money') return money(value);
    if (meta.unit === 'ratio') return String(Number(value || 0).toFixed(2));
    return num(value);
  };
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relativeX = ((event.clientX - rect.left) / rect.width) * width;
    const inner = Math.max(1, width - padLeft - padRight);
    const ratio = Math.min(1, Math.max(0, (relativeX - padLeft) / inner));
    const index = Math.round(ratio * (points.length - 1));
    const point = points[index];
    if (!point) return;
    const rows = metricKeys.map((metric) => {
      const meta = CHART_METRICS[metric] || { label: metric, color: '#8f97a8' };
      return '<div class="r"><i style="background:' + meta.color + '"></i>' + meta.label + '<b>' + fmt(metric, point[metric]) + '</b></div>';
    }).join('');
    const innerSpan = Math.max(1, width - padLeft - padRight);
    const pointX = padLeft + ratio * innerSpan;
    crosshair.setAttribute('x1', String(pointX));
    crosshair.setAttribute('x2', String(pointX));
    crosshair.style.display = '';
    highlightDots(pointX);
    const running = cumulative[index] || { cost: 0, orders: 0 };
    tip.innerHTML = '<div class="t">' + esc(point.hour || point.date || '') + '</div>' + rows +
      '<div class="r sep"><i style="background:#5b6478"></i>截至本小时<b>' + money(running.cost) + ' / ' + num(running.orders) + ' 单</b></div>';
    tip.style.display = 'block';
    const tipWidth = 150;
    const left = event.clientX + 14 + tipWidth > window.innerWidth ? event.clientX - tipWidth - 10 : event.clientX + 14;
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, event.clientY - 12) + 'px';
  };
  svg.addEventListener('mousemove', show);
  svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; crosshair.style.display = 'none'; clearDots(); });
  wrap.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}

/** 某个 IANA 时区在指定时刻相对 UTC 的偏移（分钟） */
function zoneOffsetMinutes(timeZone, date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const parts = formatter.formatToParts(date).reduce((acc, part) => { if (part.type !== 'literal') acc[part.type] = part.value; return acc; }, {});
    const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch {
    return 0;
  }
}

function formatInZone(timeZone, date = new Date()) {
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
  } catch {
    return date.toLocaleTimeString('zh-CN');
  }
}

/** 把某个账户的小时序列换算到目标时区（accountTz 是 TikTok 报表口径） */
function shiftSeries(points, accountTz, targetTz) {
  if (!points || !points.length || !targetTz || targetTz === 'account') return points;
  const fromOffset = zoneOffsetMinutes(accountTz || 'UTC');
  const toOffset = zoneOffsetMinutes(targetTz);
  const shift = (toOffset - fromOffset) / 60;
  if (!shift) return points;
  // 只换标签、不打乱顺序：数据点的顺序对应账户时区的自然时间流，
  // 跨天时标签会绕回 00:00..，这样曲线形状不变、横轴显示目标时区。
  return points.map((point) => {
    const raw = String(point.hour || '');
    const hour = Number(raw.slice(0, 2));
    if (Number.isNaN(hour)) return point;
    const next = ((hour + shift) % 24 + 24) % 24;
    const label = String(Math.round(next)).padStart(2, '0') + raw.slice(2);
    return { ...point, hour: label, date: label };
  });
}

const spinnerHtml = (label) => '<div class="loadingBox"><span class="spinner"></span>' + esc(label || '加载中…') + '</div>';
const postUrl = (itemId) => 'https://www.tiktok.com/video/' + encodeURIComponent(itemId);
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    const node = $('#boardStatus');
    if (node) node.textContent = '已复制作品ID ' + text + '（可到商家中心搜索）';
  } catch {
    window.prompt('复制这个作品ID:', text);
  }
}
const STATUS_META = {
  kill: { label: '待删', cls: 'bad' },
  watch: { label: '观察', cls: 'warn' },
  scale: { label: '加热', cls: 'good' },
  normal: { label: '正常', cls: '' },
};

/* ---------------- 账户 ---------------- */
async function loadAccounts() {
  const data = await api('/api/accounts');
  state.accounts = data.accounts || [];
  const box = $('#accountList');
  if (!state.accounts.length) { box.innerHTML = '<div class="empty">未授权或没有可跑的店铺</div>'; return; }
  box.innerHTML = '<label class="acct"><input type="checkbox" id="chkAll" checked> 全部合并 <small>合并看</small></label>' +
    state.accounts.map((account) => '<label class="acct"><input type="checkbox" data-account="' + esc(account.advertiserId) + '"> ' +
      esc(account.storeName) + ' <small>' + esc(String(account.advertiserName).slice(0, 6)) + '</small></label>').join('');
  $('#chkAll').addEventListener('change', () => {
    state.selected.clear();
    for (const el of document.querySelectorAll('[data-account]')) el.checked = false;
    $('#pageSub').textContent = '全部账户合并';
    render();
  });
  for (const el of document.querySelectorAll('[data-account]')) {
    el.addEventListener('change', () => {
      if (el.checked) state.selected.add(el.dataset.account); else state.selected.delete(el.dataset.account);
      $('#chkAll').checked = state.selected.size === 0;
      $('#pageSub').textContent = state.selected.size === 0
        ? '全部账户合并'
        : state.selected.size === 1
          ? '单账户：' + ((state.accounts.find((a) => a.advertiserId === Array.from(state.selected)[0]) || {}).storeName || '')
          : state.selected.size + ' 个账户分开对比';
      render();
    });
  }
  $('#pageSub').textContent = '全部账户合并';
}

/* ---------------- 展示台 ---------------- */
async function renderDesk() {
  const data = await api('/api/desk?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
  const totals = data.totals;
  $('#kpis').innerHTML = [
    ['消耗', money(totals.cost)], ['订单', num(totals.orders)], ['GMV', money(totals.revenue)],
    ['ROI', '<span class="' + roiClass(totals.roi) + '">' + totals.roi + '</span>'], ['单均成本', money(totals.costPerOrder)],
  ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join('');

  const split = data.accounts.length > 1;
  const series = split
    ? data.accounts.map((row, index) => ({ name: row.name, color: PALETTE[index % PALETTE.length], points: row.series || [] }))
    : [{ name: data.accounts[0] ? data.accounts[0].name : '合计', color: PALETTE[0], points: data.mergedSeries || [] }];
  $('#chartHint').textContent = (data.range && data.range.today ? '今日按小时 · ' : '') + (split ? '按账户分开对比（' + data.accounts.length + ' 条线）' : '合并视图');
  $('#mainChart').innerHTML = lineChart(series, state.metric, { width: 820, height: 280 });
  {
    const merged = new Map();
    for (const item of series) {
      for (const point of item.points || []) {
        const bucket = merged.get(point.date) || { date: point.date, hour: point.hour || point.date, cost: 0, orders: 0, revenue: 0 };
        bucket.cost += Number(point.cost) || 0;
        bucket.orders += Number(point.orders) || 0;
        bucket.revenue += Number(point.revenue) || 0;
        bucket.roi = bucket.cost > 0 ? Number((bucket.revenue / bucket.cost).toFixed(2)) : 0;
        merged.set(point.date, bucket);
      }
    }
    const deskPoints = [...merged.values()].sort((left, right) => String(left.date).localeCompare(String(right.date)));
    bindChartTip($('#mainChart'), deskPoints, ['cost', 'orders', 'revenue', 'roi']);
  }
  $('#mainLegend').innerHTML = split
    ? series.map((s) => '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>').join('')
    : '<span><i style="background:' + PALETTE[0] + '"></i>' + esc(series[0].name) + '</span>';

  $('#accountTable').innerHTML = data.accounts.length ? '<table><thead><tr><th>账户</th><th class="num">消耗</th><th class="num">订单</th><th class="num">GMV</th><th class="num">ROI</th><th class="num">单均</th></tr></thead><tbody>' +
    data.accounts.map((row) => '<tr class="click" data-drill-account="' + esc(row.advertiserId) + '"><td title="' + esc(row.name) + '">' + esc(row.name) + '</td><td class="num">' + money(row.cost) +
      '</td><td class="num">' + num(row.orders) + '</td><td class="num">' + money(row.revenue) + '</td><td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td><td class="num">' + money(row.costPerOrder) + '</td></tr>').join('') +
    '</tbody></table>' : '<div class="empty">暂无数据</div>';
  for (const tr of document.querySelectorAll('[data-drill-account]')) {
    tr.addEventListener('click', () => {
      const account = data.accounts.find((entry) => entry.advertiserId === tr.dataset.drillAccount);
      openModal({ kind: 'account', advertiserId: tr.dataset.drillAccount, name: account ? account.name : '账户', days: state.days });
    });
  }
}


/* ---------------- 盯盘看板（模块化） ---------------- */
const board = { modules: [], data: [], timer: null, editing: null, pick: { advertiserId: '', campaignId: '', items: new Set(), note: '', leftMetric: 'cost', campaignName: '', itemNames: {} } };

async function renderWatch() {
  // 先用手上（或上次会话）的数据立刻画出来，再后台刷新，避免切回盯盘时一片空白
  if (!board.modules.length) {
    try {
      const cached = JSON.parse(sessionStorage.getItem('tiktok-ads-board-cache') || 'null');
      if (cached && Array.isArray(cached) && cached.length) {
        board.data = cached;
        renderBoardCards();
        $('#boardHint').hidden = true;
      }
    } catch { /* ignore */ }
  }
  await refreshBoard();
  restartBoardTimer();
  setIntervalBoardCountdown();
}

function boardInterval() {
  const stored = Number(localStorage.getItem('tiktok-ads-board-interval'));
  return [15, 30, 60].includes(stored) ? stored : 60;
}

function restartBoardTimer() {
  if (board.timer) clearInterval(board.timer);
  const seconds = boardInterval();
  board.timer = setInterval(() => { if (state.tab === 'watch') refreshBoard(); }, seconds * 1000);
}

let boardCountdown = null;
function setIntervalBoardCountdown() {
  if (boardCountdown) clearInterval(boardCountdown);
  let remaining = boardInterval();
  boardCountdown = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) remaining = boardInterval();
    const node = $('#boardLive');
    if (node) node.textContent = '自动刷新 ' + boardInterval() + 's · 倒计时 ' + remaining + 's';
  }, 1000);
}

function exportBoardCsv() {
  const rows = [['模块', '类型', '账户', '广告组', '素材ID', '今日消耗', '订单', 'GMV', 'ROI', '单均', '备注']];
  for (const entry of board.data) {
    const module = entry.module || {};
    const totals = entry.totals || {};
    rows.push([
      entry.label || '',
      module.kind === 'account' ? '户' : module.kind === 'campaign' ? '组' : '素材',
      module.storeName || '',
      module.campaignName || '',
      (module.itemIds || []).join(' '),
      totals.cost || 0,
      totals.orders || 0,
      totals.revenue || 0,
      totals.roi || 0,
      totals.costPerOrder || 0,
      module.note || '',
    ]);
  }
  const csv = rows.map((row) => row.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = '盯盘看板_' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
}

async function loadTimezones() {
  try {
    const data = await api('/api/timezones');
    state.timezones = {};
    for (const row of data.accounts || []) state.timezones[row.advertiserId] = row.timezone || 'UTC';
    state.timezoneList = data.accounts || [];
  } catch { /* 时区拿不到就按 UTC 展示 */ }
}

function timezoneForAccount(advertiserId) {
  if (state.tz !== 'account' && state.tz) return state.tz;
  return state.timezones[advertiserId] || 'UTC';
}

function startTzClock() {
  if (state.tzTimer) clearInterval(state.tzTimer);
  const tick = () => {
    const zone = state.tz !== 'account' && state.tz ? state.tz : (state.timezones[Object.keys(state.timezones)[0]] || 'UTC');
    const node = $('#tzClock');
    if (node) node.textContent = formatInZone(zone);
    for (const clock of document.querySelectorAll('[data-card-clock]')) {
      const moduleId = clock.dataset.cardClock;
      const module = (board.modules || []).find((item) => item.id === moduleId);
      const cardZone = (module && module.tz && module.tz !== 'account')
        ? module.tz
        : (state.tz !== 'account' && state.tz ? state.tz : (state.timezones[(module && module.advertiserId) || ''] || 'UTC'));
      clock.textContent = formatInZone(cardZone);
    }
  };
  tick();
  state.tzTimer = setInterval(tick, 1000);
}

/** 加热记录 + 视频进入链接：本地文件，随看板刷新一起拉 */
async function loadBoosts() {
  try {
    const data = await api('/api/boosts');
    state.boosts = data.records || [];
    state.links = data.links || {};
  } catch (error) {
    console.warn('加热记录加载失败', error);
  }
}

/** 素材实时数据：一次拉全部（服务端 45 秒缓存），所有卡片共用 */
async function loadCreativeBoard() {
  const now = Date.now();
  if (state.creativeBoard && now - (state.creativeBoardAt || 0) < 45_000) return;
  try {
    const data = await api('/api/creative-board?' + rangeQuery());
    state.creativeBoard = data;
    state.creativeBoardAt = now;
  } catch (error) {
    console.warn('素材看板加载失败', error);
  }
}

async function refreshBoard(options = {}) {
  try {
    // 一次请求拿全部（/api/board/data 自带模块元数据），不再「先列表再数据」两趟
    const data = await api('/api/board/data');
    board.data = data.modules || [];
    board.modules = board.data.map((entry) => entry.module).filter(Boolean);
    if (!board.data.length) {
      $('#boardGrid').innerHTML = '';
      $('#boardHint').hidden = false;
      const emptySummary = $('#boardSummary');
      if (emptySummary) emptySummary.textContent = '暂无模块';
      return;
    }
    $('#boardHint').hidden = true;
    try { sessionStorage.setItem('tiktok-ads-board-cache', JSON.stringify(board.data)); } catch { /* quota */ }
    const alertCount = board.data.reduce((sum, entry) => sum + (entry.alerts ? entry.alerts.length : 0), 0);
    const summary = $('#boardSummary');
    if (summary) summary.textContent = board.data.length + ' 个模块' + (alertCount ? ' · ' + alertCount + ' 条告警' : ' · 无告警');
    await loadBoosts();
    renderBoardCards();
    void options;
  } catch (error) {
    $('#boardHint').hidden = false;
    $('#boardHint').textContent = '加载失败：' + error.message;
  }
}

function renderBoardCards() {
  const grid = $('#boardGrid');
  grid.innerHTML = board.data.map((entry) => boardCard(entry)).join('');
  const cardNodes = grid.querySelectorAll('.bcard');
  board.data.forEach((entry, index) => {
    const node = cardNodes[index];
    if (!node) return;
    const metrics = (entry.module && entry.module.metrics && entry.module.metrics.length ? entry.module.metrics : ['cost', 'orders']);
    const cardTz = state.timezones[(entry.module && entry.module.advertiserId) || ''] || 'UTC';
    const cardTarget = entry.module && entry.module.tz && entry.module.tz !== 'account' ? entry.module.tz : state.tz;
    bindChartTip(node.querySelector('.chartwrap'), shiftSeries(entry.series || [], cardTz, cardTarget), metrics);
  });
  for (const button of grid.querySelectorAll('[data-module-remove]')) {
    button.addEventListener('click', async () => {
      const entry = board.data.find((item) => item.module && item.module.id === button.dataset.moduleRemove);
      const label = entry ? entry.label : '这个模块';
      if (!window.confirm('删除盯盘模块「' + label + '」？')) return;
      const id = button.dataset.moduleRemove;
      // 本地先行：立刻从界面移除，后台再删，失败回滚
      const snapshot = board.data.slice();
      board.data = board.data.filter((entry) => !entry.module || entry.module.id !== id);
      board.modules = board.data.map((entry) => entry.module).filter(Boolean);
      renderBoardCards();
      try {
        await api('/api/board/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
        refreshBoard({ silent: true });
      } catch (error) {
        board.data = snapshot;
        renderBoardCards();
        alert('删除失败：' + error.message);
      }
    });
  }
  for (const note of grid.querySelectorAll('[data-module-note]')) {
    note.addEventListener('blur', async () => {
      const id = note.dataset.moduleNote;
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, note: note.value }) });
      $('#boardStatus').textContent = '备注已保存';
    });
  }
  for (const tile of grid.querySelectorAll('[data-kpi-metric]')) {
    tile.addEventListener('click', async () => {
      const holder = tile.closest('[data-module-metrics]');
      const moduleId = holder ? holder.dataset.moduleMetrics : '';
      const module = board.modules.find((candidate) => candidate.id === moduleId);
      if (!module) return;
      const metric = tile.dataset.kpiMetric;
      // 日期对比开启时占掉一个名额：左边只能选 1 个指标
      const limit = (module.compare || 'off') === 'off' ? 2 : 1;
      let metrics = Array.isArray(module.metrics) && module.metrics.length ? [...module.metrics] : ['cost', 'orders'];
      if (metrics.includes(metric)) {
        if (metrics.length === 1) return; // 至少留一个
        metrics = metrics.filter((item) => item !== metric);
      } else {
        metrics = [...metrics, metric].slice(-limit);
      }
      module.metrics = metrics;
      const entry = board.data.find((item) => item.module && item.module.id === moduleId);
      if (entry) entry.module = { ...entry.module, metrics };
      renderBoardCards();
      try {
        await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: moduleId, metrics }) });
        $('#boardStatus').textContent = '指标已更新（已保存）';
      } catch (error) {
        $('#boardStatus').textContent = '保存失败：' + error.message;
      }
    });
  }
  for (const select of grid.querySelectorAll('[data-module-left]')) {
    select.addEventListener('change', async () => {
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: select.dataset.moduleLeft, leftMetric: select.value }) });
      refreshBoard();
    });
  }
  for (const slot of grid.querySelectorAll('[data-compare-slot]')) {
    slot.addEventListener('click', async (event) => {
      event.stopPropagation();
      if (event.target.closest('[data-compare-expand]')) return;
      const id = slot.dataset.compareSlot;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (!module) return;
      const turningOn = (module.compare || 'off') === 'off';
      if (turningOn) {
        // 对比占掉一个名额：只保留当前第一个指标（左轴）
        if (Array.isArray(module.metrics) && module.metrics.length > 1) {
          module.metrics = [module.metrics[0]];
          const entryForMetrics = board.data.find((item) => item.module && item.module.id === id);
          if (entryForMetrics) entryForMetrics.module = { ...entryForMetrics.module, metrics: module.metrics };
        }
        module.compare = 'date';
        if (!module.compareDate) {
          const yesterday = new Date(Date.now() - 86_400_000);
          const pad2 = (value) => String(value).padStart(2, '0');
          module.compareDate = yesterday.getFullYear() + '-' + pad2(yesterday.getMonth() + 1) + '-' + pad2(yesterday.getDate());
        }
        state.compareEditor = id;
      } else {
        module.compare = 'off';
        state.compareEditor = null;
      }
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, compare: module.compare, compareDate: module.compareDate };
      renderBoardCards();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, compare: module.compare, compareDate: module.compareDate, metrics: module.metrics }) });
    });
  }
  for (const button of grid.querySelectorAll('[data-compare-expand]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      state.compareEditor = state.compareEditor === button.dataset.compareExpand ? null : button.dataset.compareExpand;
      renderBoardCards();
    });
  }
  for (const input of grid.querySelectorAll('[data-compare-date]')) {
    input.addEventListener('change', async (event) => {
      event.stopPropagation();
      const id = input.dataset.compareDate;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (!module || !input.value) return;
      module.compare = 'date';
      module.compareDate = input.value;
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, compare: 'date', compareDate: input.value };
      renderBoardCards();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, compare: 'date', compareDate: input.value }) });
    });
  }
  for (const button of grid.querySelectorAll('[data-compare-quick]')) {
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const id = button.dataset.moduleId;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (!module) return;
      const days = button.dataset.compareQuick === '2days' ? 2 : button.dataset.compareQuick === '7days' ? 7 : 1;
      const target = new Date(Date.now() - days * 86_400_000);
      const pad2 = (value) => String(value).padStart(2, '0');
      const date = target.getFullYear() + '-' + pad2(target.getMonth() + 1) + '-' + pad2(target.getDate());
      module.compare = 'date';
      module.compareDate = date;
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, compare: 'date', compareDate: date };
      renderBoardCards();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, compare: 'date', compareDate: date }) });
    });
  }
  for (const node of grid.querySelectorAll('[data-compare-wrap]')) loadCompare(node.dataset.compareWrap);
  for (const button of grid.querySelectorAll('[data-module-view]')) {
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const id = button.dataset.moduleView;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (!module) return;
      const current = module.view || (module.kind === 'items' ? 'items' : 'chart');
      const next = current === 'items' ? 'chart' : 'items';
      module.view = next;
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, view: next };
      renderBoardCards();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, view: next }) });
    });
  }
  for (const select of grid.querySelectorAll('[data-card-tz]')) {
    select.addEventListener('change', async (event) => {
      event.stopPropagation();
      const id = select.dataset.cardTz;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (module) module.tz = select.value;
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, tz: select.value };
      renderBoardCards();
      startTzClock();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, tz: select.value }) });
    });
  }

  for (const button of grid.querySelectorAll('[data-module-width]')) {
    button.addEventListener('click', async () => {
      const id = button.dataset.moduleWidth;
      const module = board.modules.find((candidate) => candidate.id === id);
      if (!module) return;
      const width = module.width === 'half' ? 'full' : 'half';
      module.width = width;
      const entry = board.data.find((item) => item.module && item.module.id === id);
      if (entry) entry.module = { ...entry.module, width };
      renderBoardCards();
      await api('/api/board/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, width }) });
    });
  }
  for (const button of document.querySelectorAll('[data-copy-item]')) {
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      await copyText(button.dataset.copyItem);
    });
  }
  for (const button of grid.querySelectorAll('[data-module-refresh]')) {
    button.addEventListener('click', refreshBoard);
  }
}

function boardCard(entry) {
  const module = entry.module || {};
  if (entry.loading) {
    return '<div class="card bcard"><div class="bhead"><div class="btitle">' + esc(entry.label || module.label || '新模块') + '</div>' +
      '<span class="muted" style="font-size:11.5px">正在拉取数据…</span></div>' +
      spinnerHtml('首次加载约 3~10 秒') + '</div>';
  }
  const totals = entry.totals || { cost: 0, orders: 0, revenue: 0, roi: 0, costPerOrder: 0 };
  const leftMetric = module.leftMetric === 'revenue' ? 'revenue' : 'cost';
  const leftLabel = leftMetric === 'revenue' ? 'GMV' : '消耗';
  const view = module.view === 'chart' ? 'chart' : 'items';
  const accountTz = state.timezones[module.advertiserId] || 'UTC';
  const targetTz = module.tz && module.tz !== 'account' ? module.tz : state.tz;
  const points = shiftSeries(entry.series || [], accountTz, targetTz);
  const chain = [
    esc(module.storeName || module.accountName || module.advertiserId || '账户'),
    module.campaignName ? esc(module.campaignName) : (module.campaignId ? esc(module.campaignId) : ''),
    module.itemIds && module.itemIds.length ? (module.itemIds.length === 1 ? '素材 ' + esc(String(module.itemIds[0]).slice(-8)) : '素材 ' + module.itemIds.map((id) => esc(String(id).slice(-6))).join(' + ')) : '',
  ].filter(Boolean).join(' <span class="muted">›</span> ');
  const errorLine = entry.error ? '<div class="bad" style="font-size:11.5px;margin-bottom:6px">' + esc(entry.error) + '</div>' : '';
  const sampledHint = entry.sampled && points.length < 3 && !entry.error
    ? '<div class="muted" style="font-size:11.5px;margin-bottom:6px">采样中：每分钟记录一个累计值，曲线会随数据累积画出来（TikTok 不提供素材级小时数据）</div>'
    : '';
  const itemList = entry.items && entry.items.length
    ? '<div class="bItems">' + entry.items.map((item) =>
      '<div class="bItem">' +
        '<span class="pid" data-copy-item="' + esc(item.itemId) + '" title="点击复制作品ID">' + esc(item.itemId) + '</span>' +
        '<span class="muted">' + money(item.cost) + ' · ' + num(item.orders) + ' 单 · ROI ' + item.roi + '</span>' +
        '<button class="act" data-copy-item="' + esc(item.itemId) + '">复制</button>' +
      '</div>').join('') + '</div>'
    : '';
  const compareMode = module.compare || 'off';
  const chartBlock = compareMode === 'off'
    ? '<div class="chartwrap">' + (points.length ? metricChart(points, module) : '<div class="empty">今天还没有数据</div>') + '</div>'
    : '<div class="chartwrap compareWrap" data-compare-wrap="' + esc(module.id || '') + '">' + spinnerHtml('拉取对比数据…') + '</div>';
  return '<div class="card bcard ' + (module.width === 'half' ? 'half' : 'full') + '">' +
    '<div class="bhead"><div class="btitle" title="' + esc(entry.label || '') + '">' + chain + '</div>' +
      '<span class="badge kind-' + esc(module.kind) + '">' + (module.kind === 'account' ? '户' : module.kind === 'campaign' ? '组' : '素材') + '</span>' +
      '<span class="cardClockBig" data-card-clock="' + esc(module.id || '') + '">--:--:--</span>' +
      '<select class="cardTz" data-card-tz="' + esc(module.id || '') + '" title="这张卡片使用的时区">' +
        TZ_OPTIONS_HTML(module.tz || 'account') +
      '</select>' +
      '<button class="act" data-module-remove="' + esc(module.id || '') + '" title="删除模块">删</button>' +
    '</div>' +
    '<div class="bkpis" data-module-metrics="' + esc(module.id || '') + '">' +
      kpiTile(module, 'cost', '今日消耗', money(totals.cost)) +
      kpiTile(module, 'orders', '订单', num(totals.orders)) +
      kpiTile(module, 'revenue', 'GMV', money(totals.revenue)) +
      kpiTile(module, 'roi', 'ROI', '<b class="' + roiClass(totals.roi) + '">' + (totals.roi || 0) + '</b>') +
      kpiTile(module, 'cpo', '单均', money(totals.costPerOrder)) +
      '<span class="cmpDivider"></span>' +
      '<button class="cmpBtn' + (compareMode !== 'off' ? ' on' : '') + '" data-compare-slot="' + esc(module.id || '') + '" title="日期对比：与指定历史日期比较（不占用指标名额）">' +
        '📅 ' + (compareMode !== 'off' ? esc(module.compareDate || '昨天') : '日期对比') +
        (compareMode !== 'off'
          ? ' <span class="cmpChev" data-compare-expand="' + esc(module.id || '') + '">' + (state.compareEditor === module.id ? '▴' : '▾') + '</span>'
          : '') +
      '</button>' +
    '</div>' +
    (compareMode !== 'off' && state.compareEditor === module.id
      ? '<div class="cmpEditor" data-compare-editor="' + esc(module.id || '') + '">' +
          '<span class="muted">对比日期</span>' +
          '<input type="date" data-compare-date="' + esc(module.id || '') + '" value="' + esc(module.compareDate || '') + '">' +
          '<button class="act" data-compare-quick="yesterday" data-module-id="' + esc(module.id || '') + '">昨天</button>' +
          '<button class="act" data-compare-quick="2days" data-module-id="' + esc(module.id || '') + '">前天</button>' +
          '<button class="act" data-compare-quick="7days" data-module-id="' + esc(module.id || '') + '">7 天前</button>' +
        '</div>'
      : '') +
    errorLine + alertsBanner(entry) + sampledHint +
    chartBlock +
    '<div class="blive">' + liveLine(entry) + '</div>' +
    '<div class="brow">' +
      '<span class="bsig">备注</span>' +
      '<input class="bnote" data-module-note="' + esc(module.id || '') + '" placeholder="备注：这个对象在测什么 / 观察到什么" value="' + esc(module.note || '') + '">' +
    '</div>' +
    itemList +
  '</div>';
}

function alertsBanner(entry) {
  const alerts = entry.alerts || [];
  if (!alerts.length) return '';
  return '<div class="balerts">' + alerts.map((alert) =>
    '<div class="a ' + esc(alert.level || 'warning') + '">⚠ ' + esc(alert.message) + '</div>').join('') + '</div>';
}

function liveLine(entry) {
  const live = entry.live || {};
  if (!live || live.deltaCost === null || live.deltaCost === undefined) {
    return '<span class="muted">较上次 —</span>';
  }
  const parts = [];
  parts.push('较上次 ' + (live.deltaCost >= 0 ? '+' : '') + money(live.deltaCost) + (live.deltaOrders ? ' / ' + (live.deltaOrders > 0 ? '+' : '') + live.deltaOrders + ' 单' : ''));
  if (live.perHour !== null && live.perHour !== undefined && live.perHour > 0) parts.push('≈ ' + money(live.perHour) + '/小时');
  if (live.currentHourCost > 0) parts.push('本小时 ' + money(live.currentHourCost) + ' / ' + num(live.currentHourOrders) + ' 单');
  if (!live.currentHourCost && live.lastHour) parts.push('最近消耗在 ' + live.lastHour);
  return parts.join(' · ');
}

const METRIC_META = {
  cost: { label: '消耗', color: '#4f7cff', unit: 'money' },
  orders: { label: '订单', color: '#e7a33c', unit: 'count' },
  revenue: { label: 'GMV', color: '#2fbf87', unit: 'money' },
  roi: { label: 'ROI', color: '#a06bff', unit: 'ratio' },
  cpo: { label: '单均', color: '#38bdf8', unit: 'money' },
};

function kpiTile(module, metric, label, value) {
  const selected = (module.metrics || ['cost', 'orders']).includes(metric);
  return '<span data-kpi-metric="' + metric + '" class="' + (selected ? 'on' : '') + '"><i>' + label + '</i><b>' + value + '</b></span>';
}

/** 选中 1 个指标 → 单轴；2 个 → 双 Y 轴（各自按最大值对齐）。 */
function metricChart(points, module) {
  const metrics = (module.metrics && module.metrics.length ? module.metrics : ['cost', 'orders']).filter((metric) => METRIC_META[metric]);
  if (!metrics.length) metrics.push('cost');
  const width = 760, height = 240;
  const pad = { left: 56, right: metrics.length > 1 ? 56 : 20, top: 14, bottom: 26 };
  const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
  const valueOf = (point, metric) => Number(point[metric]) || 0;
  const axisOf = (metric) => {
    const values = points.map((point) => valueOf(point, metric));
    return { max: Math.max(1, ...values) * 1.12, unit: METRIC_META[metric].unit };
  };
  const leftMetric = metrics[0];
  const rightMetric = metrics[1] || null;
  const leftAxis = axisOf(leftMetric);
  const rightAxis = rightMetric ? axisOf(rightMetric) : null;
  const x = (index) => pad.left + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const yLeft = (value) => pad.top + innerH - (value / leftAxis.max) * innerH;
  const yRight = (value) => pad.top + innerH - (value / (rightAxis ? rightAxis.max : 1)) * innerH;
  const fmtAxis = (value, unit) => unit === 'money' ? '$' + Math.round(value) : unit === 'ratio' ? value.toFixed(1) : Math.round(value);
  const ticks = 4;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" data-w="' + width + '" data-pl="' + pad.left + '" data-pr="' + pad.right + '">';
  for (let i = 0; i <= ticks; i++) {
    const y = pad.top + (innerH / ticks) * i;
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + y + '" y2="' + y + '" stroke="#242a3a"/>';
    svg += '<text x="' + (pad.left - 10) + '" y="' + (y + 4) + '" fill="' + METRIC_META[leftMetric].color + '" font-size="10.5" text-anchor="end">' + fmtAxis(leftAxis.max * (1 - i / ticks), leftAxis.unit) + '</text>';
    if (rightAxis) {
      svg += '<text x="' + (width - pad.right + 10) + '" y="' + (y + 4) + '" fill="' + METRIC_META[rightMetric].color + '" font-size="10.5">' + fmtAxis(rightAxis.max * (1 - i / ticks), rightAxis.unit) + '</text>';
    }
  }
  const step = Math.max(1, Math.ceil(points.length / 9));
  points.forEach((point, index) => {
    if (index % step !== 0 && index !== points.length - 1) return;
    svg += '<text x="' + x(index) + '" y="' + (height - 8) + '" fill="#8f97a8" font-size="10.5" text-anchor="middle">' + esc(point.hour || point.date || '') + '</text>';
  });
  const drawSeries = (metric, yScale, dashed) => {
    const color = METRIC_META[metric].color;
    const path = points.map((point, index) => (index === 0 ? 'M' : 'L') + x(index).toFixed(1) + ' ' + yScale(valueOf(point, metric)).toFixed(1)).join(' ');
    let out = '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="2"' + (dashed ? ' stroke-dasharray="4 3"' : '') + '/>';
    points.forEach((point, index) => {
      const value = valueOf(point, metric);
      out += '<circle cx="' + x(index) + '" cy="' + yScale(value).toFixed(1) + '" r="2.6" fill="' + color + '"><title>' +
        esc(point.hour || point.date || '') + ' · ' + METRIC_META[metric].label + ' ' + (METRIC_META[metric].unit === 'money' ? money(value) : value) + '</title></circle>';
    });
    return out;
  };
  svg += drawSeries(leftMetric, yLeft, false);
  if (rightMetric) svg += drawSeries(rightMetric, yRight, true);
  svg += '</svg>';
  const legend = metrics.map((metric, index) =>
    '<span><i style="background:' + METRIC_META[metric].color + '"></i>' + METRIC_META[metric].label + '（' + (index === 0 ? '左轴' : '右轴') + '）</span>').join('');
  return svg + '<div class="legend">' + legend + '</div>';
}

/* ---------- 素材加热记录 / 视频进入链接 ---------- */
const pad2 = (value) => String(value).padStart(2, '0');
const todayStr = () => {
  const now = new Date();
  return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
};

function recordHours(record) {
  const hours = [];
  for (let hour = Number(record.startHour); hour < Number(record.endHour); hour += 1) {
    if (hour >= 0 && hour <= 23) hours.push(hour);
  }
  return hours;
}

/** 这张卡片的加热记录：今天的有哪些小时、「现在是否在加热中」 */
function pctText(before, after) {
  if (!before) return after > 0 ? '+100%' : '—';
  const delta = ((after - before) / before) * 100;
  const cls = delta >= 0 ? 'cmpUp' : 'cmpDown';
  return '<span class="' + cls + '">' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + '%</span>';
}

/** 卡片底部：加热记录（含前后对比）+ 新增表单 + 视频进入链接 */
function windowStatsClient(points, record) {
  const sum = (list) => list.reduce((acc, point) => ({
    cost: acc.cost + (Number(point.cost) || 0),
    orders: acc.orders + (Number(point.orders) || 0),
    revenue: acc.revenue + (Number(point.revenue) || 0),
  }), { cost: 0, orders: 0, revenue: 0 });
  const hourOf = (point) => Number(String(point.hour || '').slice(0, 2));
  const start = Number(record.startHour);
  const end = Number(record.endHour);
  const during = (points || []).filter((point) => { const hour = hourOf(point); return hour >= start && hour < end; });
  const length = Math.max(1, end - start);
  const before = (points || []).filter((point) => { const hour = hourOf(point); return hour >= Math.max(0, start - length) && hour < start; });
  const toStats = (value) => ({ ...value, roi: value.cost > 0 ? Number((value.revenue / value.cost).toFixed(2)) : 0 });
  return { during: toStats(sum(during)), before: toStats(sum(before)) };
}

/* ---------- 添加盯盘模块 dialog ---------- */
function openAddModule(prefill) {
  board.pick = { advertiserId: prefill?.advertiserId || '', campaignId: prefill?.campaignId || '', items: new Set(prefill?.itemId ? [prefill.itemId] : []), note: '', leftMetric: 'cost', campaignName: '', itemNames: {} };
  $('#dlg').setAttribute('open', 'true');
  $('#dlgAccount').innerHTML = state.accounts.map((account) =>
    '<option value="' + esc(account.advertiserId) + '">' + esc(account.storeName) + ' · ' + esc(account.advertiserName) + '</option>').join('');
  if (board.pick.advertiserId) $('#dlgAccount').value = board.pick.advertiserId;
  $('#dlgNote').value = '';
  $('#dlgSearch').value = '';
  $('#dlgResults').innerHTML = '';
  $('#dlgStatus').textContent = '';
  $('#dlgItems').innerHTML = '<div class="loading">先选账户 / 广告组</div>';
  loadDlgCampaigns();
}
async function loadDlgCampaigns() {
  const advertiserId = $('#dlgAccount').value;
  board.pick.advertiserId = advertiserId;
  const select = $('#dlgCampaign');
  select.innerHTML = '<option value="">（整个账户）</option>';
  try {
    const data = await api('/api/campaigns?days=7&accounts=' + encodeURIComponent(advertiserId));
    for (const row of data.rows) {
      select.innerHTML += '<option value="' + esc(row.campaignId) + '">' + esc(row.name) + '</option>';
    }
  } catch (error) { /* ignore */ }
  select.value = board.pick.campaignId || '';
  await loadDlgItems();
}
async function loadDlgItems() {
  const advertiserId = $('#dlgAccount').value;
  const campaignId = $('#dlgCampaign').value;
  board.pick.campaignId = campaignId;
  const box = $('#dlgItems');
  if (!campaignId) { box.innerHTML = '<div class="muted" style="font-size:12px">不选广告组 = 盯整个账户（无需勾素材）</div>'; return; }
  box.innerHTML = '<div class="loading">加载素材…</div>';
  try {
    const data = await api('/api/campaign-detail?days=1&light=1&advertiser=' + encodeURIComponent(advertiserId) + '&campaign=' + encodeURIComponent(campaignId));
    const items = data.creatives || [];
    box.innerHTML = items.length
      ? '<div class="muted" style="font-size:12px;margin-bottom:6px">可多选（最多 8 条）：已选 <b id="dlgCount">' + board.pick.items.size + '</b> 条</div>' +
        '<div class="itemlist">' + items.map((item) =>
          '<label class="itemrow" title="作品ID：' + esc(item.itemId) + '">' +
          '<input type="checkbox" data-dlg-item="' + esc(item.itemId) + '"' + (board.pick.items.has(item.itemId) ? ' checked' : '') + '> ' +
          '<span class="itemid">' + esc(item.itemId) + '</span>' +
          '<span class="muted">' + money(item.cost) + ' / ' + num(item.orders) + ' 单 / ROI ' + item.roi + '</span></label>').join('') + '</div>'
      : '<div class="muted">该广告组今天没有素材消耗</div>';
    for (const checkbox of box.querySelectorAll('[data-dlg-item]')) {
      checkbox.addEventListener('change', () => {
        const id = checkbox.dataset.dlgItem;
        if (checkbox.checked) {
          if (board.pick.items.size >= 8) { checkbox.checked = false; return; }
          board.pick.items.add(id);
        } else board.pick.items.delete(id);
        const count = $('#dlgCount');
        if (count) count.textContent = board.pick.items.size;
      });
    }
  } catch (error) {
    box.innerHTML = '<div class="bad">素材加载失败：' + esc(error.message) + '</div>';
  }
}
async function runSearch(rebuild) {
  const query = $('#dlgSearch').value.trim();
  if (!query) return;
  const box = $('#dlgResults');
  box.innerHTML = '<span class="muted">搜索中…（首次会建索引，约 30~90 秒）</span>';
  try {
    const data = await api('/api/board/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, rebuild: Boolean(rebuild) }),
    });
    const matches = data.matches || [];
    if (!matches.length) {
      box.innerHTML = '<span class="bad">' + esc(data.note || '没有找到') + '</span>' +
        (data.missing && data.missing.length ? ' <span class="muted">未命中：' + data.missing.map((id) => esc(id)).join(', ') + '</span>' : '');
      return;
    }
    box.innerHTML = '<div style="margin-bottom:4px">找到 ' + matches.length + ' 个' +
      (data.missing && data.missing.length ? '（未命中 ' + data.missing.length + ' 个）' : '') + '：</div>' +
      matches.map((match, index) =>
        '<div class="srow">' +
          '<span class="badge kind-' + esc(match.kind) + '">' + (match.kind === 'campaign' ? '组' : '素材') + '</span>' +
          '<span class="stext">' + esc(match.storeName) + ' › ' + esc(match.campaignName) + (match.itemId ? ' › ' + esc(String(match.itemId)) : '') + '</span>' +
          '<span class="muted">' + money(match.cost) + ' / ' + num(match.orders) + ' 单</span>' +
          '<button class="act" data-use-match="' + index + '">选用</button>' +
        '</div>').join('');
    for (const button of box.querySelectorAll('[data-use-match]')) {
      button.addEventListener('click', () => applySearchMatch(matches[Number(button.dataset.useMatch)]));
    }
  } catch (error) {
    box.innerHTML = '<span class="bad">搜索失败：' + esc(error.message) + '</span>';
  }
}

async function applySearchMatch(match) {
  const accountSelect = $('#dlgAccount');
  accountSelect.value = match.advertiserId;
  board.pick.advertiserId = match.advertiserId;
  board.pick.items = new Set(match.kind === 'items' ? [match.itemId] : []);
  board.pick.campaignId = match.campaignId || '';
  await loadDlgCampaigns();
  $('#dlgCampaign').value = match.campaignId || '';
  board.pick.campaignId = match.campaignId || '';
  await loadDlgItems();
  $('#dlgNote').value = match.kind === 'items'
    ? '素材 ' + String(match.itemId).slice(-8) + '（' + match.campaignName + '）'
    : '广告组 ' + match.campaignName;
  $('#dlgStatus').textContent = match.kind === 'items'
    ? '已定位素材 ' + String(match.itemId).slice(-8) + '，点「添加到看板」即可'
    : '已定位广告组「' + match.campaignName + '」，点「添加到看板」即可';
}

async function submitAddModule() {
  const advertiserId = $('#dlgAccount').value;
  const campaignId = $('#dlgCampaign').value;
  const account = state.accounts.find((candidate) => candidate.advertiserId === advertiserId) || {};
  const campaignSelect = $('#dlgCampaign');
  const payload = {
    kind: campaignId ? (board.pick.items.size ? 'items' : 'campaign') : 'account',
    advertiserId,
    storeName: account.storeName || '',
    accountName: account.advertiserName || '',
    campaignId,
    campaignName: campaignId ? (campaignSelect.options[campaignSelect.selectedIndex]?.text || '').split(' · ')[0] : '',
    itemIds: board.pick.items.size ? Array.from(board.pick.items) : [],
    note: $('#dlgNote').value.trim(),
    leftMetric: $('#dlgLeft').value,
    width: 'full',
  };
  try {
    const created = await api('/api/board/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    $('#dlg').removeAttribute('open');
    // 立刻插入骨架卡，用户马上看到反馈
    board.data = [...board.data, {
      module: created,
      label: created.label,
      loading: true,
      series: [],
      totals: { cost: 0, orders: 0, revenue: 0, roi: 0, costPerOrder: 0 },
      live: { deltaCost: null, deltaOrders: null, perHour: null, currentHourCost: 0, currentHourOrders: 0 },
    }];
    board.modules = board.data.map((entry) => entry.module).filter(Boolean);
    renderBoardCards();
    refreshBoard({ silent: true });
  } catch (error) {
    $('#dlgStatus').textContent = '添加失败：' + error.message;
  }
}

function bindBoardControls() {
  $('#btnAddModule').addEventListener('click', () => openAddModule(null));
  $('#btnRefreshBoard').addEventListener('click', refreshBoard);
  $('#btnExportBoard').addEventListener('click', exportBoardCsv);
  for (const chip of document.querySelectorAll('#boardInterval .chip')) {
    chip.addEventListener('click', () => {
      const seconds = Number(chip.dataset.interval) || 60;
      localStorage.setItem('tiktok-ads-board-interval', String(seconds));
      for (const other of document.querySelectorAll('#boardInterval .chip')) other.setAttribute('aria-pressed', String(other === chip));
      restartBoardTimer();
      boardCountdown && clearInterval(boardCountdown);
      setIntervalBoardCountdown();
    });
  }
  $('#dlgAccount').addEventListener('change', loadDlgCampaigns);
  $('#dlgSearchGo').addEventListener('click', () => runSearch(false));
  $('#dlgSearchRebuild').addEventListener('click', () => runSearch(true));
  $('#dlgSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') runSearch(false); });
  $('#dlgCampaign').addEventListener('change', loadDlgItems);
  $('#dlgCancel').addEventListener('click', () => $('#dlg').removeAttribute('open'));
  $('#dlgAdd').addEventListener('click', submitAddModule);
  $('#dlg').addEventListener('click', (event) => { if (event.target === $('#dlg')) $('#dlg').removeAttribute('open'); });
}

/* ---------------- 广告组 ---------------- */
/* ---------------- SKU 销售（每个 SKU 的消耗 + 出单） ---------------- */
function skuSortHead(field, label, numeric) {
  const active = state.skuSalesSort.field === field;
  const arrow = active ? (state.skuSalesSort.dir === 'asc' ? ' ↑' : ' ↓') : '';
  return '<th class="' + (numeric === false ? '' : 'num ') + 'sortable" data-sku-sort="' + field + '" title="点击排序">' + label + arrow + '</th>';
}

async function renderSkuSales() {
  const container = $('#skuSalesTable');
  const meta = $('#skuSalesMeta');
  if (!container) return;
  if (meta) meta.textContent = '加载中…';
  container.innerHTML = spinnerHtml('正在汇总 SKU 销售…');
  try {
    const data = await api('/api/sku-sales?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
    state.skuSales = data;
    renderSkuSalesTable();
  } catch (error) {
    if (meta) meta.textContent = '';
    container.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

function renderSkuSalesTable() {
  const data = state.skuSales;
  const container = $('#skuSalesTable');
  const meta = $('#skuSalesMeta');
  if (!data || !container) return;
  const totals = data.totals || {};
  const range = data.range || {};
  if (meta) {
    meta.textContent = (range.start || '') + ' ~ ' + (range.end || '') + ' · ' +
      ((data.accounts || []).length) + ' 个账户' +
      (Array.isArray(data.errors) && data.errors.length ? ' · ' + data.errors.length + ' 个账户拉取失败' : '');
  }
  const kpis = $('#skuSalesKpis');
  if (kpis) {
    kpis.innerHTML = [
      ['总消耗', money(totals.cost)],
      ['总订单', num(totals.orders)],
      ['GMV', money(totals.revenue)],
      ['平均 ROI', '<b class="' + roiClass(totals.roi) + '">' + (totals.roi || 0) + '</b>'],
      ['单均', money(totals.cpo)],
      ['SKU 数', num(totals.skuCount) + (totals.unmappedCount ? ' <span class="muted">+未映射 ' + totals.unmappedCount + '</span>' : '')],
    ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join('');
  }

  const query = (state.skuSalesQuery || '').trim().toLowerCase();
  const rows = (data.rows || []).filter((row) =>
    !query ||
    String(row.sku || '').toLowerCase().includes(query) ||
    String(row.name || '').toLowerCase().includes(query) ||
    String(row.spu || '').toLowerCase().includes(query));
  const { field, dir } = state.skuSalesSort;
  const signed = dir === 'asc' ? 1 : -1;
  rows.sort((left, right) => (Number(left[field]) || 0) - (Number(right[field]) || 0) === 0
    ? 0
    : ((Number(left[field]) || 0) - (Number(right[field]) || 0)) * signed);

  if (!rows.length) {
    container.innerHTML = '<div class="empty">这个区间没有 SKU 消耗数据</div>';
    return;
  }

  const head = '<thead><tr>' +
    '<th>SKU</th><th>商品</th>' +
    skuSortHead('cost', '消耗') +
    skuSortHead('costShare', '消耗占比') +
    skuSortHead('orders', '订单') +
    skuSortHead('orderShare', '订单占比') +
    skuSortHead('revenue', 'GMV') +
    skuSortHead('roi', 'ROI') +
    skuSortHead('cpo', '单均') +
    '</tr></thead>';
  const body = rows.map((row) =>
    '<tr class="click" data-sku-row="' + esc(row.spu) + '" title="点击看该 SKU 的历史曲线">' +
      '<td>' + (row.mapped ? esc(row.sku) : '<span class="muted">未映射</span>') + '</td>' +
      '<td title="' + esc(row.name || '') + '">' + esc((row.name || '').slice(0, 42)) + '</td>' +
      '<td class="num">' + money(row.cost) + '</td>' +
      '<td class="num muted">' + (row.costShare || 0) + '%</td>' +
      '<td class="num">' + num(row.orders) + '</td>' +
      '<td class="num muted">' + (row.orderShare || 0) + '%</td>' +
      '<td class="num">' + money(row.revenue) + '</td>' +
      '<td class="num ' + roiClass(row.roi) + '">' + (row.roi || 0) + '</td>' +
      '<td class="num">' + money(row.cpo) + '</td>' +
    '</tr>').join('');
  container.innerHTML = '<table>' + head + '<tbody>' + body + '</tbody></table>';

  for (const th of container.querySelectorAll('[data-sku-sort]')) {
    th.addEventListener('click', () => {
      const next = th.dataset.skuSort;
      if (state.skuSalesSort.field === next) {
        state.skuSalesSort.dir = state.skuSalesSort.dir === 'desc' ? 'asc' : 'desc';
      } else {
        state.skuSalesSort = { field: next, dir: 'desc' };
      }
      renderSkuSalesTable();
    });
  }
  const firstAccount = (data.accounts && data.accounts[0]) || {};
  for (const tr of container.querySelectorAll('[data-sku-row]')) {
    tr.addEventListener('click', () => {
      const row = rows.find((item) => String(item.spu) === tr.dataset.skuRow);
      if (!row) return;
      openModal({
        kind: 'sku',
        advertiserId: firstAccount.advertiserId,
        spu: row.spu,
        name: ((row.sku || '') + ' ' + (row.name || '')).trim() || ('商品 ' + row.spu),
        days: state.days,
      });
    });
  }
}

/* ---------------- 订单展示 / 实时数据 ---------------- */
const CURRENCY_SYMBOL = { GBP: '£', USD: '$', EUR: '€', CNY: '¥' };
function curMoney(value, currency) {
  const symbol = CURRENCY_SYMBOL[currency] || '';
  return symbol + Number(value || 0).toFixed(2);
}
function orderTagBadge(tag) {
  const cls = tag === '取消' ? 'pill critical' : tag === '寄样' ? 'pill warning' : tag === '广告' ? 'pill' : tag === '达人' ? 'pill' : 'pill normal';
  return '<span class="' + cls + '">' + tag + '</span>';
}

async function renderOrders() {
  const listBox = $('#orderList');
  if (listBox) listBox.innerHTML = spinnerHtml('加载订单…');
  const params = new URLSearchParams({ granularity: state.orderGranularity, status: state.orderStatus });
  if (state.orderGranularity === 'custom' && state.orderCustom) {
    params.set('fromMs', state.orderCustom.fromMs);
    params.set('toMs', state.orderCustom.toMs);
  }
  try {
    const data = await api('/api/orders/overview?' + params.toString());
    state.orders = data;
    const demoBadge = data.demo ? '<span class="pill warning">演示数据（订单权限未开通）</span>' : '<span class="pill normal">实时</span>';
    if ($('#orderScopeBadge')) $('#orderScopeBadge').innerHTML = demoBadge + (data.synced ? '<span class="pill normal" style="margin-left:4px">本地全量</span>' : data.demo ? '' : '<span class="pill warning" style="margin-left:4px">未同步完整（点「同步订单」）</span>');
    if ($('#orderMeta')) $('#orderMeta').textContent = '粒度：' + state.orderGranularity;

    const s = data.summary || {};
    const byStatus = s.byStatus || {};
    $('#orderKpis').innerHTML = [
      ['订单数', s.count || 0],
      ['GMV', curMoney(s.amount, 'GBP')],
      ['客单价', curMoney(s.avg, 'GBP')],
      ['待发货', byStatus.awaiting_shipment || 0],
      ['已发货', byStatus.shipped || 0],
      ['已取消', byStatus.cancelled || 0],
    ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join('');

    // 趋势柱
    const buckets = data.buckets || [];
    const max = buckets.reduce((m, b) => Math.max(m, b.amount), 0) || 1;
    const trendBox = $('#orderTrend');
    if (trendBox) {
      trendBox.innerHTML = buckets.length
        ? buckets.map((b) => '<div class="bar" style="height:' + Math.max(4, Math.round(b.amount / max * 118)) + 'px" title="' + b.key + ' · ' + curMoney(b.amount, 'GBP') + '"><span>' + b.key.slice(5) + '</span></div>').join('')
        : '<div class="empty">没有数据</div>';
    }
    if ($('#orderTrendMeta')) $('#orderTrendMeta').textContent = buckets.length ? buckets.length + ' 个时间桶 · 峰值 ' + curMoney(max, 'GBP') : '';

    // 明细表
    const orders = data.orders || [];
    $('#orderListMeta').textContent = orders.length + ' 条（最多显示 60）';
    const head = '<table><thead><tr><th>订单号</th><th>商品</th><th>买家</th><th class="num">金额</th><th>状态</th><th>最迟发货</th><th>下单时间</th></tr></thead><tbody>';
    listBox.innerHTML = orders.length ? head + orders.map((order) => {
      const line = (order.order_line_list || [])[0] || {};
      const product = (line.product_name || order.product_name || '') + ' <span class="muted">' + (line.seller_sku || '') + '</span>';
      const time = (order.create_time || order.update_time) ? new Date(Number(order.create_time || order.update_time) * (Number(order.create_time || order.update_time) > 1e12 ? 1 : 1000)).toLocaleString('zh-CN') : '-';
      return '<tr><td class="mono">' + esc(order.order_id) + '</td><td>' + product + '</td><td class="mono">' + esc(order.buyer_uid || '-') + '</td><td class="num">' + curMoney(orderAmountPlain(order), orderCurrencyPlain(order)) + '</td><td>' + esc(orderStatusLabelPlain(order.order_status)) + '</td><td class="mono">' + (order.rts_sla_time ? esc(rtDeadlineText(order.rts_sla_time)) : '-') + '</td><td>' + time + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="empty">没有订单</div>';
  } catch (error) {
    if (listBox) listBox.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

function orderAmountPlain(order) { return Number(order.payment_info && order.payment_info.total_amount != null ? order.payment_info.total_amount : order.total_amount || 0); }
function orderCurrencyPlain(order) { return (order.payment_info && order.payment_info.currency) || order.currency || 'GBP'; }
function orderStatusLabelPlain(code) { return ({ 100: '未付款', 105: 'ON_HOLD', 111: '待发货', 112: '待揽收', 114: '部分发货', 121: '运输中', 122: '已送达', 130: '已完成', 140: '已取消' })[code] || ('状态' + code); }

/* ==================== 实时数据 ==================== */
let rtPollTimer = null;
let rtTickTimer = null;
let rtNextRefreshAt = 0;
const rtSeenIds = new Set();
let rtFirstLoad = true;

function stopRealtimePoll() {
  if (rtPollTimer) { clearInterval(rtPollTimer); rtPollTimer = null; }
  if (rtTickTimer) { clearInterval(rtTickTimer); rtTickTimer = null; }
}

function setLiveState(kind, text) {
  const pill = $('#rtLivePill');
  const label = $('#rtLiveText');
  if (!pill || !label) return;
  pill.classList.remove('syncing', 'stale');
  if (kind === 'syncing') pill.classList.add('syncing');
  if (kind === 'stale') pill.classList.add('stale');
  label.textContent = text;
}

function rtTick() {
  const clock = $('#rtClock');
  const bar = $('#rtProgressBar');
  const now = new Date();
  if (clock) clock.textContent = now.toLocaleTimeString('zh-CN', { hour12: false });
  const ms = Number(state.rtInterval || 0);
  if (!ms || !rtNextRefreshAt) {
    if (bar) bar.style.width = '0%';
    return;
  }
  const remain = Math.max(0, rtNextRefreshAt - Date.now());
  if (bar) bar.style.width = Math.round(((ms - remain) / ms) * 100) + '%';
  if (remain <= 0) {
    if (bar) bar.style.width = '0%';
  }
}

function startRealtimePoll() {
  stopRealtimePoll();
  rtTick();
  rtTickTimer = setInterval(rtTick, 1000);
  const ms = Number(state.rtInterval || 0);
  if (!ms) {
    setLiveState('stale', '自动刷新已关闭');
    return;
  }
  rtNextRefreshAt = Date.now() + ms;
  rtPollTimer = setInterval(() => {
    if (state.tab !== 'realtime') { stopRealtimePoll(); return; }
    rtNextRefreshAt = Date.now() + ms;
    void renderRealtime({ silent: true });
  }, ms);
}

/** 涨跌标记：↑12.3% 绿 / ↓2.1% 红 / — */
function rtDeltaHtml(pct, suffix) {
  if (pct === null || pct === undefined) return '<span class="rt-delta-flat">无昨日数据</span>';
  const cls = pct > 0 ? 'rt-delta-up' : pct < 0 ? 'rt-delta-down' : 'rt-delta-flat';
  const arrow = pct > 0 ? '▲' : pct < 0 ? '▼' : '—';
  const text = Math.abs(pct).toFixed(1) + '%' + (suffix || ' vs 昨日同时段');
  return '<span class="' + cls + '">' + arrow + ' ' + text + '</span>';
}

function rtSparkline(buckets, currentHour, metric) {
  const values = buckets.map((bucket) => Number(bucket[metric]) || 0);
  const max = Math.max.apply(null, values.concat([1]));
  return buckets.map((bucket, index) => {
    const value = Number(bucket[metric]) || 0;
    const height = Math.max(1, Math.round((value / max) * 24));
    const hot = index === currentHour ? ' hot' : '';
    return '<i class="' + (hot ? 'hot' : '') + '" style="height:' + height + 'px" title="' + index + '时 ' + value + '"></i>';
  }).join('');
}

/**
 * 今日出单走势：沿用「盯盘」同款折线图语言
 *   今日 = 实线（带点），对比日 = 同色虚线（淡）
 *   左侧 Y 轴金额刻度、X 轴每 3 小时、当前小时绿色竖线
 *   悬停显示十字准线 + 「今日 / 对比日」数值与差值
 */
/**
 * 实时走势：一张图，两个开关（指标 × 粒度），始终「今日 vs 对比日」。
 *  - metric: amount（GMV） / count（单量）
 *  - mode:   hour（每小时） / cum（累计）
 * 今日只画到当前小时；对比日画满 24 小时；脚注给同时段对比结论。
 */
function rtRenderTrend(options) {
  const { hourly, currentHour, currency, compareLabel } = options || {};
  const box = $('#rtTrendChart');
  if (!box) return;
  const metric = state.rtTrendMetric === 'count' ? 'count' : 'amount';
  const mode = state.rtTrendMode === 'cum' ? 'cum' : 'hour';
  const isMoney = metric === 'amount';
  const symbol = CURRENCY_SYMBOL[currency] || '';
  const pick = (bucket) => (!bucket ? 0 : (isMoney ? (Number(bucket.amount) || 0) : (Number(bucket.count) || 0)));
  const todayRaw = hourly.today || [];
  const compareRaw = hourly.compare || [];

  // 累计模式：逐小时累加
  const toSeries = (buckets) => {
    if (mode !== 'cum') return buckets.map(pick);
    let running = 0;
    return buckets.map((bucket) => { running += pick(bucket); return running; });
  };
  const todayValues = toSeries(todayRaw);
  const compareValues = toSeries(compareRaw);

  const fmtAxis = (value) => {
    if (!isMoney) return String(Math.round(value));
    return symbol + (value >= 1000 ? (Math.round(value / 100) / 10) + 'k' : Math.round(value));
  };
  const fmtValue = (value) => (isMoney ? curMoney(value, currency) : String(Math.round(value)) + ' 单');

  const width = 660, height = 232;
  const pad = { left: 58, right: 16, top: 16, bottom: 26 };
  const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
  const maxValue = Math.max.apply(null, todayValues.concat(compareValues).concat([0]));
  const maxV = (maxValue > 0 ? maxValue : 1) * 1.15;
  const x = (hour) => pad.left + (hour / 23) * innerW;
  const y = (value) => pad.top + innerH - (value / maxV) * innerH;
  const endHour = Math.max(0, Math.min(23, Number(currentHour) || 0));

  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" preserveAspectRatio="none">';
  for (let i = 0; i <= 4; i += 1) {
    const gy = pad.top + (innerH / 4) * i;
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + gy + '" y2="' + gy + '" stroke="#242a3a"/>';
    svg += '<text x="' + (pad.left - 9) + '" y="' + (gy + 4) + '" fill="#8f97a8" font-size="10.5" text-anchor="end">' + fmtAxis(maxV * (1 - i / 4)) + '</text>';
  }
  for (let hour = 0; hour < 24; hour += 3) {
    svg += '<text x="' + x(hour) + '" y="' + (height - 7) + '" fill="#8f97a8" font-size="10.5" text-anchor="middle">' + (String(hour).padStart(2, '0') + ':00') + '</text>';
  }
  // 现在时刻竖线
  svg += '<line x1="' + x(endHour) + '" x2="' + x(endHour) + '" y1="' + pad.top + '" y2="' + (pad.top + innerH) + '" stroke="#39c07a" stroke-width="1" stroke-dasharray="3 3" opacity="0.8"/>';

  const pathOf = (values, lastHour) => values
    .filter((_, hour) => hour <= lastHour)
    .map((value, hour) => (hour === 0 ? 'M' : ' L') + x(hour).toFixed(1) + ' ' + y(value).toFixed(1))
    .join(' ');

  // 对比日：琥珀虚线（满 24 小时）
  svg += '<path d="' + pathOf(compareValues, 23) + '" fill="none" stroke="#e7a33c" stroke-width="1.7" stroke-dasharray="5 4" opacity="0.92" stroke-linejoin="round"/>';
  // 今日：蓝色实线 + 渐变面积（只到当前小时）
  const todayPath = pathOf(todayValues, endHour);
  svg += '<defs><linearGradient id="rtTrendArea" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="#4f7cff" stop-opacity="0.30"/>' +
    '<stop offset="100%" stop-color="#4f7cff" stop-opacity="0.02"/></linearGradient></defs>';
  svg += '<path d="' + todayPath + ' L' + x(endHour).toFixed(1) + ' ' + (pad.top + innerH) + ' L' + x(0).toFixed(1) + ' ' + (pad.top + innerH) + ' Z" fill="url(#rtTrendArea)" stroke="none"/>';
  svg += '<path d="' + todayPath + '" fill="none" stroke="#4f7cff" stroke-width="2.3" stroke-linejoin="round"/>';
  for (let hour = 0; hour <= endHour; hour += 1) {
    svg += '<circle cx="' + x(hour).toFixed(1) + '" cy="' + y(todayValues[hour] || 0).toFixed(1) + '" r="2.4" fill="#4f7cff" stroke="#0b0d12" stroke-width="1"/>';
  }
  svg += '</svg>';
  box.innerHTML = svg;

  // 图例
  const legend = $('#rtTrendLegend');
  if (legend) {
    legend.innerHTML =
      '<span class="rt-legend-item"><i style="background:#4f7cff"></i>今日' + (mode === 'cum' ? '累计' : '') + '</span>' +
      '<span class="rt-legend-item"><i class="dash" style="border-color:#e7a33c"></i>' + esc(compareLabel) + (mode === 'cum' ? '累计' : '') + '</span>';
  }

  // 脚注：一句话给结论（今日 vs 对比日同时段）
  // 每小时模式要累加 0..当前小时；累计模式直接取该点
  const sumUpTo = (values) => values.slice(0, endHour + 1).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const todayNow = mode === 'cum' ? (todayValues[endHour] || 0) : sumUpTo(todayValues);
  const compareNow = mode === 'cum' ? (compareValues[endHour] || 0) : sumUpTo(compareValues);
  const pct = compareNow > 0 ? Number((((todayNow - compareNow) / compareNow) * 100).toFixed(1)) : null;
  const foot = $('#rtTrendFoot');
  if (foot) {
    const arrow = pct === null ? '' :
      '<span class="rt-foot-diff ' + (pct >= 0 ? 'rt-up' : 'rt-down') + '">' + (pct >= 0 ? '▲' : '▼') + Math.abs(pct) + '%</span>';
    foot.innerHTML =
      '<div class="rt-foot-cmp">' +
        '<div class="rt-foot-col today">' +
          '<span class="rt-foot-k">今日</span>' +
          '<span class="rt-foot-v">' + fmtValue(todayNow) + '</span>' +
          '<span class="rt-foot-c">积累</span>' +
        '</div>' +
        '<div class="rt-foot-mid">' + arrow +
          '<span class="rt-foot-now">' + String(endHour).padStart(2, '0') + ':00</span>' +
        '</div>' +
        '<div class="rt-foot-col compare">' +
          '<span class="rt-foot-k">' + esc(compareLabel) + '</span>' +
          '<span class="rt-foot-v">' + fmtValue(compareNow) + '</span>' +
          '<span class="rt-foot-c">积累</span>' +
        '</div>' +
      '</div>';
  }

  // 悬停：十字线 + 单点对比
  const tip = $('#rtTrendTip');
  const svgNode = box.querySelector('svg');
  if (!tip || !svgNode) return;
  const ns = 'http://www.w3.org/2000/svg';
  const crosshair = document.createElementNS(ns, 'line');
  crosshair.setAttribute('stroke', '#6b7488');
  crosshair.setAttribute('stroke-width', '1');
  crosshair.setAttribute('stroke-dasharray', '3 3');
  crosshair.setAttribute('y1', String(pad.top));
  crosshair.setAttribute('y2', String(pad.top + innerH));
  crosshair.style.display = 'none';
  svgNode.appendChild(crosshair);
  const hit = document.createElementNS(ns, 'rect');
  hit.setAttribute('x', String(pad.left));
  hit.setAttribute('y', String(pad.top));
  hit.setAttribute('width', String(innerW));
  hit.setAttribute('height', String(innerH));
  hit.setAttribute('fill', 'transparent');
  svgNode.appendChild(hit);
  hit.addEventListener('mousemove', (event) => {
    const rect = svgNode.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    let hour = Math.round((((ratio * width) - pad.left) / innerW) * 23);
    hour = Math.max(0, Math.min(23, hour));
    crosshair.setAttribute('x1', String(x(hour)));
    crosshair.setAttribute('x2', String(x(hour)));
    crosshair.style.display = '';
    const todayValue = todayValues[hour] || 0;
    const compareValue = compareValues[hour] || 0;
    const diff = todayValue - compareValue;
    const diffPct = compareValue > 0 ? Number(((diff / compareValue) * 100).toFixed(1)) : null;
    // 该小时为止的累计（每小时模式下把 0..hour 加总；累计模式直接取该点）
    const sumHour = (values) => values.slice(0, hour + 1).reduce((sum, value) => sum + (Number(value) || 0), 0);
    const todayCum = mode === 'cum' ? todayValue : sumHour(todayValues);
    const compareCum = mode === 'cum' ? compareValue : sumHour(compareValues);
    const diffCumPct = compareCum > 0 ? Number((((todayCum - compareCum) / compareCum) * 100).toFixed(1)) : null;
    tip.innerHTML =
      '<div class="rt-tip-h">' + String(hour).padStart(2, '0') + ':00' +
        (diffPct === null ? '' : ' <span class="' + (diffPct >= 0 ? 'rt-up' : 'rt-down') + '">' + (diffPct >= 0 ? '▲' : '▼') + Math.abs(diffPct) + '%</span>') +
      '</div>' +
      '<div class="rt-tip-grid">' +
        '<div class="rt-tip-col today">' +
          '<span class="rt-tip-k">今日</span>' +
          '<span class="rt-tip-num">' + fmtValue(todayValue) + '</span>' +
          '<span class="rt-tip-k">积累</span>' +
          '<span class="rt-tip-num cum">' + fmtValue(todayCum) + '</span>' +
        '</div>' +
        '<div class="rt-tip-col compare">' +
          '<span class="rt-tip-k">' + esc(compareLabel) + '</span>' +
          '<span class="rt-tip-num">' + fmtValue(compareValue) + '</span>' +
          '<span class="rt-tip-k">积累' +
            (diffCumPct === null ? '' : ' <span class="' + (diffCumPct >= 0 ? 'rt-up' : 'rt-down') + '">' + (diffCumPct >= 0 ? '▲' : '▼') + Math.abs(diffCumPct) + '%</span>') +
          '</span>' +
          '<span class="rt-tip-num cum">' + fmtValue(compareCum) + '</span>' +
        '</div>' +
      '</div>';
    tip.hidden = false;
    const wrap = box.parentElement.getBoundingClientRect();
    const left = Math.min(Math.max(rect.left - wrap.left + (x(hour) / width) * rect.width - 72, 4), Math.max(4, wrap.width - 152));
    tip.style.left = left + 'px';
    tip.style.top = '4px';
  });
  hit.addEventListener('mouseleave', () => {
    crosshair.style.display = 'none';
    tip.hidden = true;
  });
}

function rtRenderTypePills(typeCounts) {
  const box = $('#rtTypePills');
  if (!box) return;
  const defs = [
    ['normal', '普通订单', typeCounts.normal || 0, 'b-normal'],
    ['sample', '寄样订单', typeCounts.sample || 0, 'b-sample'],
    ['affiliate', '达人订单', typeCounts.affiliate || 0, 'b-affiliate'],
    ['ad', '广告订单', typeCounts.ad || 0, 'b-ad'],
    ['cancelled', '取消订单', typeCounts.cancelled || 0, 'b-cancelled'],
  ];
  box.innerHTML = defs.map(([key, label, count]) => {
    const on = state.rtFilters[key] !== false;
    return '<label class="rt-type-pill ' + (on ? 'on' : 'off') + '" data-type-pill="' + key + '">' +
      '<input type="checkbox" data-rt-filter="' + key + '"' + (on ? ' checked' : '') + '>' +
      '<span>' + label + '</span><span class="cnt">' + count + '</span></label>';
  }).join('');
  for (const pill of box.querySelectorAll('[data-type-pill]')) {
    pill.addEventListener('click', (event) => {
      event.preventDefault();
      const key = pill.dataset.typePill;
      state.rtFilters[key] = state.rtFilters[key] === false;
      void renderRealtime({ silent: true });
    });
  }
}

function rtRenderSkuSales(rows, currency) {
  const box = $('#rtSkuTable');
  if (!box) return;
  const list = rows || [];
  if ($('#rtSkuMeta')) {
    const totalQty = list.reduce((sum, row) => sum + (row.quantity || 0), 0);
    const totalGmv = list.reduce((sum, row) => sum + (row.gmv || 0), 0);
    $('#rtSkuMeta').textContent = list.length + ' 个 SKU · 共 ' + totalQty + ' 件 · ' + curMoney(totalGmv, currency);
  }
  if (!list.length) {
    box.innerHTML = '<div class="rt-empty">今日还没有可统计的 SKU 销售</div>';
    return;
  }
  const head = '<table class="rt-sku-table"><thead><tr><th>SKU</th><th>商品</th>' +
    '<th class="num">销量</th><th class="num">GMV</th><th class="num">均价</th>' +
    '<th class="num">最低价</th><th class="num">最高价</th></tr></thead><tbody>';
  box.innerHTML = head + list.map((row) => {
    return '<tr><td class="mono">' + esc(row.sku) + '</td>' +
      '<td title="' + esc(row.productName) + '">' + esc((row.productName || '').slice(0, 26)) + '</td>' +
      '<td class="num">' + (row.quantity || 0) + '</td>' +
      '<td class="num">' + curMoney(row.gmv, currency) + '</td>' +
      '<td class="num">' + curMoney(row.avgPrice, currency) + '</td>' +
      '<td class="num muted">' + curMoney(row.minPrice, currency) + '</td>' +
      '<td class="num">' + curMoney(row.maxPrice, currency) + '</td></tr>';
  }).join('') + '</tbody></table>';
}

/** 悬浮卡片：商品图 + 关键金额，鼠标离开即消失 */
let rtHoverTimer = null;
function rtEnsureHover() {
  let node = document.getElementById('rtHover');
  if (!node) {
    node = document.createElement('div');
    node.id = 'rtHover';
    node.className = 'rt-hover';
    node.hidden = true;
    document.body.appendChild(node);
  }
  return node;
}
function rtHideOrderHover() {
  if (rtHoverTimer) { clearTimeout(rtHoverTimer); rtHoverTimer = null; }
  const node = document.getElementById('rtHover');
  if (node) node.hidden = true;
}
function rtMoveOrderHover(event) {
  const node = document.getElementById('rtHover');
  if (!node || node.hidden) return;
  const pad = 16;
  const width = node.offsetWidth || 300;
  const height = node.offsetHeight || 200;
  let left = event.clientX + pad;
  let top = event.clientY + pad;
  if (left + width > window.innerWidth - 8) left = event.clientX - width - pad;
  if (top + height > window.innerHeight - 8) top = Math.max(8, event.clientY - height - pad);
  node.style.left = left + 'px';
  node.style.top = top + 'px';
}
function rtShowOrderHover(order, currency, event) {
  const node = rtEnsureHover();
  const pay = order._payment || {};
  const money = (value) => { const num = Number(value) || 0; const text = curMoney(Math.abs(num), pay.currency || currency); return num < 0 ? '−' + text : text; };
  const num = (key) => Number(pay[key]) || 0;
  const buyerPay = num('total_amount') || Number(order._amount) || 0;
  const platformDiscount = num('platform_discount') + num('shipping_fee_platform_discount');
  const merchantRevenue = buyerPay + platformDiscount;
  const line = (order.order_line_list || [])[0] || {};
  const name = line.product_name || order.product_name || '';
  const sku = line.seller_sku || order.seller_sku || '';
  const image = order._image || '';
  const timeText = Number(order.create_time || 0)
    ? new Date(Number(order.create_time) * 1000).toLocaleString('zh-CN', { hour12: false })
    : '-';

  node.innerHTML =
    '<div class="rt-hover-head">' +
      (image ? '<img class="rt-hover-img" src="' + esc(image) + '" alt="" loading="lazy">' : '<span class="rt-hover-img rt-thumb-ph">' + esc((name || '?').slice(0, 1)) + '</span>') +
      '<div class="rt-hover-title">' +
        '<div class="rt-hover-name">' + esc(name.slice(0, 60)) + '</div>' +
        '<div class="rt-hover-meta">' + (sku ? '<span class="rt-sku">' + esc(sku) + '</span> ' : '') +
          '<span class="rt-badge ' + rtBadgeClass(order._tag) + '">' + esc(order._tag) + '</span> ' +
          '<span>' + esc(order._statusLabel || '') + '</span></div>' +
        '<div class="rt-hover-meta muted">' + esc(timeText) + ' · 单号 ' + esc(String(order.order_id).slice(-10)) + '</div>' +
      '</div>' +
    '</div>' +
    (pay && pay.total_amount != null
      ? '<div class="rt-hover-money">' +
          '<div><span>商品原价</span><b>' + money(num('original_total_product_price')) + '</b></div>' +
          '<div><span>商家折扣</span><b class="neg">' + money(-num('seller_discount')) + '</b></div>' +
          '<div><span>平台折扣</span><b class="neg">' + money(-num('platform_discount')) + '</b></div>' +
          '<div class="sum"><span>买家实付</span><b>' + money(buyerPay) + '</b></div>' +
          '<div class="rev"><span>商家收入（含平台补贴）</span><b>' + money(merchantRevenue) + '</b></div>' +
        '</div>'
      : '<div class="rt-hover-money"><div class="sum"><span>订单金额</span><b>' + curMoney(buyerPay, currency) + '</b></div></div>') +
    '<div class="rt-hover-foot">点击查看完整金额拆分</div>';

  node.hidden = false;
  rtMoveOrderHover(event);
}

/**
 * 金额明细弹窗：还原卖家中心「客户支付的金额」
 *
 * ⚠️ 重要业务概念（已与店主确认）：
 *   商家实际收入 = 买家实付 + TikTok Shop 平台折扣
 *   平台折扣是平台补贴，属于商家收入，不是优惠从商家口袋里出。
 *   例：商品原价 69.90 - 商家折扣 47.00 - 平台折扣 4.99 = 买家实付 17.91
 *       商家收入 = 17.91 + 4.99 = 22.90
 */
function rtShowOrderDetail(order, currency) {
  const pay = order._payment || order.payment_info_raw || {};
  const money = (value) => { const num = Number(value) || 0; const text = curMoney(Math.abs(num), pay.currency || currency); return num < 0 ? '\u2212' + text : text; };
  const num = (key) => Number(pay[key]) || 0;
  const buyerPay = num('total_amount');
  const platformDiscount = num('platform_discount') + num('shipping_fee_platform_discount');
  const merchantRevenue = buyerPay + platformDiscount;
  const line = (order.order_line_list || [])[0] || {};

  const rows = [
    ['商品原价', num('original_total_product_price'), ''],
    ['商家出资的单品折扣', -num('seller_discount'), 'neg'],
    ['TikTok Shop 商品折扣', -num('platform_discount'), 'neg'],
    ['商品实付价', num('sub_total'), 'sub'],
    ['运费原价', num('original_shipping_fee'), ''],
    ['商家运费折扣', -num('shipping_fee_seller_discount'), 'neg'],
    ['TikTok Shop 运费折扣', -num('shipping_fee_platform_discount'), 'neg'],
    ['运费实付价', num('shipping_fee'), 'sub'],
    ['买家实付合计', buyerPay, 'total'],
  ];

  let modal = document.getElementById('rtOrderModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rtOrderModal';
    modal.className = 'rt-modal';
    document.body.appendChild(modal);
  }
  modal.innerHTML = '<div class="rt-modal-box">' +
    '<div class="rt-modal-head"><b>订单 ' + esc(order.order_id) + '</b><button class="rt-modal-x">×</button></div>' +
    '<div class="rt-modal-sku">' + (line.seller_sku ? '<span class="rt-sku">' + esc(line.seller_sku) + '</span> ' : '') +
      esc((line.product_name || '').slice(0, 60)) + '</div>' +
    '<table class="rt-money">' + rows.map(([label, value, cls]) =>
      '<tr class="' + (cls || '') + '"><td>' + label + '</td><td class="num">' + money(value) + '</td></tr>').join('') +
    '</table>' +
    '<div class="rt-revenue"><span>商家收入（买家实付 + 平台补贴）</span><b>' + money(merchantRevenue) + '</b></div>' +
    '<div class="rt-modal-note">平台折扣（TikTok Shop 补贴）计入商家收入，不是商家让利。</div>' +
    '<div class="rt-modal-foot">状态：' + esc(order._statusLabel || '') + ' · 类型 ' + esc(order._tag || '') + '</div>' +
    '</div>';
  modal.classList.add('on');
  const close = () => modal.classList.remove('on');
  modal.querySelector('.rt-modal-x').addEventListener('click', close);
  modal.addEventListener('click', (event) => { if (event.target === modal) close(); });
}

/* ==================== 客服消息 ==================== */
let csPollTimer = null;
let csTickTimer = null;
let csNextRefreshAt = 0;
let csActiveId = '';
let csFirstLoad = true;

function stopCsPoll() {
  if (csPollTimer) { clearInterval(csPollTimer); csPollTimer = null; }
  if (csTickTimer) { clearInterval(csTickTimer); csTickTimer = null; }
}

function csSetLive(kind, labelText) {
  const pill = $('#csLivePill');
  const label = $('#csLiveText');
  if (!pill || !label) return;
  pill.classList.remove('syncing', 'stale');
  if (kind === 'syncing') pill.classList.add('syncing');
  if (kind === 'stale') pill.classList.add('stale');
  label.textContent = labelText;
}

function csStartPoll() {
  stopCsPoll();
  const ms = Number(state.csInterval || 0);
  const clock = () => {
    const node = $('#csClock');
    if (node) node.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const bar = $('#csProgressBar');
    if (bar) {
      if (!ms || !csNextRefreshAt) bar.style.width = '0%';
      else {
        const remain = Math.max(0, csNextRefreshAt - Date.now());
        bar.style.width = Math.round(((ms - remain) / ms) * 100) + '%';
      }
    }
  };
  clock();
  csTickTimer = setInterval(clock, 1000);
  if (!ms) { csSetLive('stale', '自动刷新已关闭'); return; }
  csNextRefreshAt = Date.now() + ms;
  csPollTimer = setInterval(() => {
    if (state.tab !== 'cs') { stopCsPoll(); return; }
    csNextRefreshAt = Date.now() + ms;
    void renderCs({ silent: true });
  }, ms);
}

function csFmtTime(sec) {
  if (!sec) return '-';
  const date = new Date(sec * 1000);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
    : (date.getMonth() + 1) + '/' + date.getDate() + ' ' + date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
}

function csAvatar(buyer, size) {
  if (buyer && buyer.avatar) return '<img class="cs-avatar" src="' + esc(buyer.avatar) + '" alt="">';
  const initial = (buyer && buyer.nickname ? buyer.nickname[0] : '?').toUpperCase();
  return '<div class="cs-avatar-ph">' + esc(initial) + '</div>';
}

function csUpdateLoadMore() {
  const btn = $('#csLoadMore');
  if (!btn) return;
  const hasMore = Boolean(state.csConvToken);
  btn.disabled = !hasMore;
  btn.textContent = hasMore ? '加载更多会话' : '已加载全部';
  btn.style.opacity = hasMore ? '1' : '.5';
  btn.style.cursor = hasMore ? 'pointer' : 'default';
}

function csRenderList(conversations) {
  const box = $('#csConvList');
  if (!box) return;
  const onlyUnread = Boolean(($('#csOnlyUnread') || {}).checked);
  const list = onlyUnread ? conversations.filter((item) => item.unreadCount > 0) : conversations;
  if (!list.length) {
    box.innerHTML = '<div class="cs-empty">' + (onlyUnread ? '没有未读会话' : '暂无会话') + '</div>';
    return;
  }
  box.innerHTML = list.map((item) => {
    const buyer = item.buyer || {};
    const last = item.latestMessage ? item.latestMessage.text : '';
    const active = item.id === csActiveId ? ' active' : '';
    return '<div class="cs-conv' + active + '" data-conv-id="' + esc(item.id) + '">' +
      csAvatar(buyer, 36) +
      '<div class="cs-conv-mid">' +
        '<div class="cs-conv-name">' + esc(buyer.nickname || '买家') + '</div>' +
        '<div class="cs-conv-last">' + esc(last.slice(0, 42) || '（无消息）') + '</div>' +
      '</div>' +
      '<div class="cs-conv-right"><div class="cs-conv-time">' + csFmtTime(item.latestMessage ? item.latestMessage.createTime : item.createTime) + '</div>' +
        (item.unreadCount > 0 ? '<span class="cs-unread">' + item.unreadCount + '</span>' : '') +
      '</div></div>';
  }).join('');
  for (const node of box.querySelectorAll('[data-conv-id]')) {
    node.addEventListener('click', () => { csActiveId = node.dataset.convId; if (state.csConversationsSummary) csRenderList(state.csConversationsSummary); void loadCsConversation(csActiveId, { force: true }); });
  }
  csUpdateLoadMore();
}

function csRenderBuyer(conversation, buyerOrders) {
  const card = $('#csBuyerCard');
  const box = $('#csBuyer');
  if (!card || !box) return;
  if (!conversation) { card.hidden = true; return; }
  const buyer = conversation.buyer || {};
  const stats = buyerOrders || { count: 0, gmv: 0, orders: [] };
  card.hidden = false;
  const orderRows = (stats.orders || []).slice(0, 3).map((order) =>
    '<div class="cs-order-row">' +
      '<span class="mono">' + esc(String(order.orderId).slice(-8)) + '</span>' +
      '<span class="cs-order-prod" title="' + esc(order.productName) + '">' + esc((order.productName || '').slice(0, 22)) + '</span>' +
      '<span class="muted">' + esc(order.status || '') + '</span>' +
      '<b>' + curMoney(order.amount, order.currency || 'GBP') + '</b>' +
    '</div>').join('');
  box.innerHTML =
    '<div class="cs-buyer-head">' +
      (buyer.avatar ? '<img class="cs-buyer-avatar" src="' + esc(buyer.avatar) + '" alt="">' : '<div class="cs-buyer-avatar cs-avatar-ph">' + esc((buyer.nickname || '?')[0].toUpperCase()) + '</div>') +
      '<div><div class="cs-buyer-name">' + esc(buyer.nickname || '买家') + '</div>' +
      '<div class="cs-buyer-meta">user_id ' + esc(buyer.userId || '-') + '</div></div>' +
      '<div class="cs-buyer-facts">' +
        '<div><span class="muted">会话开始</span><b>' + csFmtTime(conversation.createTime) + '</b></div>' +
        '<div><span class="muted">未读</span><b>' + (conversation.unreadCount || 0) + '</b></div>' +
        '<div><span class="muted">回复</span><b>' + (conversation.canSendMessage ? '可回复' : '仅查看') + '</b></div>' +
        '<div><span class="muted">历史订单</span><b>' + (stats.count || 0) + ' 单</b></div>' +
        '<div><span class="muted">累计消费</span><b>' + curMoney(stats.gmv || 0, 'GBP') + '</b></div>' +
      '</div>' +
    '</div>' +
    (orderRows ? '<div class="cs-order-list"><div class="cs-order-title">最近订单</div>' + orderRows + '</div>' : '');
}

function csRenderThread(messages, conversation) {
  const box = $('#csThread');
  if (!box) return;
  if (!messages.length) {
    box.innerHTML = '<div class="cs-empty">还没有消息</div>';
    return;
  }
  const buyerName = (conversation && conversation.buyer && conversation.buyer.nickname) || '买家';
  box.innerHTML = messages.map((message) => {
    const timeText = new Date(message.createTime * 1000).toLocaleString('zh-CN', { hour12: false });
    if (message.system) {
      return '<div class="cs-msg-system">' + esc(message.text || '系统消息') + ' · ' + timeText + '</div>';
    }
    if (message.limited) {
      const ref = message.orderRef;
      const refText = ref
        ? '<span class="cs-limited-order">疑似订单卡片 · 单号 ' + esc(String(ref.orderId).slice(-10)) + ' · ' +
          curMoney(ref.amount, ref.currency || 'GBP') + ' · ' + esc((ref.productName || '').slice(0, 20)) + '</span>'
        : '';
      return '<div class="cs-msg-limited">' +
        '<span>此消息为卡片/富媒体类型，TikTok API 不返回内容</span>' +
        refText +
        '<span class="cs-limited-hint">需到商家中心查看 · ' + timeText + '</span></div>';
    }
    const mine = message.outgoing;
    let who = buyerName;
    if (mine) who = message.senderRole === 'ROBOT' ? '自动回复' : (message.senderRole === 'CUSTOMER_SERVICE' ? '客服' : (message.senderName || '我方'));
    return '<div class="cs-msg' + (mine ? ' out' : '') + '">' +
      '<div class="cs-bubble">' +
        '<div class="cs-msg-who">' + esc(who) + (mine ? '' : ' · 买家') + '</div>' +
        '<div>' + esc(message.text) + '</div>' +
        '<div class="cs-msg-time">' + timeText + '</div>' +
      '</div></div>';
  }).join('');
  box.scrollTop = box.scrollHeight;
}

async function loadCsConversation(conversationId, options = {}) {
  if (!conversationId) return;
  const box = $('#csThread');
  if (!options.silent && box) box.innerHTML = spinnerHtml('加载消息…');
  try {
    const conv = (state.csConversationsSummary || []).find((item) => item.id === conversationId) || null;
    const buyerId = conv && conv.buyer ? conv.buyer.userId : '';
    const data = await api('/api/cs/messages?conversationId=' + encodeURIComponent(conversationId) + (options.force ? '&force=1' : '') + (buyerId ? '&buyerUserId=' + encodeURIComponent(buyerId) : ''));
    state.csMessages = data.messages || [];
    const conversation = (state.csConversationsSummary || []).find((item) => item.id === conversationId) || null;
    state.csActive = conversation;
    csRenderThread(state.csMessages, conversation);
    csRenderBuyer(conversation, state.csBuyerOrders);
    if (conversation && conversation.buyer && conversation.buyer.userId) {
      try {
        const buyerData = await api('/api/cs/buyer?userId=' + encodeURIComponent(conversation.buyer.userId));
        state.csBuyerOrders = buyerData;
        csRenderBuyer(conversation, buyerData);
      } catch { /* 买家订单查不到不影响客服展示 */ }
    }
    const title = $('#csThreadTitle');
    if (title) {
      title.innerHTML = esc((conversation && conversation.buyer && conversation.buyer.nickname) || conversationId) +
        ' <span class="muted" style="font-size:11.5px">' + (state.csMessages.length + ' 条消息') + (data.pages ? ' · 载入 ' + data.pages + ' 页' : '') + '</span>';
    }
  } catch (error) {
    if (box) box.innerHTML = '<div class="cs-empty">加载失败：' + esc(error.message) + '</div>';
  }
}

async function renderCs(options = {}) {
  const silent = Boolean(options.silent);
  if (!silent) csSetLive('syncing', '同步中…');
  const listBox = $('#csConvList');
  if (!silent && listBox && !state.csConversationsSummary) listBox.innerHTML = spinnerHtml('加载会话…');
  try {
    const loadMore = Boolean(options.loadMore);
    const token = loadMore ? (state.csConvToken || '') : '';
    const data = await api('/api/cs/conversations?pageSize=20' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    const incoming = data.conversations || [];
    const conversations = loadMore ? (state.csConversationsSummary || []).concat(incoming) : incoming;
    state.csConversationsSummary = conversations;
    state.csConvToken = data.nextPageToken || '';
    const stats = data.stats || {};
    if ($('#csConvMeta')) $('#csConvMeta').textContent = '已加载 ' + conversations.length + ' 个 · 未读 ' + conversations.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
    if ($('#csPurpose')) $('#csPurpose').textContent = '买家会话 ' + (stats.total || 0) + ' · 待回复 ' + (stats.unreadConversations || 0) + ' · 未读消息 ' + (stats.unreadTotal || 0) + ' 条';
    csRenderList(conversations);

    // 默认打开第一个（或保持当前）
    const exists = conversations.some((item) => item.id === csActiveId);
    if (!exists) csActiveId = conversations[0] ? conversations[0].id : '';
    if (csActiveId) {
      const currentConv = conversations.find((item) => item.id === csActiveId) || null;
      state.csActive = currentConv;
      csRenderBuyer(currentConv, state.csBuyerOrders);
      if (!silent || !state.csMessages) {
        await loadCsConversation(csActiveId, { silent });
      } else if (!csFirstLoad) {
        await loadCsConversation(csActiveId, { silent: true });
      }
    } else {
      if ($('#csThread')) $('#csThread').innerHTML = '<div class="cs-empty">暂无会话</div>';
      csRenderBuyer(null);
    }
    csFirstLoad = false;
    csSetLive('ok', '已同步');
    csStartPoll();
  } catch (error) {
    csSetLive('stale', '同步失败');
    if (listBox) listBox.innerHTML = '<div class="cs-empty">加载失败：' + esc(error.message) + '</div>';
  }
}

/**
 * 累计曲线：把每小时的量累加成「截至该小时的累计」。
 * 今日只画到当前小时，对比日画完整 24 小时（与上方走势图一致的口径）。
 */
/** 精确数字：1,234,567（用户要求播放量不要缩写） */
function exactNum(value) {
  return (Number(value) || 0).toLocaleString('en-US');
}

function fmtNum(value) {
  const num = Number(value) || 0;
  if (num >= 100000000) return (num / 100000000).toFixed(2) + '亿';
  if (num >= 10000) return (num / 10000).toFixed(1) + '万';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
  return String(Math.round(num));
}

function videoKindLabel(kind) {
  if (kind === 'owned') return '自有素材';
  if (kind === 'creator') return '达人素材';
  return '未分类';
}

function videoSetLive(kind, text) {
  const pill = $('#videoLivePill');
  const label = $('#videoLiveText');
  if (!pill || !label) return;
  pill.classList.remove('syncing', 'stale');
  if (kind === 'syncing') pill.classList.add('syncing');
  if (kind === 'stale') pill.classList.add('stale');
  label.textContent = text;
}

/** 日期范围：今天 = 实时跟踪 */
function videoRangeWindow(range) {
  const now = Math.floor(Date.now() / 1000);
  const startOfDay = (ts) => {
    const date = new Date(ts * 1000);
    date.setHours(0, 0, 0, 0);
    return Math.floor(date.getTime() / 1000);
  };
  const todayStart = startOfDay(now);
  if (range === 'yesterday') return { from: todayStart - 86400, to: todayStart, live: false };
  if (range === '7d') return { from: todayStart - 6 * 86400, to: now, live: false };
  if (range === '30d') return { from: todayStart - 29 * 86400, to: now, live: false };
  return { from: todayStart, to: now, live: true };
}

function videoSparkline(series) {
  if (!series || series.length < 2) return '';
  const values = series.map((point) => Number(point.plays) || 0);
  const max = Math.max.apply(null, values);
  const min = Math.min.apply(null, values);
  const span = Math.max(1, max - min);
  const width = 96, height = 22;
  const path = values.map((value, index) => {
    const x = (index / Math.max(1, values.length - 1)) * width;
    const y = height - ((value - min) / span) * (height - 4) - 2;
    return (index === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '">' +
    '<path d="' + path + '" fill="none" stroke="#4f7cff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
}

/** 素材数据页的界面状态（排序 / 缓存 / 时间粒度 / 选中项 / 轮询） */
/* ==================== 利润看板 ==================== */
const profitState = { site: '', cache: null };

function pfSetLive(kind, labelText) {
  const pill = $('#pfLivePill');
  const label = $('#pfLiveText');
  if (!pill || !label) return;
  pill.classList.remove('syncing', 'stale');
  if (kind === 'syncing') pill.classList.add('syncing');
  if (kind === 'stale') pill.classList.add('stale');
  label.textContent = labelText;
}

function pfMoney(value) {
  const amount = Number(value) || 0;
  if (Math.abs(amount) >= 10000) return '$' + (amount / 10000).toFixed(2) + '万';
  return '$' + amount.toFixed(0);
}

function pfPct(value) {
  return (Number(value) * 100).toFixed(1) + '%';
}

function pfRenderKpis(data) {
  const box = $('#pfKpis');
  if (!box) return;
  const totals = data.totals || {};
  const margin = totals.revenueExTax > 0 ? (totals.grossProfit / totals.revenueExTax) : 0;
  const adRoi = totals.adSpend > 0 ? (totals.adGmv / totals.adSpend) : 0;
  const cards = [
    { label: '不含税 GMV', value: pfMoney(totals.revenueExTax), sub: (totals.qty || 0).toFixed(0) + ' 件' },
    { label: '毛利', value: pfMoney(totals.grossProfit), sub: '毛利率 ' + pfPct(margin) },
    { label: '广告花费', value: pfMoney(totals.adSpend), sub: 'ROI ' + adRoi.toFixed(2) },
    { label: '达人 GMV', value: pfMoney(totals.affiliateGmv), sub: '自然 ' + pfMoney(totals.organicGmv) },
  ];
  box.innerHTML = cards.map((card) =>
    '<div class="rt-hero-card"><div class="rt-hero-label">' + esc(card.label) + '</div>' +
    '<div class="rt-hero-value">' + esc(card.value) + '</div>' +
    '<div class="rt-hero-sub">' + esc(card.sub) + '</div></div>').join('');
}

function pfRenderChart(data) {
  const box = $('#pfChart');
  if (!box) return;
  const days = data.byDay || [];
  if (!days.length) { box.innerHTML = '<div class="cs-empty">还没有数据，先点「扫描日报并导入」。</div>'; return; }
  const width = 900;
  const height = 190;
  const padding = { left: 54, right: 16, top: 12, bottom: 24 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  const maxGmv = Math.max(...days.map((day) => day.revenueExTax), 1);
  const maxProfit = Math.max(...days.map((day) => Math.max(day.grossProfit, 0)), 1);
  const stepX = days.length > 1 ? innerW / (days.length - 1) : 0;
  const yGmv = (value) => padding.top + innerH - (value / maxGmv) * innerH;
  const yProfit = (value) => padding.top + innerH - (value / maxProfit) * innerH;
  const pathGmv = days.map((day, index) => (index ? 'L' : 'M') + (padding.left + index * stepX).toFixed(1) + ' ' + yGmv(day.revenueExTax).toFixed(1)).join(' ');
  const pathProfit = days.map((day, index) => (index ? 'L' : 'M') + (padding.left + index * stepX).toFixed(1) + ' ' + yProfit(day.grossProfit).toFixed(1)).join(' ');
  const areaGmv = pathGmv + ' L' + (padding.left + (days.length - 1) * stepX).toFixed(1) + ' ' + (padding.top + innerH) + ' L' + padding.left + ' ' + (padding.top + innerH) + ' Z';
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const y = padding.top + innerH * (1 - ratio);
    return '<line x1="' + padding.left + '" y1="' + y.toFixed(1) + '" x2="' + (width - padding.right) + '" y2="' + y.toFixed(1) + '" stroke="rgba(255,255,255,.06)"/>' +
      '<text x="' + (padding.left - 8) + '" y="' + (y + 3).toFixed(1) + '" fill="#7b869c" font-size="9.5" text-anchor="end">' + pfMoney(maxGmv * ratio) + '</text>';
  }).join('');
  const labels = days.map((day, index) => {
    if (days.length > 8 && index % 2 !== 0) return '';
    return '<text x="' + (padding.left + index * stepX).toFixed(1) + '" y="' + (height - 6) + '" fill="#7b869c" font-size="9.5" text-anchor="middle">' + esc(day.day.slice(5)) + '</text>';
  }).join('');
  const points = days.map((day, index) =>
    '<circle cx="' + (padding.left + index * stepX).toFixed(1) + '" cy="' + yProfit(day.grossProfit).toFixed(1) + '" r="2.6" fill="#5fe0a0">' +
    '<title>' + esc(day.day) + ' · GMV ' + pfMoney(day.revenueExTax) + ' · 毛利 ' + pfMoney(day.grossProfit) + ' · 广告 ' + pfMoney(day.adSpend) + '</title></circle>').join('');
  box.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" preserveAspectRatio="none">' +
    '<defs><linearGradient id="pfGmvFill" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="rgba(79,124,255,.35)"/><stop offset="100%" stop-color="rgba(79,124,255,0)"/></linearGradient></defs>' +
    gridLines +
    '<path d="' + areaGmv + '" fill="url(#pfGmvFill)"/>' +
    '<path d="' + pathGmv + '" fill="none" stroke="#4f7cff" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="' + pathProfit + '" fill="none" stroke="#5fe0a0" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>' +
    points + labels + '</svg>' +
    '<div class="pf-legend"><span><i style="background:#4f7cff"></i>GMV</span><span><i style="background:#5fe0a0"></i>毛利</span></div>';
  if ($('#pfChartMeta')) $('#pfChartMeta').textContent = days.length + ' 天';
}

function pfRenderCosts(data) {
  const box = $('#pfCosts');
  if (!box) return;
  const totals = data.totals || {};
  const base = totals.revenueExTax || 1;
  const items = [
    ['采购成本', totals.purchaseCost],
    ['CIF 运费', totals.cif],
    ['头程', totals.firstLegCost],
    ['尾程', totals.lastMile],
    ['仓储', totals.storage],
    ['平台佣金', totals.platformCommission],
    ['达人佣金', totals.affiliateCommission],
    ['机构佣金', totals.agencyCommission],
    ['广告花费', totals.adSpend],
    ['智能营销', totals.smartMarketing],
    ['预估退款', totals.refundEstimate],
    ['汇损', totals.fxLoss],
    ['杂费', totals.miscFee],
    ['送样费用', totals.sampleCost],
  ].filter(([, value]) => Number(value) > 0).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!items.length) { box.innerHTML = '<div class="cs-empty">没有费用数据</div>'; return; }
  const maxValue = Math.max(...items.map(([, value]) => Number(value)));
  box.innerHTML = items.map(([label, value]) => {
    const amount = Number(value) || 0;
    const share = amount / base;
    return '<div class="pf-cost-row">' +
      '<span class="pf-cost-label">' + esc(label) + '</span>' +
      '<span class="pf-cost-bar"><i style="width:' + Math.max(2, (amount / maxValue) * 100).toFixed(1) + '%"></i></span>' +
      '<span class="pf-cost-value">' + pfMoney(amount) + '</span>' +
      '<span class="pf-cost-share">' + pfPct(share) + '</span></div>';
  }).join('');
}

function pfRenderRisks(data) {
  const box = $('#pfRisks');
  if (!box) return;
  const skus = data.bySku || [];
  const risky = skus.filter((sku) => (sku.revenueExTax > 0 && sku.grossMargin < 0.05) || (sku.adSpend > 0 && sku.adRoi < 1));
  if (!risky.length) { box.innerHTML = '<div class="cs-empty">没有低于阈值的 SKU</div>'; return; }
  box.innerHTML = risky.slice(0, 10).map((sku) =>
    '<div class="pf-risk-row">' +
    '<b>' + esc(sku.sku) + '</b>' +
    '<span>' + (sku.grossMargin * 100).toFixed(1) + '% 毛利</span>' +
    '<span class="' + (sku.grossProfit < 0 ? 'pf-bad' : '') + '">' + pfMoney(sku.grossProfit) + '</span>' +
    (sku.adSpend > 0 ? '<span class="' + (sku.adRoi < 1 ? 'pf-bad' : '') + '">ROI ' + sku.adRoi.toFixed(2) + '</span>' : '<span></span>') +
    '</div>').join('');
}

function pfRenderTable(data) {
  const box = $('#pfTable');
  if (!box) return;
  const skus = (data.bySku || []).slice(0, 60);
  if (!skus.length) { box.innerHTML = '<div class="cs-empty">没有数据</div>'; return; }
  if ($('#pfSkuMeta')) $('#pfSkuMeta').textContent = (data.bySku || []).length + ' 个 SKU';
  box.innerHTML = '<table class="rt-sku-table"><thead><tr>' +
    '<th>SKU</th><th>店铺</th><th class="num">销量</th><th class="num">不含税 GMV</th>' +
    '<th class="num">毛利</th><th class="num">毛利率</th><th class="num">广告花费</th><th class="num">广告 ROI</th>' +
    '<th class="num">达人 GMV</th><th class="num">自营 GMV</th></tr></thead><tbody>' +
    skus.map((sku) => '<tr>' +
      '<td class="mono">' + esc(sku.sku) + '</td>' +
      '<td>' + esc(sku.shop || '-') + '</td>' +
      '<td class="num">' + (sku.qty || 0).toFixed(0) + '</td>' +
      '<td class="num">' + pfMoney(sku.revenueExTax) + '</td>' +
      '<td class="num ' + (sku.grossProfit < 0 ? 'pf-bad' : 'pf-good') + '">' + pfMoney(sku.grossProfit) + '</td>' +
      '<td class="num">' + (sku.grossMargin * 100).toFixed(1) + '%</td>' +
      '<td class="num">' + pfMoney(sku.adSpend) + '</td>' +
      '<td class="num ' + (sku.adSpend > 0 && sku.adRoi < 1 ? 'pf-bad' : '') + '">' + (sku.adSpend > 0 ? sku.adRoi.toFixed(2) : '-') + '</td>' +
      '<td class="num">' + pfMoney(sku.affiliateGmv) + '</td>' +
      '<td class="num">' + pfMoney(sku.organicGmv) + '</td>' +
      '</tr>').join('') + '</tbody></table>';
}

function pfRenderSiteChips(data) {
  const box = $('#pfSiteChips');
  if (!box) return;
  const sites = ['', ...(data.sites || [])];
  box.innerHTML = sites.map((site) => {
    const active = String(profitState.site) === String(site) ? ' on' : '';
    return '<button class="rt-cmp-chip' + active + '" data-pf-site="' + esc(site) + '">' + esc(site || '全部') + '</button>';
  }).join('');
  for (const button of box.querySelectorAll('[data-pf-site]')) {
    button.addEventListener('click', () => {
      profitState.site = button.dataset.pfSite || '';
      void renderProfit({ silent: true });
    });
  }
}

async function renderProfit(options = {}) {
  if (!options.silent) pfSetLive('syncing', '加载中…');
  try {
    const data = await api('/api/profit?site=' + encodeURIComponent(profitState.site || ''));
    profitState.cache = data;
    pfRenderKpis(data);
    pfRenderChart(data);
    pfRenderCosts(data);
    pfRenderRisks(data);
    pfRenderTable(data);
    pfRenderSiteChips(data);
    const days = data.byDay || [];
    if ($('#pfRange')) {
      $('#pfRange').textContent = days.length ? (days[0].day + ' ~ ' + days[days.length - 1].day + ' · ' + days.length + ' 天') : '无数据';
    }
    const last = data.lastImport;
    pfSetLive('ok', last ? ('已导入 ' + new Date(last.importedAt).toLocaleString('zh-CN', { hour12: false })) : '未导入');
  } catch (error) {
    pfSetLive('stale', '加载失败');
    console.warn('[profit]', error);
  }
}

/* ==================== 售后管理 ==================== */
const returnsState = { status: '', search: '', cache: null };

function rtnSetLive(kind, labelText) {
  const pill = $('#rtnLivePill');
  const label = $('#rtnLiveText');
  if (!pill || !label) return;
  pill.classList.remove('syncing', 'stale');
  if (kind === 'syncing') pill.classList.add('syncing');
  if (kind === 'stale') pill.classList.add('stale');
  label.textContent = labelText;
}

const RETURN_STATUS_LABELS = {
  RETURN_OR_REFUND_REQUEST_PENDING: '待处理',
  RETURN_OR_REFUND_REQUEST_APPROVED: '已同意',
  RETURN_OR_REFUND_REQUEST_REJECTED: '已拒绝',
  BUYER_SHIPPED_ITEM: '买家已寄回',
  BUYER_SHIPPED_PACKAGE: '买家已寄回',
  SELLER_WAIT_RECEIVE_PACKAGE: '待收货',
  SELLER_RECEIVED_PACKAGE: '已收货',
  REFUND_SUCCESS: '退款完成',
  REFUND_PENDING: '退款中',
  REFUND_FAILED: '退款失败',
  CANCELLED: '已取消',
  CLOSED: '已关闭',
  RETURN_OR_REFUND_REQUEST: '售后申请',
};

function returnStatusLabel(status) {
  return RETURN_STATUS_LABELS[status] || status || '-';
}

function returnStatusClass(status) {
  const value = String(status || '');
  if (/REJECT|FAILED|CLOSED|CANCELLED/.test(value)) return 'rt-badge-bad';
  if (/PENDING|WAIT|REQUEST/.test(value)) return 'rt-badge-warn';
  if (/SUCCESS|APPROVED|RECEIVED|SHIPPED/.test(value)) return 'rt-badge-ok';
  return '';
}

function rtnRenderStatusChips(data) {
  const box = $('#rtnStatusChips');
  if (!box) return;
  const counts = (data && data.statusCounts) || {};
  const entries = [['', '全部']].concat(Object.keys(counts).map((key) => [key, returnStatusLabel(key)]));
  box.innerHTML = entries.map(([key, label]) => {
    const active = String(returnsState.status) === String(key) ? ' on' : '';
    const count = key ? (' ' + (counts[key] || 0)) : '';
    return '<button class="rt-cmp-chip' + active + '" data-rtn-status="' + esc(key) + '">' + esc(label + count) + '</button>';
  }).join('');
  for (const button of box.querySelectorAll('[data-rtn-status]')) {
    button.addEventListener('click', () => {
      returnsState.status = button.dataset.rtnStatus || '';
      void renderReturns({ silent: true });
    });
  }
}

function rtnRenderTable(data) {
  const box = $('#rtnTable');
  if (!box) return;
  const list = (data && data.returns) || [];
  if (!list.length) {
    box.innerHTML = '<div class="cs-empty">没有售后记录。点「同步售后数据」从 TikTok 拉取。</div>';
    return;
  }
  const head = '<table class="rt-sku-table"><thead><tr><th>申请时间</th><th>订单号</th><th>商品</th>' +
    '<th>状态</th><th>原因</th><th>留言 / 备注</th><th>凭证图</th><th class="num">退款</th><th>物流</th></tr></thead><tbody>';
  box.innerHTML = head + list.map((item) => {
    const time = item.createTime ? new Date(item.createTime * 1000).toLocaleString('zh-CN', { hour12: false }) : '-';
    const image = item.productImage
      ? '<img class="rtn-thumb" src="' + esc(item.productImage) + '" alt="" onerror="this.remove()">'
      : '';
    return '<tr>' +
      '<td class="mono">' + esc(time) + '</td>' +
      '<td class="mono">' + esc(item.orderId) + '</td>' +
      '<td>' + image + '<span title="' + esc(item.productName) + '">' + esc((item.productName || '').slice(0, 28)) + '</span></td>' +
      '<td><span class="rt-badge ' + returnStatusClass(item.status) + '">' + esc(returnStatusLabel(item.status)) + '</span></td>' +
      '<td>' + esc((item.reasonText || item.reason || '-').slice(0, 32)) + '</td>' +
      '<td class="rtn-note-cell">' +
        (item.customerNote
          ? '<span class="rtn-note" title="' + esc(item.customerNote) + '">' + esc(item.customerNote.slice(0, 60)) + '</span>' +
            '<button class="rtn-copy" data-copy-note="' + esc(item.returnId) + '" title="复制这条留言">复制</button>'
          : '') +
        '<button class="rtn-copy" data-copy-full="' + esc(item.returnId) + '" title="复制本单完整信息">整单</button>' +
      '</td>' +
      '<td>' + ((item.evidenceImages && item.evidenceImages.length)
        ? '<span class="rtn-imgcount">' + item.evidenceImages.length + ' 张</span>' + item.evidenceImages.slice(0, 3).map((url) =>
            '<img class="rtn-thumb" src="' + esc(url) + '" alt="" loading="lazy" onerror="this.remove()" data-evidence="' + esc(url) + '">').join('')
        : '') + '</td>' +
      '<td class="num">' + curMoney(item.refundTotal, item.currency || 'GBP') + '</td>' +
      '<td>' + esc(item.shippingProvider || '-') + (item.trackingNumber ? (' · ' + esc(item.trackingNumber)) : '') + '</td>' +
      '</tr>';
  }).join('') + '</tbody></table>';
}

async function renderReturns(options = {}) {
  const silent = Boolean(options.silent);
  if (!silent) rtnSetLive('syncing', '同步中…');
  try {
    const query = '/api/returns?status=' + encodeURIComponent(returnsState.status || '') +
      '&search=' + encodeURIComponent(returnsState.search || '');
    const data = await api(query);
    returnsState.cache = data;
    if ($('#rtnCount')) $('#rtnCount').textContent = String(data.total || 0);
    if ($('#rtnRefund')) $('#rtnRefund').textContent = curMoney(data.totalRefund || 0, 'GBP');
    if ($('#rtnLocal')) $('#rtnLocal').textContent = String(data.localCount || 0);
    if ($('#rtnPurpose')) $('#rtnPurpose').textContent = '退换货 / 仅退款 申请记录 · 本地共 ' + (data.localCount || 0) + ' 条';
    if ($('#rtnMeta')) $('#rtnMeta').textContent = '显示 ' + (data.total || 0) + ' 条';
    rtnRenderStatusChips(data);
    rtnRenderTable(data);
    rtnSetLive('ok', '已同步');
  } catch (error) {
    rtnSetLive('stale', '加载失败');
    console.warn('[returns]', error);
  }
}

const videoState = {
  sort: 'plays',
  cache: null,
  rangeCache: null,
  range: 'today',
  granularity: 'hour',
  modalRange: null,
  minuteHour: 0,
  groups: [],
  activeGroup: 'all',
  selectedId: '',
  timer: null,
};

function videoRenderKpis(cache) {
  const videos = (cache && cache.videos) || [];
  const totalPlays = videos.reduce((sum, video) => sum + ((video.latest && video.latest.plays) || 0), 0);
  const totalEngage = videos.reduce((sum, video) => sum + ((video.latest && (video.latest.likes + video.latest.comments + video.latest.shares)) || 0), 0);
  const delta24 = videos.reduce((sum, video) => sum + (Number(video.delta24h) || 0), 0);
  if ($('#videoCount')) $('#videoCount').textContent = String(videos.length);
  if ($('#videoTotalPlays')) $('#videoTotalPlays').textContent = fmtNum(totalPlays);
  if ($('#videoTotalPlaysSub')) $('#videoTotalPlaysSub').textContent = videos.length + ' 个素材合计';
  if ($('#videoDelta24')) $('#videoDelta24').textContent = (delta24 >= 0 ? '+' : '') + fmtNum(delta24);
  if ($('#videoTotalEngage')) $('#videoTotalEngage').textContent = fmtNum(totalEngage);
  if ($('#videoPurpose')) $('#videoPurpose').textContent = videos.length + ' 个素材在监控 · 点卡片看详情与播放曲线';
}

function videoSorted(cache) {
  const videos = ((cache && cache.videos) || []).slice();
  const sort = videoState.sort;
  videos.sort((left, right) => {
    if (sort === 'delta') return (Number(right.delta24h) || 0) - (Number(left.delta24h) || 0);
    if (sort === 'recent') return (Number(right.lastFetchAt) || 0) - (Number(left.lastFetchAt) || 0);
    return ((right.latest && right.latest.plays) || 0) - ((left.latest && left.latest.plays) || 0);
  });
  return videos;
}

function videoRenderGroupChips() {
  const box = $('#videoGroupChips');
  if (!box) return;
  const groups = videoState.groups || [];
  const videos = ((videoState.cache && videoState.cache.videos) || []);
  const ungrouped = videos.filter((video) => !Number(video.groupId)).length;
  const chips = [{ key: 'all', label: '全部 ' + videos.length }, { key: '0', label: '未分组 ' + ungrouped }]
    .concat(groups.map((group) => ({ key: String(group.id), label: group.name + ' ' + (group.count || 0) })));
  box.innerHTML = chips.map((chip) => {
    const active = String(videoState.activeGroup) === chip.key ? ' on' : '';
    return '<button class="rt-cmp-chip' + active + '" data-group-key="' + esc(chip.key) + '">' + esc(chip.label) + '</button>';
  }).join('');
  for (const button of box.querySelectorAll('[data-group-key]')) {
    button.addEventListener('click', () => {
      videoState.activeGroup = button.dataset.groupKey;
      videoRenderGroupChips();
      if (videoState.cache) videoRenderGrid(videoState.cache);
    });
  }
}

function videoRenderGrid(cache) {
  const box = $('#videoGrid');
  if (!box) return;
  const allVideos = videoSorted(cache);
  const activeGroup = String(videoState.activeGroup || 'all');
  const videos = activeGroup === 'all'
    ? allVideos
    : allVideos.filter((video) => {
      const groupId = Number(video.groupId) || 0;
      if (activeGroup === '0') return groupId === 0;
      return groupId === Number(activeGroup);
    });
  if ($('#videoListMeta')) $('#videoListMeta').textContent = videos.length ? ('共 ' + videos.length + ' 个') : '';
  if (!videos.length) {
    box.innerHTML = '<div class="cs-empty">还没有素材，把 TikTok 视频链接贴到上面输入框添加</div>';
    return;
  }
  box.innerHTML = videos.map((video) => {
    const latest = video.latest || {};
    const delta = Number(video.delta24h) || 0;
    const deltaText = video.delta24h === null || video.delta24h === undefined ? '—' : ((delta >= 0 ? '+' : '') + fmtNum(delta));
    const deltaClass = delta > 0 ? 'rt-delta-up' : (delta < 0 ? 'rt-delta-down' : 'muted');
    const thumb = video.thumbnail
      ? '<img class="vgrid-thumb" src="' + esc(video.thumbnail) + '" alt="" loading="lazy" onerror="this.remove()">'
      : '<div class="vgrid-thumb vgrid-thumb-ph">无封面</div>';
    return '<div class="vgrid-card" data-video-id="' + esc(video.videoId) + '">' +
      '<div class="vgrid-cover">' + thumb +
        '<span class="vgrid-play">▶</span>' +
        (video.local ? '<span class="vgrid-local">本地</span>' : '') +
      '</div>' +
      '<div class="vgrid-body">' +
        '<div class="vgrid-title" title="' + esc(video.title || '') + '">' + esc((video.title || '（无标题）').slice(0, 46)) + '</div>' +
        '<div class="vgrid-meta"><span class="rt-badge">' + esc(videoKindLabel(video.kind)) + '</span>' +
          '<span class="muted">@' + esc(video.author || '-') + '</span></div>' +
        '<div class="vgrid-stats">' +
          '<span><b>' + exactNum(latest.plays) + '</b>播放</span>' +
          '<span><b class="' + deltaClass + '">' + deltaText + '</b>24h</span>' +
          '<span><b>' + fmtNum(latest.likes) + '</b>赞</span>' +
        '</div>' +
        '<div class="vgrid-spark">' + videoSparkline(video.series) + '</div>' +
        (videoState.groups && videoState.groups.length
          ? '<select class="vgrid-group-select" data-group-video="' + esc(video.videoId) + '">' +
            '<option value="0"' + ((Number(video.groupId) || 0) === 0 ? ' selected' : '') + '>未分组</option>' +
            videoState.groups.map((group) => '<option value="' + group.id + '"' + (Number(video.groupId) === Number(group.id) ? ' selected' : '') + '>' + esc(group.name) + '</option>').join('') +
            '</select>'
          : '') +
        (video.lastError ? '<div class="vgrid-error" title="' + esc(video.lastError) + '">抓取失败</div>' : '') +
      '</div>' +
    '</div>';
  }).join('');
  for (const card of box.querySelectorAll('[data-video-id]')) {
    card.addEventListener('click', (event) => {
      // 点分组下拉不打开弹窗
      if (event.target && event.target.closest && event.target.closest('.vgrid-group-select')) return;
      openVideoModal(card.dataset.videoId);
    });
  }
  for (const select of box.querySelectorAll('[data-group-video]')) {
    select.addEventListener('click', (event) => event.stopPropagation());
    select.addEventListener('change', async () => {
      const videoId = select.dataset.groupVideo;
      const groupId = Number(select.value) || 0;
      try {
        await api('/api/videos/group-assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId, groupId }),
        });
        const video = ((videoState.cache && videoState.cache.videos) || []).find((item) => item.videoId === videoId);
        if (video) video.groupId = groupId;
        await renderVideos({ silent: true });
      } catch (error) {
        alert('分组失败：' + String(error.message || error));
      }
    });
  }
}

/** 各素材近 24 小时新增播放（横向条形对比，最直观） */
function videoRenderDeltaChart(cache) {
  const box = $('#videoChart24');
  if (!box) return;
  const videos = videoSorted(cache).filter((video) => Number(video.delta24h) > 0).slice(0, 10);
  const legend = $('#videoLegend');
  if (legend) legend.innerHTML = '<span class="rt-legend-item"><i style="background:#4f7cff"></i>24 小时新增播放</span>';
  if (!videos.length) {
    box.innerHTML = '<div class="cs-empty">需要至少两次抓取（间隔一段时间）才能算出 24 小时新增</div>';
    if ($('#videoChartFoot')) $('#videoChartFoot').textContent = '';
    return;
  }
  const maxDelta = Math.max.apply(null, videos.map((video) => Number(video.delta24h) || 0));
  box.innerHTML = '<div class="vdelta-list">' + videos.map((video) => {
    const delta = Number(video.delta24h) || 0;
    const width = Math.max(4, Math.round((delta / maxDelta) * 100));
    return '<div class="vdelta-row" data-video-id="' + esc(video.videoId) + '">' +
      '<span class="vdelta-name" title="' + esc(video.title || '') + '">' + esc((video.title || video.videoId).slice(0, 28)) + '</span>' +
      '<span class="vdelta-track"><i style="width:' + width + '%"></i></span>' +
      '<span class="vdelta-value">+' + fmtNum(delta) + '</span>' +
    '</div>';
  }).join('') + '</div>';
  for (const row of box.querySelectorAll('[data-video-id]')) {
    row.addEventListener('click', () => openVideoModal(row.dataset.videoId));
  }
  const total = videos.reduce((sum, video) => sum + (Number(video.delta24h) || 0), 0);
  if ($('#videoChartFoot')) $('#videoChartFoot').textContent = '合计 24 小时新增 ' + fmtNum(total) + ' 次播放';
}

async function renderVideos(options = {}) {
  const silent = Boolean(options.silent);
  if (!silent) videoSetLive('syncing', '同步中…');
  try {
    const cache = await api('/api/videos?hours=168');
    videoState.cache = cache;
    videoState.groups = cache.groups || [];
    videoRenderKpis(cache);
    videoRenderGroupChips();
    videoRenderGrid(cache);
    videoRenderDeltaChart(cache);
    videoSetLive('ok', '已同步');
    const clock = $('#videoClock');
    if (clock) clock.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } catch (error) {
    videoSetLive('stale', '同步失败');
    console.warn('[video] 加载失败', error);
  }
}

function videoModalPlayerHtml(video) {
  if (video.local) {
    return '<video class="vmodal-video" src="/api/videos/file?videoId=' + encodeURIComponent(video.videoId) + '" controls autoplay playsinline></video>';
  }
  return '<div class="vmodal-fallback">' +
    (video.thumbnail ? '<img src="' + esc(video.thumbnail) + '" alt="">' : '') +
    '<div class="vmodal-fallback-hint">本地没有下载，无法离线播放<br>' +
      '<button class="act" data-vmodal-download>下载到本地后可直接播放</button> ' +
      '<a class="act" href="' + esc(video.url) + '" target="_blank" rel="noopener">打开 TikTok</a></div>' +
  '</div>';
}

function videoRenderModalKpis(video, rangeData) {
  const box = $('#videoModalKpis');
  if (!box) return;
  const latest = video.latest || {};
  const series = (rangeData && rangeData.series) || video.series || [];
  let playsDelta = 0;
  let likesDelta = 0;
  if (series.length >= 2) {
    playsDelta = (Number(series[series.length - 1].plays) || 0) - (Number(series[0].plays) || 0);
    likesDelta = (Number(series[series.length - 1].likes) || 0) - (Number(series[0].likes) || 0);
  }
  const publishedAt = Number(video.publishedAt) || 0;
  const ageSec = publishedAt > 0 ? Math.max(0, Date.now() / 1000 - publishedAt) : 0;
  const ageDays = ageSec > 0 ? Math.max(1, ageSec / 86400) : 0;
  const ageText = !ageSec ? '—' : (ageSec < 86400 ? (Math.max(1, Math.round(ageSec / 3600)) + ' 小时') : (Math.round(ageSec / 86400) + ' 天'));
  const totalPlays = Number(video.totalPlays) || Number(latest.plays) || 0;
  const rangeDeltaValue = Number.isFinite(Number(video.rangeDelta)) ? Number(video.rangeDelta) : playsDelta;
  const avgPerDay = ageDays > 0 ? Math.round(totalPlays / ageDays) : 0;
  box.innerHTML =
    '<div class="vmodal-kpi"><span>发布至今总播放</span><b>' + exactNum(totalPlays) + '</b></div>' +
    '<div class="vmodal-kpi"><span>日均播放（估算）</span><b>' + exactNum(avgPerDay) + '</b></div>' +
    '<div class="vmodal-kpi"><span>发布至今</span><b>' + ageText + '</b></div>' +
    '<div class="vmodal-kpi"><span>区间新增播放</span><b class="' + (rangeDeltaValue >= 0 ? 'rt-delta-up' : 'rt-delta-down') + '">' + (rangeDeltaValue >= 0 ? '+' : '') + exactNum(rangeDeltaValue) + '</b></div>' +
    '<div class="vmodal-kpi"><span>点赞（区间新增）</span><b>' + fmtNum(latest.likes) + ' <i class="' + (likesDelta >= 0 ? 'rt-delta-up' : 'rt-delta-down') + '" style="font-style:normal;font-size:11px">' + (likesDelta >= 0 ? '+' : '') + fmtNum(likesDelta) + '</i></b></div>' +
    '<div class="vmodal-kpi rt-kpi-click" data-open-comments="1"><span>评论（点击查看）</span><b>' + exactNum(latest.comments) + '</b></div>' +
    '<div class="vmodal-kpi"><span>分享</span><b>' + fmtNum(latest.shares) + '</b></div>';
}

/**
 * 弹窗里的图表：按小时 / 按天展示「新增播放量」折线，悬浮显示具体数值。
 * 用户要求：不要只有两根柱子看不到细节，要曲线 + 悬浮数值。
 */
function videoRenderModalChart(rangeVideo) {
  const box = $('#videoModalChart');
  const tip = $('#videoModalTip');
  if (!box) return;
  const buckets = (rangeVideo && rangeVideo.buckets) || [];
  const grain = (rangeVideo && rangeVideo.granularity) || videoState.granularity;
  const unit = grain === 'day' ? '每天新增播放' : '每小时新增播放';
  if (!buckets.length) {
    box.innerHTML = '<div class="cs-empty">这段时间还没有抓取记录。选「今天（实时）」并保持页面开着，就会按小时累积。</div>';
    if ($('#videoModalFoot')) $('#videoModalFoot').textContent = '';
    return;
  }

  const monitored = buckets.filter((bucket) => bucket.monitored !== false);
  const maxDelta = Math.max.apply(null, monitored.map((bucket) => bucket.delta).concat([1]));
  const width = 620, height = 210;
  const pad = { left: 66, right: 18, top: 18, bottom: 30 };
  const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
  const slot = innerW / Math.max(1, buckets.length);
  const xAt = (index) => pad.left + slot * index + slot / 2;
  const yAt = (value) => pad.top + innerH - (value / maxDelta) * innerH;

  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" preserveAspectRatio="none">';
  // 未监控区段背景
  buckets.forEach((bucket, index) => {
    if (bucket.monitored === false) {
      svg += '<rect x="' + (pad.left + slot * index).toFixed(1) + '" y="' + pad.top + '" width="' + slot.toFixed(1) +
        '" height="' + innerH + '" fill="rgba(255,255,255,.035)"/>';
    }
  });
  // 网格 + Y 轴
  for (let i = 0; i <= 4; i += 1) {
    const gy = pad.top + (innerH / 4) * i;
    const label = maxDelta * (1 - i / 4);
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + gy + '" y2="' + gy + '" stroke="#242a3a"/>';
    svg += '<text x="' + (pad.left - 8) + '" y="' + (gy + 4) + '" fill="#8f97a8" font-size="10" text-anchor="end">' + exactNum(Math.round(label)) + '</text>';
  }
  // X 轴标签（抽稀）
  const every = buckets.length > 14 ? Math.ceil(buckets.length / 10) : 1;
  buckets.forEach((bucket, index) => {
    if (index % every !== 0) return;
    svg += '<text x="' + xAt(index).toFixed(1) + '" y="' + (height - 10) + '" fill="#8f97a8" font-size="9.5" text-anchor="middle">' + esc(bucket.label) + '</text>';
  });

  // 折线（只连已监控的点）
  let path = '';
  const points = [];
  buckets.forEach((bucket, index) => {
    if (bucket.monitored === false) return;
    const px = xAt(index), py = yAt(bucket.delta);
    path += (path ? ' L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
    points.push({ index, px, py, bucket });
  });
  if (path) {
    // 面积
    const firstX = points[0].px, lastX = points[points.length - 1].px;
    svg += '<defs><linearGradient id="videoModalArea" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#4f7cff" stop-opacity="0.26"/><stop offset="100%" stop-color="#4f7cff" stop-opacity="0.02"/></linearGradient></defs>';
    svg += '<path d="' + path + ' L' + lastX.toFixed(1) + ' ' + (pad.top + innerH) + ' L' + firstX.toFixed(1) + ' ' + (pad.top + innerH) +
      ' Z" fill="url(#videoModalArea)" stroke="none"/>';
    svg += '<path d="' + path + '" fill="none" stroke="#4f7cff" stroke-width="2.2" stroke-linejoin="round"/>';
    for (const point of points) {
      svg += '<circle cx="' + point.px.toFixed(1) + '" cy="' + point.py.toFixed(1) + '" r="3" fill="#4f7cff" stroke="#0b0d12" stroke-width="1"/>';
    }
  }
  svg += '</svg>';
  box.innerHTML = svg;

  // 悬停：十字线 + 数值气泡
  const svgNode = box.querySelector('svg');
  if (svgNode && tip) {
    const ns = 'http://www.w3.org/2000/svg';
    const crosshair = document.createElementNS(ns, 'line');
    crosshair.setAttribute('stroke', '#6b7488');
    crosshair.setAttribute('stroke-width', '1');
    crosshair.setAttribute('stroke-dasharray', '3 3');
    crosshair.setAttribute('y1', String(pad.top));
    crosshair.setAttribute('y2', String(height - pad.bottom));
    crosshair.style.display = 'none';
    svgNode.appendChild(crosshair);
    const hit = document.createElementNS(ns, 'rect');
    hit.setAttribute('x', String(pad.left));
    hit.setAttribute('y', String(pad.top));
    hit.setAttribute('width', String(innerW));
    hit.setAttribute('height', String(innerH));
    hit.setAttribute('fill', 'transparent');
    svgNode.appendChild(hit);
    hit.addEventListener('mousemove', (event) => {
      const rect = svgNode.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / rect.width;
      let index = Math.round((ratio * width - pad.left - slot / 2) / slot);
      index = Math.max(0, Math.min(buckets.length - 1, index));
      const bucket = buckets[index];
      videoState.lastHoverIndex = index;
      const px = xAt(index);
      crosshair.setAttribute('x1', String(px));
      crosshair.setAttribute('x2', String(px));
      crosshair.style.display = '';
      const monitorHint = bucket.monitored === false
        ? '<div class="rt-tip-note">该时段未监控（无历史数据）</div>'
        : '';
      tip.innerHTML = '<div class="rt-tip-h">' + esc(bucket.label) + '</div>' +
        (bucket.monitored === false ? monitorHint :
          '<div class="rt-tip-row"><i style="background:#4f7cff"></i>新增播放 <b>' + exactNum(bucket.delta) + '</b></div>' +
          '<div class="rt-tip-row"><i style="background:#5b6b8c"></i>累计播放 ' + exactNum(bucket.total) + '</div>');
      tip.hidden = false;
      const wrap = box.parentElement.getBoundingClientRect();
      const left = Math.min(Math.max(rect.left - wrap.left + (px / width) * rect.width - 76, 4), Math.max(4, wrap.width - 170));
      tip.style.left = left + 'px';
      tip.style.top = '4px';
    });
    hit.addEventListener('mouseleave', () => {
      crosshair.style.display = 'none';
      tip.hidden = true;
    });
    // 按小时视图时，点某根柱子/数据点 → 看这一小时里 60 分钟的变化
    hit.addEventListener('click', () => {
      if (grain !== 'hour') return;
      const lastIndex = (() => {
        const rect = svgNode.getBoundingClientRect();
        return buckets.length - 1;
      })();
      // 用最后一次悬停位置推算被点的桶
      const pick = videoState.lastHoverIndex;
      const bucket = (pick >= 0 && pick <= lastIndex) ? buckets[pick] : null;
      if (!bucket || bucket.monitored === false) return;
      void openMinuteView(bucket.start);
    });
  }

  const total = monitored.reduce((sum, bucket) => sum + bucket.delta, 0);
  const peak = monitored.length ? monitored.reduce((best, bucket) => (bucket.delta > best.delta ? bucket : best), monitored[0]) : null;
  const monitoredSince = Number(rangeVideo && rangeVideo.monitoredSince) || 0;
  const sinceText = monitoredSince
    ? new Date(monitoredSince * 1000).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
  const unmonitoredCount = buckets.length - monitored.length;
  if ($('#videoModalFoot')) {
    $('#videoModalFoot').innerHTML = unit + ' · 区间合计 +' + exactNum(total) +
      (peak ? ' · 峰值 ' + esc(peak.label) + '（+' + exactNum(peak.delta) + '）' : '') +
      (sinceText ? '<br><span class="muted">监控起点 ' + esc(sinceText) + '</span>' : '') +
      (unmonitoredCount > 0 ? '<span class="muted"> · 灰色区段「' + unmonitoredCount + ' 格」在监控开始之前，TikTok 不提供历史数据</span>' : '');
  }
}

/** 下钻进某一小时的分钟级数据 */
async function openMinuteView(hourStart) {
  const videoId = videoState.selectedId;
  if (!videoId) return;
  const from = Number(hourStart) || 0;
  if (!from) return;
  videoState.minuteHour = from;
  try {
    const data = await api('/api/videos?from=' + from + '&to=' + (from + 3600) + '&granularity=minute');
    const video = ((data.videos || []).find((item) => item.videoId === videoId)) || null;
    if (!video) return;
    videoRenderModalChart(video);
    const back = document.getElementById('videoBackToHour');
    if (back) back.hidden = false;
    const hourText = new Date(from * 1000).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    if ($('#videoModalFoot')) {
      $('#videoModalFoot').innerHTML = '分钟视图 · ' + esc(hourText) + ' 起 60 分钟 · 点「← 返回小时」回到小时视图';
    }
  } catch { /* 忽略 */ }
}

async function loadVideoRange(videoId, range) {
  const window = videoRangeWindow(range);
  try {
    const data = await api('/api/videos?from=' + window.from + '&to=' + window.to + '&granularity=' + videoState.granularity);
    const video = ((data.videos || []).find((item) => item.videoId === videoId)) || null;
    videoState.rangeCache = video;
    return video;
  } catch (error) {
    return null;
  }
}

async function openVideoModal(videoId) {
  const modal = $('#videoModal');
  if (!modal) return;
  videoState.selectedId = videoId;
  videoState.range = 'today';
  videoState.granularity = 'hour';
  for (const chip of modal.querySelectorAll('[data-video-range]')) {
    chip.classList.toggle('on', chip.dataset.videoRange === 'today');
  }
  for (const chip of modal.querySelectorAll('[data-video-grain]')) {
    chip.classList.toggle('on', chip.dataset.videoGrain === 'hour');
  }
  const video = ((videoState.cache && videoState.cache.videos) || []).find((item) => item.videoId === videoId);
  if (!video) return;
  modal.classList.add('on');
  if ($('#videoModalTitle')) $('#videoModalTitle').textContent = video.title || video.videoId;
  if ($('#videoModalMeta')) $('#videoModalMeta').textContent = '@' + (video.author || '-') + ' · ' + videoKindLabel(video.kind) + (video.local ? ' · 已下载' : '');
  // 弹窗里的分组选择
  const groupRow = $('#videoModalGroupRow');
  const groupSelect = $('#videoModalGroupSelect');
  if (groupRow && groupSelect) {
    const groups = videoState.groups || [];
    groupRow.hidden = groups.length === 0;
    groupSelect.innerHTML = '<option value="0">未分组</option>' +
      groups.map((group) => '<option value="' + group.id + '">' + esc(group.name) + '</option>').join('');
    groupSelect.value = String(Number(video.groupId) || 0);
  }
  if ($('#videoModalPlayer')) $('#videoModalPlayer').innerHTML = videoModalPlayerHtml(video);
  videoRenderModalKpis(video, null);
  videoRenderModalChart(video.series || []);
  const rangeVideo = await loadVideoRange(videoId, 'today');
  if (rangeVideo) {
    videoRenderModalKpis(rangeVideo, null);
    videoRenderModalChart(rangeVideo);
  }
}

/* ==================== 达人主页批量导入 ==================== */
const creatorState = { handle: '', items: [], selected: new Set() };

function closeCreatorModal() {
  const modal = $('#creatorModal');
  if (modal) modal.classList.remove('on');
}

function renderCreatorList() {
  const box = $('#creatorList');
  if (!box) return;
  if (!creatorState.items.length) {
    box.innerHTML = '<div class="cs-empty">没有抓到作品（可能代理没开或该达人主页需要登录）</div>';
    return;
  }
  box.innerHTML = creatorState.items.map((item, index) => {
    const checked = creatorState.selected.has(item.videoId) ? ' checked' : '';
    const cover = item.cover ? '<img class="c-cover" src="' + esc(item.cover) + '" alt="" onerror="this.remove()">' : '<span class="c-cover c-cover-ph"></span>';
    return '<label class="c-item c-item-select">' +
      '<input type="checkbox" data-creator-pick="' + esc(item.videoId) + '"' + checked + '>' +
      cover +
      '<div class="c-body">' +
        '<div class="c-text">' + esc((item.desc || '（无标题）').slice(0, 90)) + '</div>' +
        '<div class="c-meta">播放 ' + exactNum(item.plays) + ' · 赞 ' + exactNum(item.likes) + ' · 评论 ' + exactNum(item.comments) +
          (item.createTime ? ' · ' + new Date(item.createTime * 1000).toLocaleDateString('zh-CN') : '') + '</div>' +
      '</div></label>';
  }).join('');
  for (const input of box.querySelectorAll('[data-creator-pick]')) {
    input.addEventListener('change', () => {
      if (input.checked) creatorState.selected.add(input.dataset.creatorPick);
      else creatorState.selected.delete(input.dataset.creatorPick);
      if ($('#creatorHint')) $('#creatorHint').textContent = '已选 ' + creatorState.selected.size + ' / ' + creatorState.items.length;
    });
  }
  if ($('#creatorHint')) $('#creatorHint').textContent = '已选 ' + creatorState.selected.size + ' / ' + creatorState.items.length;
}

async function scrapeCreatorFromInput() {
  const input = $('#creatorHandleInput');
  const handle = String((input && input.value) || '').trim();
  if (!handle) { alert('先填达人账号，例如 @midlifemum_finds'); return; }
  const button = $('#creatorScrapeBtn');
  if (button) { button.disabled = true; button.textContent = '抓取中（约 20 秒）…'; }
  videoSetLive('syncing', '抓取达人作品中…');
  try {
    const data = await api('/api/videos/creator?handle=' + encodeURIComponent(handle));
    if (data.error) throw new Error(data.error);
    creatorState.handle = data.handle || handle.replace(/^@/, '');
    creatorState.items = data.items || [];
    creatorState.selected = new Set(creatorState.items.map((item) => item.videoId));
    const userInfo = data.userInfo || {};
    if ($('#creatorTitle')) $('#creatorTitle').textContent = '达人作品 · @' + creatorState.handle;
    if ($('#creatorMeta')) {
      $('#creatorMeta').textContent = (userInfo.followerCount ? '粉丝 ' + exactNum(userInfo.followerCount) + ' · ' : '') +
        (userInfo.videoCount ? '作品 ' + exactNum(userInfo.videoCount) + ' · ' : '') +
        '抓到 ' + creatorState.items.length + ' 条';
    }
    renderCreatorList();
    const modal = $('#creatorModal');
    if (modal) modal.classList.add('on');
    videoSetLive('ok', '已同步');
  } catch (error) {
    videoSetLive('stale', '抓取失败');
    alert('抓取失败：' + String(error.message || error) + '\n\n达人抓取需要开代理，并且要能装上 Chrome。');
  } finally {
    if (button) { button.disabled = false; button.textContent = '抓取达人作品'; }
  }
}

async function importCreatorItems(onlySelected) {
  const items = onlySelected
    ? creatorState.items.filter((item) => creatorState.selected.has(item.videoId))
    : creatorState.items;
  if (!items.length) { alert('没有选中任何作品'); return; }
  const button = onlySelected ? $('#creatorImportSelected') : $('#creatorImportAll');
  if (button) { button.disabled = true; button.textContent = '导入中…'; }
  try {
    const data = await api('/api/videos/creator-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: creatorState.handle, items }),
    });
    if (!data.ok) throw new Error(data.error || '导入失败');
    closeCreatorModal();
    await renderVideos({ silent: true });
    alert('已导入 ' + data.imported + ' 个作品到监控列表');
  } catch (error) {
    alert('导入失败：' + String(error.message || error));
  } finally {
    if (button) { button.disabled = false; button.textContent = onlySelected ? '导入选中' : '全部导入'; }
  }
}

/* ==================== 评论弹窗 ==================== */
const commentsState = { videoId: '', cursor: 0, total: 0, hasMore: false, list: [], loading: false };

function closeCommentsModal() {
  const modal = $('#commentsModal');
  if (modal) modal.classList.remove('on');
  commentsState.videoId = '';
  commentsState.list = [];
  commentsState.cursor = 0;
}

function renderComments() {
  const box = $('#commentsList');
  if (!box) return;
  if (!commentsState.list.length) {
    box.innerHTML = '<div class="cs-empty">' + (commentsState.loading ? '加载中…' : '还没有评论') + '</div>';
  } else {
    box.innerHTML = commentsState.list.map((comment) => {
      const avatar = comment.user && comment.user.avatar
        ? '<img class="c-avatar" src="' + esc(comment.user.avatar) + '" alt="" onerror="this.remove()">'
        : '<span class="c-avatar c-avatar-ph">' + esc(((comment.user && comment.user.nickname) || '?').slice(0, 1).toUpperCase()) + '</span>';
      const timeText = comment.createTime
        ? new Date(comment.createTime * 1000).toLocaleString('zh-CN', { hour12: false })
        : '';
      return '<div class="c-item">' + avatar +
        '<div class="c-body">' +
          '<div class="c-head"><b>@' + esc((comment.user && comment.user.uniqueId) || comment.user && comment.user.nickname || '用户') + '</b>' +
            '<span class="c-likes">♥ ' + exactNum(comment.likes) + '</span></div>' +
          '<div class="c-text">' + esc(comment.text) + '</div>' +
          '<div class="c-trans" id="cTrans-' + esc(comment.id) + '"></div>' +
          '<div class="c-meta">' + esc(timeText) + (comment.replies ? ' · ' + comment.replies + ' 条回复' : '') +
            ' · <button class="c-trans-btn" data-trans-id="' + esc(comment.id) + '">翻译中文</button></div>' +
        '</div></div>';
    }).join('');
  }
  if ($('#commentsMeta')) {
    $('#commentsMeta').textContent = '已加载 ' + commentsState.list.length + ' / 共 ' + exactNum(commentsState.total) + ' 条';
  }
  if ($('#commentsMore')) {
    $('#commentsMore').disabled = !commentsState.hasMore || commentsState.loading;
    $('#commentsMore').textContent = commentsState.loading ? '加载中…' : (commentsState.hasMore ? '加载更多评论' : '已加载全部');
    $('#commentsMore').style.opacity = commentsState.hasMore ? '1' : '.5';
  }
  if ($('#commentsHint')) {
    $('#commentsHint').textContent = commentsState.hasMore ? '' : '没有更多了';
  }
}

async function loadCommentsPage(reset) {
  if (commentsState.loading) return;
  if (reset) { commentsState.cursor = 0; commentsState.list = []; }
  if (!commentsState.videoId) return;
  commentsState.loading = true;
  renderComments();
  try {
    const data = await api('/api/videos/comments?videoId=' + encodeURIComponent(commentsState.videoId) +
      '&cursor=' + commentsState.cursor + '&count=20');
    if (data.error) throw new Error(data.error);
    const incoming = data.comments || [];
    const seen = new Set(commentsState.list.map((item) => item.id));
    for (const comment of incoming) {
      if (comment.id && seen.has(comment.id)) continue;
      commentsState.list.push(comment);
    }
    commentsState.total = Number(data.total) || commentsState.total;
    commentsState.hasMore = Boolean(data.hasMore);
    commentsState.cursor = Number(data.cursor) || commentsState.cursor;
  } catch (error) {
    const box = $('#commentsList');
    if (box) box.innerHTML = '<div class="cs-empty">加载评论失败：' + esc(String(error.message || error)) + '<br><span class="muted">评论抓取需要代理开启</span></div>';
  } finally {
    commentsState.loading = false;
    renderComments();
  }
}

const commentTranslations = new Map();

async function translateComment(commentId) {
  if (!commentId) return;
  const box = document.getElementById('cTrans-' + commentId);
  if (!box) return;
  if (commentTranslations.has(commentId)) {
    box.textContent = commentTranslations.get(commentId);
    box.classList.add('show');
    return;
  }
  const comment = commentsState.list.find((item) => item.id === commentId);
  if (!comment) return;
  box.textContent = '翻译中…';
  box.classList.add('show');
  try {
    const data = await api('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: comment.text }),
    });
    if (!data.ok) throw new Error(data.error || '翻译失败');
    commentTranslations.set(commentId, data.text);
    box.textContent = data.text;
  } catch (error) {
    box.textContent = '翻译失败：' + String(error.message || error) + '（需要代理）';
  }
}

/* ---------------- 售后留言一键复制 ---------------- */
function rtnCopyText(text) {
  const value = String(text || '');
  if (!value) return Promise.resolve(false);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(value).then(() => true).catch(() => rtnCopyFallback(value));
  }
  return Promise.resolve(rtnCopyFallback(value));
}

function rtnCopyFallback(value) {
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    if (ok) return true;
  } catch { /* 继续走兜底弹窗 */ }
  // 浏览器不允许自动复制时，弹一个可全选的框，用户按 Ctrl+C 即可
  let dialog = document.getElementById('rtnCopyDialog');
  if (!dialog) {
    dialog = document.createElement('div');
    dialog.id = 'rtnCopyDialog';
    dialog.className = 'vmodal';
    dialog.innerHTML = '<div class="vmodal-box" style="width:min(560px,92vw)">' +
      '<div class="vmodal-head"><b>手动复制</b><span class="muted" style="font-size:11px">按 Ctrl+C 复制，Esc 关闭</span>' +
      '<button class="rt-modal-x" data-close-copy>×</button></div>' +
      '<textarea id="rtnCopyArea" style="width:100%;height:260px;margin:10px 0;background:#0f131c;color:#dbe5ff;' +
      'border:1px solid var(--line);border-radius:8px;padding:10px;font:12px/1.6 ui-monospace,Consolas,monospace"></textarea></div>';
    document.body.appendChild(dialog);
    dialog.querySelector('[data-close-copy]').addEventListener('click', () => dialog.classList.remove('on'));
  }
  const area = document.getElementById('rtnCopyArea');
  if (area) {
    area.value = value;
    dialog.classList.add('on');
    setTimeout(() => { area.focus(); area.select(); }, 50);
  }
  return false;
}

function rtnBuildFullText(item) {
  const lines = [];
  lines.push('订单号：' + (item.orderId || '-'));
  lines.push('售后单号：' + (item.returnId || '-'));
  lines.push('状态：' + returnStatusLabel(item.status));
  lines.push('原因：' + (item.reasonText || item.reason || '-'));
  if (item.customerNote) lines.push('客户留言：' + item.customerNote);
  lines.push('退款：' + curMoney(item.refundTotal || 0, item.currency || 'GBP'));
  if (item.shippingProvider || item.trackingNumber) {
    lines.push('退货物流：' + [item.shippingProvider, item.trackingNumber].filter(Boolean).join(' · '));
  }
  lines.push('商品：' + (item.productName || '-'));
  if (item.evidenceImages && item.evidenceImages.length) {
    lines.push('凭证图片：' + item.evidenceImages.length + ' 张（' + item.evidenceImages[0] + '）');
  } else {
    lines.push('凭证图片：接口不提供，需到卖家中心「管理退货」查看');
  }
  return lines.join('\n');
}

function openCommentsModal(videoId) {
  const modal = $('#commentsModal');
  if (!modal) return;
  const video = ((videoState.cache && videoState.cache.videos) || []).find((item) => item.videoId === videoId);
  commentsState.videoId = videoId;
  if ($('#commentsTitle')) $('#commentsTitle').textContent = '评论 · ' + ((video && video.title) || videoId).slice(0, 40);
  modal.classList.add('on');
  void loadCommentsPage(true);
}

function closeVideoModal() {
  const modal = $('#videoModal');
  if (!modal) return;
  const player = $('#videoModalPlayer');
  if (player) player.innerHTML = '';
  modal.classList.remove('on');
  videoState.selectedId = '';
}

async function refreshVideoRangeInModal() {
  const videoId = videoState.selectedId;
  if (!videoId) return;
  const rangeVideo = await loadVideoRange(videoId, videoState.range);
  if (rangeVideo) {
    videoRenderModalKpis(rangeVideo, null);
    videoRenderModalChart(rangeVideo);
  }
}

async function addVideoFromInput() {
  const input = $('#videoUrlInput');
  const kindSelect = $('#videoKind');
  const downloadBox = $('#videoDownload');
  const raw = input ? input.value : '';
  const links = String(raw || '').split(/[\s,，;；]+/).map((item) => item.trim()).filter(Boolean);
  if (!links.length) return;
  const kind = kindSelect ? kindSelect.value : 'unknown';
  const download = Boolean(downloadBox && downloadBox.checked);
  videoSetLive('syncing', '添加中…');
  const results = [];
  for (const link of links) {
    try {
      const response = await api('/api/videos/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link, kind, download }),
      });
      results.push({ link, ok: Boolean(response.ok), error: response.error, download: response.download });
    } catch (error) {
      results.push({ link, ok: false, error: String(error.message || error) });
    }
  }
  if (input) input.value = '';
  const failed = results.filter((item) => !item.ok);
  if (failed.length) {
    alert('部分素材添加失败：\n' + failed.map((item) => item.link.slice(0, 60) + ' → ' + (item.error || '未知错误')).join('\n'));
  }
  await renderVideos({ silent: true });
  const firstOk = results.find((item) => item.ok);
  if (firstOk && results.length === 1) {
    const videos = (videoState.cache && videoState.cache.videos) || [];
    if (videos.length) openVideoModal(videos[0].videoId);
  }
}

async function downloadVideoAction(videoId) {
  if (!videoId) return;
  videoSetLive('syncing', '下载中…');
  try {
    const response = await api('/api/videos/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId }),
    });
    if (!response.ok) throw new Error(response.error || '下载失败');
    videoSetLive('ok', '已下载');
  } catch (error) {
    videoSetLive('stale', '下载失败');
    alert('下载失败：' + String(error.message || error));
  }
  await renderVideos({ silent: true });
  if (videoState.selectedId === videoId) {
    const video = ((videoState.cache && videoState.cache.videos) || []).find((item) => item.videoId === videoId);
    if (video && $('#videoModalPlayer')) $('#videoModalPlayer').innerHTML = videoModalPlayerHtml(video);
  }
}

async function removeVideoAction(videoId) {
  if (!videoId) return;
  if (!confirm('确定删除这个素材的监控和历史数据？')) return;
  try {
    await api('/api/videos/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId }),
    });
  } catch (error) { /* ignore */ }
  closeVideoModal();
  await renderVideos({ silent: true });
}

function stopVideoTimer() {
  if (videoState.timer) { clearInterval(videoState.timer); videoState.timer = null; }
}

function startVideoTimer() {
  stopVideoTimer();
  const auto = $('#videoAutoRefresh');
  if (auto && !auto.checked) { videoSetLive('stale', '实时刷新已关闭'); return; }
  videoState.timer = setInterval(() => {
    if (state.tab !== 'videos') { stopVideoTimer(); return; }
    void renderVideos({ silent: true });
    if (videoState.selectedId && videoState.range === 'today') void refreshVideoRangeInModal();
  }, 30000);
}

function rtBadgeClass(tag) {
  if (tag === '寄样') return 'b-sample';
  if (tag === '达人') return 'b-affiliate';
  if (tag === '广告') return 'b-ad';
  if (tag === '达人+广告') return 'b-both';
  if (tag === '取消') return 'b-cancelled';
  return 'b-normal';
}

function rtRenderFeed(allOrders, currency) {
  const box = $('#rtList');
  if (!box) return;
  const orders = allOrders.slice(0, 80);
  if (!orders.length) {
    box.innerHTML = '<div class="rt-empty">当前筛选下没有订单</div>';
    return;
  }
  box.innerHTML = orders.map((order) => {
    const line = (order.order_line_list || [])[0] || {};
    const sec = Number(order.create_time || 0);
    const time = sec ? new Date(sec * 1000).toLocaleTimeString('zh-CN', { hour12: false, timeZone: state.rtTz }) : '--:--:--';
    const isNew = !rtFirstLoad && !rtSeenIds.has(order.order_id);
    const name = (line.product_name || order.product_name || '（无商品名）');
    const sku = line.seller_sku || order.seller_sku || '';
    const image = order._image || '';
    const buyer = String(order.buyer_uid || '').trim();
    const thumb = image
      ? '<img class="rt-thumb" src="' + esc(image) + '" alt="" loading="lazy">'
      : '<span class="rt-thumb rt-thumb-ph">' + esc((name || '?').slice(0, 1)) + '</span>';
    return '<div class="rt-row' + (isNew ? ' is-new' : '') + '" data-order-id="' + esc(order.order_id) + '">' +
      '<div class="t">' + time + '</div>' +
      thumb +
      '<div class="mid">' +
        '<div class="name" title="' + esc(name) + '">' + (sku ? '<span class="rt-sku">' + esc(sku) + '</span> ' : '') + esc(name.slice(0, 26)) + '</div>' +
        '<div class="sub"><span class="rt-badge ' + rtBadgeClass(order._tag) + '">' + esc(order._tag) + '</span>' +
        (order._contentType
          ? '<span class="rt-src ' + esc(order._contentType) + '">' + (order._contentType === 'live' ? '直播' : '视频') + '</span>'
          : '') +
        (order._creator ? '<span class="rt-creator" title="达人：' + esc(order._creator) + '">@' + esc(String(order._creator).replace(/^@/, '')) + '</span>' : '') +
        '<span class="rt-status-txt">' + esc(order._statusLabel || '') + '</span>' +
        (Number(order.rts_sla_time) > 0 && [100, 105, 111, 112].includes(Number(order.order_status))
          ? '<span class="rt-deadline" title="最迟发货时间（Ready to Ship SLA）">最迟 ' + esc(rtDeadlineText(order.rts_sla_time)) + '</span>'
          : '') +
        (buyer ? '<span class="mono muted">' + esc(buyer.slice(-6)) + '</span>' : '') +
        '<span class="mono muted">' + esc(String(order.order_id).slice(-8)) + '</span></div>' +
      '</div>' +
      '<div class="amt">' + curMoney(order._amount, order._currency || currency) + '</div></div>';
  }).join('');

  // 点击行 → 金额明细弹窗；悬浮 → 商品图 + 金额卡片
  for (const row of box.querySelectorAll('[data-order-id]')) {
    const order = orders.find((item) => String(item.order_id) === row.dataset.orderId);
    row.addEventListener('click', () => { if (order) rtShowOrderDetail(order, currency); });
    if (!order) continue;
    row.addEventListener('mouseenter', (event) => rtShowOrderHover(order, currency, event));
    row.addEventListener('mousemove', (event) => rtMoveOrderHover(event));
    row.addEventListener('mouseleave', () => rtHideOrderHover());
  }
}

function rtDeadlineText(sec) {
  if (!sec) return '-';
  const d = new Date(Number(sec) * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: state.rtTz, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
    return get('month') + '-' + get('day') + ' ' + get('hour') + ':' + get('minute');
  } catch { return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
}

function rtLeftText(hours) {
  const h = Number(hours) || 0;
  if (h < 0) return '已超时 ' + Math.abs(Math.round(h)) + ' 小时';
  if (h < 1) return '剩 ' + Math.max(1, Math.round(h * 60)) + ' 分钟';
  if (h < 24) return '剩 ' + h.toFixed(1) + ' 小时';
  const days = Math.floor(h / 24);
  const rest = Math.round(h - days * 24);
  return '剩 ' + days + ' 天' + (rest ? (' ' + rest + ' 小时') : '');
}

function rtRenderDeadlines(data) {
  const box = $('#rtDeadlineBoard');
  if (!box) return;
  const items = (data && data.items) || [];
  if ($('#rtDeadlineMeta')) {
    $('#rtDeadlineMeta').textContent = items.length
      ? (data.total + ' 单待发货 · 其中预售 ' + data.presale + ' 单' + (data.overdue ? (' · 已超时 ' + data.overdue + ' 单') : ''))
      : '';
  }
  if (!items.length) {
    box.innerHTML = '<div class="rt-empty">还没有待发货的截止时间。先点「立即刷新」或同步订单（含 rts_sla_time）。</div>';
    return;
  }
  box.innerHTML = '<table class="rt-sku-table"><thead><tr>' +
    '<th>最迟发货</th><th>剩余</th><th>订单号</th><th>SKU</th><th>商品</th>' +
    '<th class="num">金额</th><th>状态</th><th>类型</th></tr></thead><tbody>' +
    items.map((item) => {
      const cls = item.overdue ? 'pf-bad' : (item.hoursLeft < 24 ? 'rt-deadline-warn' : '');
      const badge = item.isPresale ? '<span class="rt-src pre">预售</span>' : '<span class="rt-src video">普通</span>';
      return '<tr>' +
        '<td class="mono ' + cls + '">' + esc(rtDeadlineText(item.rtsSlaTime)) + '</td>' +
        '<td class="mono ' + cls + '">' + esc(rtLeftText(item.hoursLeft)) + '</td>' +
        '<td class="mono">' + esc(item.orderId) + '</td>' +
        '<td class="mono">' + esc(item.sellerSku || '-') + '</td>' +
        '<td title="' + esc(item.productName) + '">' + esc(String(item.productName || '').slice(0, 30)) + '</td>' +
        '<td class="num">' + curMoney(item.amount || 0, item.currency || 'GBP') + '</td>' +
        '<td>' + esc(orderStatusLabelPlain(item.statusCode)) + '</td>' +
        '<td>' + badge + '</td>' +
        '</tr>';
    }).join('') + '</tbody></table>';
}

async function renderDeadlines() {
  try {
    const data = await api('/api/orders/deadlines');
    rtRenderDeadlines(data);
  } catch (error) {
    console.warn('[deadlines]', error);
  }
}

function rtRenderCreators(creators, feedDate) {
  const box = $('#rtCreatorBoard');
  if (!box) return;
  const list = creators || [];
  if ($('#rtCreatorMeta')) {
    $('#rtCreatorMeta').textContent = list.length
      ? (list.length + ' 位达人' + (feedDate ? (' · ' + feedDate) : ' · 今天'))
      : '';
  }
  if (!list.length) {
    box.innerHTML = '<div class="rt-empty">还没有达人数据。点右上角「导入后台导出表」，选带「联盟达人 / 内容类型」列的订单导出表即可。</div>';
    return;
  }
  box.innerHTML = '<table class="rt-sku-table rt-creator-table"><thead><tr>' +
    '<th>#</th><th>达人</th><th class="num">带货订单</th><th class="num">GMV</th><th class="num">SKU 数</th>' +
    '<th class="num">视频 / 直播</th></tr></thead><tbody>' +
    list.map((item, index) => '<tr data-creator="' + esc(item.creator) + '" style="cursor:pointer">' +
      '<td class="mono">' + (index + 1) + '</td>' +
      '<td><b>@' + esc(String(item.creator).replace(/^@/, '')) + '</b></td>' +
      '<td class="num">' + (item.validOrders || item.orders || 0) + '</td>' +
      '<td class="num">' + curMoney(item.gmv || 0, 'GBP') + '</td>' +
      '<td class="num">' + (item.skus || 0) + '</td>' +
      '<td class="num"><span class="rt-src video">视频 ' + (item.videoOrders || 0) + '</span> <span class="rt-src live">直播 ' + (item.liveOrders || 0) + '</span></td>' +
      '</tr>').join('') + '</tbody></table>';
  for (const row of box.querySelectorAll('[data-creator]')) {
    row.addEventListener('click', () => { void rtOpenCreatorDetail(row.dataset.creator); });
  }
}

async function rtOpenCreatorDetail(creator) {
  const modal = document.getElementById('creatorDetailModal');
  if (!modal) return;
  const feedDate = document.getElementById('rtFeedDate') ? String(document.getElementById('rtFeedDate').value || '') : '';
  const date = feedDate || new Intl.DateTimeFormat('en-CA', { timeZone: state.rtTz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  modal.classList.add('on');
  if ($('#creatorDetailTitle')) $('#creatorDetailTitle').textContent = '@' + String(creator).replace(/^@/, '');
  if ($('#creatorDetailMeta')) $('#creatorDetailMeta').textContent = '加载中…';
  if ($('#creatorDetailSkus')) $('#creatorDetailSkus').innerHTML = '';
  if ($('#creatorDetailOrders')) $('#creatorDetailOrders').innerHTML = '';
  try {
    const data = await api('/api/orders/creator?creator=' + encodeURIComponent(creator) + '&date=' + encodeURIComponent(date) +
      '&tz=' + encodeURIComponent(state.rtTz) + '&currency=' + encodeURIComponent(state.rtCurrency));
    if ($('#creatorDetailMeta')) {
      $('#creatorDetailMeta').textContent = date + ' · ' + (data.total || 0) + ' 单 · GMV ' + curMoney(data.gmv || 0, data.currency || state.rtCurrency) +
        (data.videoOrders || data.liveOrders ? (' · 视频 ' + (data.videoOrders || 0) + ' / 直播 ' + (data.liveOrders || 0)) : '');
    }
    const skus = data.skus || [];
    if ($('#creatorDetailSkus')) {
      $('#creatorDetailSkus').innerHTML = skus.length
        ? '<table class="rt-sku-table"><thead><tr><th>SKU</th><th>商品</th><th class="num">订单</th><th class="num">GMV</th></tr></thead><tbody>' +
          skus.map((sku) => '<tr><td class="mono">' + esc(sku.sku) + '</td><td title="' + esc(sku.name) + '">' + esc(String(sku.name || '').slice(0, 34)) + '</td>' +
            '<td class="num">' + sku.orders + '</td><td class="num">' + curMoney(sku.gmv || 0, 'GBP') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="rt-empty">没有 SKU 数据</div>';
    }
    const orders = data.orders || [];
    if ($('#creatorDetailOrders')) {
      $('#creatorDetailOrders').innerHTML = orders.length
        ? '<table class="rt-sku-table"><thead><tr><th>时间</th><th>订单号</th><th>商品</th><th>来源</th><th>状态</th><th class="num">金额</th></tr></thead><tbody>' +
          orders.map((order) => {
            const time = order.create_time ? new Date(order.create_time * 1000).toLocaleString('zh-CN', { hour12: false, timeZone: state.rtTz }) : '-';
            return '<tr><td class="mono">' + esc(time) + '</td><td class="mono">' + esc(order.order_id) + '</td>' +
              '<td title="' + esc(order.product_name) + '">' + esc(String(order.product_name || '').slice(0, 26)) + '</td>' +
              '<td>' + (order.content_type === 'live' ? '<span class="rt-src live">直播</span>' : order.content_type === 'video' ? '<span class="rt-src video">视频</span>' : '<span class="muted">-</span>') + '</td>' +
              '<td>' + esc(order.statusLabel || '') + '</td><td class="num">' + curMoney(order.amount || 0, order.currency || 'GBP') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<div class="rt-empty">当天没有该达人的订单</div>';
    }
  } catch (error) {
    if ($('#creatorDetailMeta')) $('#creatorDetailMeta').textContent = '加载失败：' + String(error.message || error);
  }
}

async function renderRealtime(options = {}) {
  const silent = Boolean(options.silent);
  if (!silent) setLiveState('syncing', '同步中…');
  const filters = {
    normal: state.rtFilters.normal !== false,
    sample: state.rtFilters.sample !== false,
    cancelled: state.rtFilters.cancelled !== false,
    ad: state.rtFilters.ad !== false,
    affiliate: state.rtFilters.affiliate !== false,
    tz: state.rtTz,
  };
  const compareInput = document.getElementById('rtCompareDate');
  const compareDate = compareInput ? String(compareInput.value || '') : '';
  // 竞态防护：轮询与手动切日期可能并发，旧响应后到会覆盖新数据（图例日期与选择不一致）
  state.rtSeq = (state.rtSeq || 0) + 1;
  const seq = state.rtSeq;
  try {
    const feedDateInput = document.getElementById('rtFeedDate');
    const feedDate = feedDateInput ? String(feedDateInput.value || '') : '';
    const data = await api('/api/orders/realtime?currency=' + state.rtCurrency + '&compareDate=' + encodeURIComponent(compareDate) +
      '&feedDate=' + encodeURIComponent(feedDate) + '&filters=' + encodeURIComponent(JSON.stringify(filters)));
    if (seq !== state.rtSeq) return;
    state.realtime = data;

    // 四指标
    const summary = data.summary || {};
    const compare = data.compare || {};
    const compareLabel = data.compareDate || '对比日';
    if (compareInput && compareInput.value !== compareLabel) {
      // 以服务端实际使用的日期回写输入框，保证「显示的日期」永远等于「图上数据的日期」
      compareInput.value = compareLabel;
    }
    const displayCurrency = summary.currency || state.rtCurrency;
    if ($('#rtGmv')) $('#rtGmv').textContent = curMoney(summary.amount, displayCurrency);
    if ($('#rtOrders')) $('#rtOrders').textContent = String(summary.count || 0);
    if ($('#rtGmvDelta')) $('#rtGmvDelta').innerHTML = rtDeltaHtml(compare.amountPct, ' vs ' + compareLabel) + ' <span class="muted">' + curMoney(compare.yesterdayAmount || 0, displayCurrency) + '</span>';
    if ($('#rtOrdersDelta')) $('#rtOrdersDelta').innerHTML = rtDeltaHtml(compare.countPct, ' vs ' + compareLabel) + ' <span class="muted">' + (compare.yesterdayCount || 0) + ' 单</span>';

    // 广告消耗（USD 账户口径，跨 GMV Max 店铺汇总）
    const spend = data.adSpend || {};
    const spendCompare = data.adSpendCompare || {};
    if ($('#rtSpend')) {
      $('#rtSpend').textContent = spend.total != null ? ('US$' + Number(spend.total).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : '—';
    }
    if ($('#rtSpendDelta')) {
      const spendPct = (spend.total > 0 && spendCompare.total > 0) ? Number((((spend.total - spendCompare.total) / spendCompare.total) * 100).toFixed(1)) : null;
      $('#rtSpendDelta').innerHTML = rtDeltaHtml(spendPct, ' vs ' + compareLabel) + ' <span class="muted">' + (spendCompare.total != null ? ('US$' + Number(spendCompare.total).toFixed(2)) : '—') + '</span>';
    }

    // 实际出单（排除取消 + 寄样）
    const actualCount = data.actualCount != null ? data.actualCount : summary.count;
    const compareActual = (data.compare || {}).yesterdayActualCount;
    if ($('#rtActual')) $('#rtActual').textContent = String(actualCount || 0);
    if ($('#rtActualDelta')) {
      const actualPct = (compareActual > 0) ? Number((((actualCount - compareActual) / compareActual) * 100).toFixed(1)) : null;
      $('#rtActualDelta').innerHTML = rtDeltaHtml(actualPct, ' vs ' + compareLabel) + ' <span class="muted">' + (compareActual != null ? compareActual + ' 单' : '—') + '</span>';
    }

    // 迷你走势
    const hourly = data.hourly || { today: [], yesterday: [] };
    if ($('#rtSparkGmv')) $('#rtSparkGmv').innerHTML = rtSparkline(hourly.today || [], data.currentHour, 'amount');
    if ($('#rtSparkOrders')) $('#rtSparkOrders').innerHTML = rtSparkline(hourly.today || [], data.currentHour, 'count');
    if ($('#rtSparkSpend')) $('#rtSparkSpend').innerHTML = rtSparkline(hourly.today || [], data.currentHour, 'count');

    rtRenderTrend({ hourly, currentHour: data.currentHour, currency: displayCurrency, compareLabel });
    rtRenderTypePills(data.typeCounts || {});
    rtRenderSkuSales(data.skuSales || [], displayCurrency);
    rtSyncCompareChips();

    const orders = data.orders || [];
    const feedTotal = data.feedCount != null ? data.feedCount : orders.length;
    rtRenderFeed(orders, summary.currency || state.rtCurrency);
    rtRenderCreators(data.creators || [], data.feedDate || '');
    void renderDeadlines();
    for (const order of orders) rtSeenIds.add(order.order_id);
    rtFirstLoad = false;

    // 流水标题：日期 + 单数（选了历史日期时显示日期；显示条数少于总数时标注「显示最新 N」）
    if ($('#rtListMeta')) {
      const dateSuffix = data.feedDate ? (' · ' + data.feedDate) : '';
      const shown = orders.length < feedTotal ? ('共 ' + feedTotal + ' 单 · 显示最新 ' + orders.length) : (feedTotal + ' 单');
      $('#rtListMeta').textContent = shown + dateSuffix;
    }
    setLiveState('ok', '已同步');
    startRealtimePoll();
  } catch (error) {
    setLiveState('stale', '同步失败');
    const box = $('#rtList');
    if (box) box.innerHTML = '<div class="rt-empty">加载失败：' + esc(error.message) + '</div>';
  }
}


/* ---------------- 广告授权 ---------------- */
/* ---------------- 认证中心 ---------------- */
async function startAdsLogin() {
  try {
    const result = await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (result.url) window.open(result.url, '_blank', 'noopener');
    alert(result.url
      ? '已打开 TikTok 广告授权页，完成授权后回到面板点「刷新状态」。'
      : ('授权入口已准备：' + (result.message || result.error || '请按提示操作')));
    await renderAuthCenter();
  } catch (error) {
    alert('发起广告授权失败：' + String(error.message || error));
  }
}

async function renderAuthCenter(options = {}) {
  try {
    const data = await api('/api/auth/center');
    const ads = data.ads || {};
    const shop = data.shop || {};

    // 广告卡
    if ($('#authAdsPill')) {
      $('#authAdsPill').textContent = ads.authorized ? '已授权' : '未授权';
      $('#authAdsPill').className = 'auth-pill ' + (ads.authorized ? 'on' : 'off');
    }
    if ($('#authAdsBody')) {
      const rows = [
        ['状态', ads.authorized ? '已连接' : '未连接'],
        ['授权账户', ads.authorized ? (ads.accounts + ' 个') : '—'],
        ['模式', ads.mode || '—'],
      ];
      if (ads.error) rows.push(['提示', ads.error]);
      $('#authAdsBody').innerHTML = rows.map(([key, value]) =>
        '<div class="auth-row"><span>' + esc(key) + '</span><b>' + esc(String(value)) + '</b></div>').join('');
    }

    // 店铺卡
    const shops = shop.shops || [];
    if ($('#authShopPill')) {
      const state = shops.length ? '已授权 ' + shops.length : (shop.appConfigured ? '待授权' : '未配置');
      $('#authShopPill').textContent = state;
      $('#authShopPill').className = 'auth-pill ' + (shops.length ? 'on' : (shop.appConfigured ? 'warn' : 'off'));
    }
    if ($('#authShopBody')) {
      const rows = [
        ['应用配置', shop.appConfigured ? ('已保存（…' + esc(shop.appKeyTail) + '）') : '未配置'],
        ['回调地址', shop.redirectUri || '—'],
        ['授权店铺', shops.length ? (shops.length + ' 个') : '—'],
      ];
      let html = rows.map(([key, value]) =>
        '<div class="auth-row"><span>' + esc(key) + '</span><b>' + esc(String(value)) + '</b></div>').join('');
      if (shops.length) {
        html += '<div class="auth-shops">' + shops.map((item) =>
          '<div class="auth-shop"><b>' + esc(item.sellerName || item.shopId) + '</b>' +
          '<span class="muted">' + esc(item.shopId ? ('ID ' + item.shopId) : '') +
          (item.expired ? ' · <span class="pf-bad">令牌过期</span>' : '') + '</span></div>').join('') + '</div>';
      }
      if (shop.lastResult) {
        html += '<div class="auth-row" style="margin-top:6px"><span>最近回调</span><b class="' +
          (shop.lastResult.ok ? 'pf-good' : 'pf-bad') + '">' +
          esc(shop.lastResult.ok ? ('成功 · ' + (shop.lastResult.sellerName || '')) : ('失败 · ' + (shop.lastResult.error || ''))) + '</b></div>';
      }
      $('#authShopBody').innerHTML = html;
    }
    if ($('#authCenterMeta')) {
      $('#authCenterMeta').textContent = (ads.authorized ? '广告已连接' : '广告未连接') + ' · ' +
        (shops.length ? ('店铺 ' + shops.length + ' 个') : '店铺未授权');
    }
    if ($('#authCenterHint')) {
      $('#authCenterHint').textContent = '店铺授权需要在 TikTok Shop Partner Center 把回调地址登记为 ' +
        (shop.redirectUri || 'http://127.0.0.1:8787/callback') + '。';
    }
  } catch (error) {
    console.warn('[auth]', error);
  }
}

async function renderAdsAuth() {
  const listBox = $('#adsAdvertisers');
  const bcBox = $('#adsBcs');
  if (listBox) listBox.innerHTML = spinnerHtml('加载广告户…');
  if (bcBox) bcBox.innerHTML = spinnerHtml('加载商务中心…');
  try {
    const data = await api('/api/ads/auth');
    const status = data.status || {};
    const authorized = data.advertisers || [];
    const advertisers = data.allAdvertisers && data.allAdvertisers.length ? data.allAdvertisers : authorized;
    const bcs = data.bcs || [];
    state.adsAuth = data;

    $('#adsAuthMeta').textContent = status.authorized ? '已授权' : '未授权';
    $('#adsAuthKpis').innerHTML = [
      ['授权状态', status.authorized ? '已连接' : '未连接'],
      ['接入方式', status.mode || '-'],
      ['全部广告户', advertisers.length],
      ['已授权', authorized.length],
      ['商务中心', bcs.length],
    ].map(([key, value]) => '<div class="kpi"><div class="k">' + key + '</div><div class="v">' + value + '</div></div>').join('');
    const hintParts = [];
    if (status.proxy) hintParts.push('代理：' + status.proxy);
    if (status.proxyOk === false) hintParts.push('代理不可用：' + (status.proxyHint || ''));
    if (data.error) hintParts.push('错误：' + data.error);
    $('#adsAuthHint').innerHTML = hintParts.length ? esc(hintParts.join(' · ')) : '数据来自 TikTok Ads API（auth_advertiser_get / advertiser_info_get）';

    $('#adsAdvertiserMeta').textContent = advertisers.length + ' 个';
    const head = '<table><thead><tr><th>广告户名称</th><th>广告户 ID</th><th>授权</th><th>状态</th><th class="num">余额</th><th>币种</th><th>时区</th><th>商务中心</th><th>公司</th></tr></thead><tbody>';
    listBox.innerHTML = advertisers.length ? head + advertisers.map((item) => {
      const itemStatus = String(item.status || '');
      const enable = itemStatus === 'STATUS_ENABLE';
      const authPill = item.authorized
        ? '<span class="pill normal">已授权</span>'
        : '<span class="pill warning">未授权</span>';
      const statePill = !itemStatus
        ? '<span class="muted">-</span>'
        : enable ? '<span class="pill normal">启用</span>' : '<span class="pill critical">' + esc(itemStatus) + '</span>';
      const bcNames = (item.bcNames || []).join(', ');
      return '<tr><td>' + esc(item.advertiser_name || item.name || '-') + '</td>' +
        '<td class="mono">' + esc(item.advertiser_id) + '</td>' +
        '<td>' + authPill + '</td>' +
        '<td>' + statePill + '</td>' +
        '<td class="num">' + (item.balance == null ? '-' : money(Number(item.balance) || 0)) + '</td>' +
        '<td>' + esc(item.currency || '-') + '</td>' +
        '<td>' + esc(item.display_timezone || item.timezone || '-') + '</td>' +
        '<td class="mono">' + esc(bcNames.slice(0, 26) || '-') + '</td>' +
        '<td class="mono">' + esc(String(item.company || '').slice(0, 20)) + '</td></tr>';
    }).join('') + '</tbody></table>'
      : '<div class="empty">没有查到广告户。点右上角「重新授权」把账号接进来。</div>';

    $('#adsBcMeta').textContent = bcs.length + ' 个';
    bcBox.innerHTML = bcs.length ? '<table><thead><tr><th>商务中心名称</th><th>BC ID</th><th>我的角色</th><th>类型</th><th>状态</th><th>币种</th><th>地区</th></tr></thead><tbody>' +
      bcs.map((item) => '<tr><td>' + esc(item.name || '-') + '</td><td class="mono">' + esc(item.bc_id || '') + '</td><td>' + esc(item.userRole || '-') + (item.financeRole ? ' · 财务' + esc(item.financeRole) : '') + '</td><td>' + esc(item.organization_type || '-') + '</td><td>' + (item.status === 'ENABLE' ? '<span class="pill normal">正常</span>' : esc(item.status || '-')) + '</td><td>' + esc(item.currency || '-') + '</td><td>' + esc(item.registered_area || '-') + '</td></tr>').join('') + '</tbody></table>'
      : '<div class="empty">没有查到商务中心' + (data.bcError ? '：' + esc(data.bcError) : '') + '</div>';
  } catch (error) {
    if (listBox) listBox.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
    if (bcBox) bcBox.innerHTML = '';
  }
}

/* ---------------- 店铺数据（TikTok Shop Open API） ---------------- */
async function renderShopData() {
  const hint = $('#shopHint');
  const productsBox = $('#shopProducts');
  const statementsBox = $('#shopStatements');
  if (productsBox) productsBox.innerHTML = spinnerHtml('正在拉取商品…');
  if (statementsBox) statementsBox.innerHTML = spinnerHtml('正在拉取结算单…');
  if (hint) hint.textContent = '';
  try {
    const status = await api('/api/shop/status');
    try {
      const snapshot = await api('/api/shop/snapshot');
      const node = $('#shopSnapshot');
      if (node) node.textContent = snapshot.available
        ? '本地已存：商品 ' + snapshot.products + ' / 结算单 ' + snapshot.statements + '（点「同步到本地」更新）'
        : '';
    } catch { /* ignore */ }
    if (!status.configured) {
      if (productsBox) productsBox.innerHTML = '<div class="empty">' + esc(status.hint || '店铺模块未配置') + '</div>';
      if (statementsBox) statementsBox.innerHTML = '';
      $('#shopMeta').textContent = '';
      return;
    }
    if (!(status.shops || []).length) {
      if (productsBox) productsBox.innerHTML = '<div class="empty">还没有授权店铺：先运行 tools/shop-server.mjs 完成授权</div>';
      if (statementsBox) statementsBox.innerHTML = '';
      return;
    }
    const [productData, statementData] = await Promise.all([
      api('/api/shop/products?pageSize=100').catch((error) => ({ error: error.message, products: [] })),
      api('/api/shop/statements?pageSize=30').catch((error) => ({ error: error.message, statements: [] })),
    ]);
    state.shopData = { status, products: productData.products || [], statements: statementData.statements || [] };

    const shop = (status.shops || [])[0] || {};
    $('#shopMeta').textContent = (shop.sellerName || '') + ' · ' + (shop.shopId || '');
    const products = state.shopData.products;
    const active = products.filter((item) => String(item.status).toUpperCase() === 'ACTIVATE').length;
    const statements = state.shopData.statements;
    const totalSettlement = statements.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const avgDaily = statements.length ? totalSettlement / Math.max(1, new Set(statements.map((item) => (item.time ? new Date(item.time > 1e12 ? item.time : item.time * 1000).toDateString() : ''))).size) : 0;
    const activeRate = products.length ? Math.round((active / products.length) * 100) : 0;
    $('#shopKpis').innerHTML = [
      ['店铺', (status.shops || []).length],
      ['商品数', products.length],
      ['在售（占比）', active + ' · ' + activeRate + '%'],
      ['结算单', statements.length],
      ['结算总额', '$' + totalSettlement.toFixed(2)],
      ['日均结算', '$' + avgDaily.toFixed(2)],
    ].map(([key, value]) => '<div class="kpi"><div class="k">' + key + '</div><div class="v">' + value + '</div></div>').join('');

    // 近 30 天结算趋势（按日聚合，从新到旧取 30 条桩）
    const byDay = new Map();
    for (const item of statements) {
      if (!item.time) continue;
      const ms = item.time > 1e12 ? item.time : item.time * 1000;
      const key = new Date(ms).toISOString().slice(0, 10);
      byDay.set(key, (byDay.get(key) || 0) + (Number(item.amount) || 0));
    }
    const days = [...byDay.entries()].sort((left, right) => (left[0] < right[0] ? -1 : 1)).slice(-30);
    const maxDay = days.reduce((max, [, value]) => Math.max(max, value), 0) || 1;
    const trendBox = $('#shopTrend');
    if (trendBox) {
      trendBox.innerHTML = days.length
        ? days.map(([day, value]) => {
          const height = Math.max(4, Math.round((value / maxDay) * 118));
          return '<div class="bar" style="height:' + height + 'px" title="' + day + ' $' + value.toFixed(2) + '"><span>' + day.slice(5) + '</span></div>';
        }).join('')
        : '<div class="empty">没有结算数据</div>';
    }
    if ($('#shopTrendMeta')) {
      $('#shopTrendMeta').textContent = days.length
        ? '最高 $' + maxDay.toFixed(2) + ' / 最低 $' + Math.min(...days.map(([, value]) => value)).toFixed(2) + '（' + days.length + ' 天）'
        : '';
    }

    const errors = [productData.error, statementData.error].filter(Boolean);
    if (hint) hint.innerHTML = errors.length ? '<span class="bad">' + errors.map((item) => esc(String(item).slice(0, 120))).join(' · ') + '</span>' : '数据来自 TikTok Shop Open API（实时）';

    const sorted = sortShopProducts(products);
    $('#shopProductMeta').textContent = sorted.length + ' 个' + (state.shopQuery ? '（筛选：' + state.shopQuery + '）' : '');
    const head = '<table><thead><tr><th>商品</th><th>商品 ID</th><th>SKU</th>' +
      '<th class="num sortable" data-shop-sort="price">价格' + sortArrow('price') + '</th>' +
      '<th class="num sortable" data-shop-sort="stock">库存' + sortArrow('stock') + '</th>' +
      '<th>状态</th></tr></thead><tbody>';
    productsBox.innerHTML = sorted.length ? head + sorted.map((item) =>
      '<tr><td title="' + esc(item.title) + '">' + esc(item.title.slice(0, 46)) + '</td>' +
      '<td class="mono">' + esc(item.id) + '</td>' +
      '<td class="mono">' + esc(item.sku || '-') + '</td>' +
      '<td class="num">' + money(item.price) + '</td>' +
      '<td class="num">' + num(item.stock) + '</td>' +
      '<td>' + (String(item.status).toUpperCase() === 'ACTIVATE' ? '<span class="pill normal">在售</span>' : '<span class="muted">' + esc(item.status) + '</span>') + '</td></tr>').join('') + '</tbody></table>'
      : '<div class="empty">没有商品数据</div>';
    for (const th of productsBox.querySelectorAll('[data-shop-sort]')) {
      th.addEventListener('click', () => {
        const field = th.dataset.shopSort;
        state.shopSort = state.shopSort.field === field
          ? { field, dir: state.shopSort.dir === 'desc' ? 'asc' : 'desc' }
          : { field, dir: 'desc' };
        renderShopData();
      });
    }

    $('#shopStatementMeta').textContent = statements.length + ' 条';
    statementsBox.innerHTML = statements.length ? '<table><thead><tr><th>结算单 ID</th><th>时间</th><th>状态</th><th class="num">金额</th></tr></thead><tbody>' +
      statements.map((item) => '<tr><td class="mono">' + esc(item.id) + '</td><td>' + (item.time ? new Date(item.time > 1e12 ? item.time : item.time * 1000).toLocaleString('zh-CN') : '-') + '</td><td>' + esc(item.status) + '</td><td class="num">' + money(item.amount) + '</td></tr>').join('') + '</tbody></table>'
      : '<div class="empty">没有结算单</div>';
  } catch (error) {
    if (productsBox) productsBox.innerHTML = '<div class="empty">拉取失败：' + esc(error.message) + '</div>';
    if (statementsBox) statementsBox.innerHTML = '';
  }
}

function sortArrow(field) {
  const sort = state.shopSort || { field: 'price', dir: 'desc' };
  if (sort.field !== field) return '';
  return sort.dir === 'asc' ? ' ↑' : ' ↓';
}

function sortShopProducts(products) {
  const query = (state.shopQuery || '').trim().toLowerCase();
  const filtered = query
    ? products.filter((item) =>
      String(item.title || '').toLowerCase().includes(query) ||
      String(item.sku || '').toLowerCase().includes(query) ||
      String(item.id || '').includes(query))
    : products;
  const sort = state.shopSort || { field: 'price', dir: 'desc' };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return filtered.slice().sort((left, right) => ((Number(left[sort.field]) || 0) - (Number(right[sort.field]) || 0)) * sign);
}

/* ---------------- 定时发布 ---------------- */
async function renderVideoTab() {
  const box = $('#vidList');
  if (box) box.innerHTML = spinnerHtml('加载任务…');
  try {
    const data = await api('/api/video/tasks');
    state.videoTasks = data.tasks || [];
    const now = data.now || Date.now();
    if ($('#vidMeta')) $('#vidMeta').textContent = state.videoTasks.length + ' 条';
    if (!state.videoTasks.length) {
      if (box) box.innerHTML = '<div class="empty">还没有任务。上面填好视频路径和时间，点「加入队列」。</div>';
      return;
    }
    const statusLabel = { pending: '等待中', running: '发布中', published: '已发布', failed: '失败', cancelled: '已取消' };
    if (box) box.innerHTML = '<table><thead><tr><th>标题</th><th>商品</th><th>文件</th><th>计划时间</th><th>状态</th><th>video_id</th><th>操作</th></tr></thead><tbody>' +
      state.videoTasks.map((task) => {
        const when = task.scheduledAt ? new Date(task.scheduledAt).toLocaleString('zh-CN') : '-';
        const minutes = task.status === 'pending' && task.scheduledAt > now ? Math.round((task.scheduledAt - now) / 60000) : null;
        const tagClass = task.status === 'published' ? 'pill normal' : task.status === 'failed' ? 'pill critical' : task.status === 'running' ? 'pill warning' : 'pill';
        return '<tr><td>' + esc(task.title) + (task.dryRun ? ' <span class="muted" style="font-size:10.5px">演练</span>' : '') + '</td>' +
          '<td class="mono">' + esc(String(task.productTitle || task.productId || '-').slice(0, 20)) + '</td>' +
          '<td class="mono">' + esc(String(task.fileName || task.filePath || '').slice(-26)) + '</td>' +
          '<td>' + when + (minutes !== null ? ' <span class="muted">(' + minutes + ' 分钟后)</span>' : '') + '<div class="mono">' + esc(task.timezone || '') + '</div></td>' +
          '<td><span class="' + tagClass + '">' + (statusLabel[task.status] || task.status) + '</span>' +
          (task.error ? '<div class="mono bad" style="margin-top:3px">' + esc(task.error.slice(0, 70)) + '</div>' : '') + '</td>' +
          '<td class="mono">' + esc(task.videoId || task.fileId || '-') + '</td>' +
          '<td><button class="act" data-vid-run="' + task.id + '">立即发布</button> <button class="act" data-vid-cancel="' + task.id + '">取消</button></td></tr>';
      }).join('') + '</tbody></table>';

    for (const button of box.querySelectorAll('[data-vid-run]')) {
      button.addEventListener('click', async () => {
        if (!confirm('立即发布这条任务？')) return;
        if ($('#vidHint')) $('#vidHint').textContent = '发布中…';
        try {
          await api('/api/video/tasks/' + button.dataset.vidRun + '/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          if ($('#vidHint')) $('#vidHint').textContent = '已执行，见状态列';
          await renderVideoTab();
        } catch (error) {
          if ($('#vidHint')) $('#vidHint').innerHTML = '<span class="bad">发布失败：' + esc(error.message) + '</span>';
        }
      });
    }
    for (const button of box.querySelectorAll('[data-vid-cancel]')) {
      button.addEventListener('click', async () => {
        try {
          await api('/api/video/tasks/' + button.dataset.vidCancel + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          await renderVideoTab();
        } catch (error) { alert('取消失败：' + error.message); }
      });
    }
  } catch (error) {
    if (box) box.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

function exportShopCsv() {
  const data = state.shopData;
  if (!data) return alert('先加载店铺数据');
  const rows = [['类型', 'ID', '名称/SKU', '金额/价格', '状态', '时间']];
  for (const item of data.products || []) rows.push(['商品', item.id, item.title || item.sku, item.price, item.status, '']);
  for (const item of data.statements || []) rows.push(['结算单', item.id, '', item.amount, item.status, item.time ? new Date(item.time > 1e12 ? item.time : item.time * 1000).toLocaleString('zh-CN') : '']);
  const csv = rows.map((row) => row.map((cell) => '"' + String(cell == null ? '' : cell).replace(/"/g, '""') + '"').join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'shop-data-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function renderCampaigns() {
  const data = await api('/api/campaigns?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
  $('#campaignCount').textContent = '共 ' + data.rows.length + ' 个（按消耗排序）';
  if (!data.rows.length) { $('#campaignTable').innerHTML = '<div class="empty">当前范围没有消耗</div>'; $('#drillCard').hidden = true; return; }
  if (!data.rows.length) { /* noop */ }
  $('#campaignTable').innerHTML = '<table><thead><tr><th>账户</th><th>广告组</th><th class="num">消耗</th><th class="num">订单</th><th class="num">GMV</th><th class="num">ROI</th><th class="num">单均</th><th>趋势</th><th>操作</th></tr></thead><tbody>' +
    data.rows.map((row, index) => '<tr class="click" data-idx="' + index + '"><td>' + esc(row.accountName) + '</td><td title="' + esc(row.name) + '">' + esc(row.name) +
      '</td><td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td><td class="num">' + money(row.revenue) +
      '</td><td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td><td class="num">' + money(row.costPerOrder) + '</td><td>' + sparkline(row.series, 'cost') + '</td><td><button class="act" data-history="' + index + '">历史</button> <button class="act" data-watch-campaign="' + index + '">盯盘</button></td></tr>').join('') +
    '</tbody></table>';
  for (const tr of document.querySelectorAll('[data-idx]')) {
    tr.addEventListener('click', (event) => {
      if (event.target.closest('[data-watch-campaign]')) return;
      drillInto(data.rows[Number(tr.dataset.idx)]);
    });
  }
  for (const button of document.querySelectorAll('[data-history]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const row = data.rows[Number(button.dataset.history)];
      openModal({ kind: 'campaign', advertiserId: row.advertiserId, campaignId: row.campaignId, name: row.name, days: state.days });
    });
  }
  for (const button of document.querySelectorAll('[data-watch-campaign]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const row = data.rows[Number(button.dataset.watchCampaign)];
      openAddModule({ advertiserId: row.advertiserId, campaignId: row.campaignId });
    });
  }
  if (state.pendingDrill) {
    const target = data.rows.find((row) => row.advertiserId === state.pendingDrill.advertiserId && row.campaignId === state.pendingDrill.campaignId);
    state.pendingDrill = null;
    if (target) drillInto(target, true);
  }
  if (state.drill) drillInto(state.drill, true);
}

async function drillInto(row, silent) {
  state.drill = row;
  if (!silent) $('#drillCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#drillCard').hidden = false;
  $('#drillTitle').innerHTML = '下钻：' + esc(row.name) + ' <span class="muted">' + esc(row.accountName) + ' · 消耗 ' + money(row.cost) + ' · ROI ' + row.roi + '（点 SKU / 素材 看涨幅）</span>';
  $('#drillSku').innerHTML = spinnerHtml('加载 SKU…');
  $('#drillCreative').innerHTML = spinnerHtml('加载素材…');
  try {
    const data = await api('/api/campaign-detail?' + rangeQuery() + '&advertiser=' + encodeURIComponent(row.advertiserId) + '&campaign=' + encodeURIComponent(row.campaignId));
    const skuTotal = data.skus.reduce((sum, sku) => sum + sku.cost, 0);
    $('#drillSku').innerHTML = data.skus.length ? '<table><thead><tr><th>SKU</th><th class="num">消耗</th><th class="num">占比</th><th class="num">订单</th><th class="num">ROI</th></tr></thead><tbody>' +
      data.skus.map((sku) => '<tr class="click" data-spu="' + esc(sku.spu) + '" title="' + esc(sku.name || sku.spu) + '"><td>' + esc(sku.sku || String(sku.spu).slice(-6)) +
        '</td><td class="num">' + money(sku.cost) + '</td><td class="num muted">' + (skuTotal > 0 ? Math.round((sku.cost / skuTotal) * 100) : 0) + '%' +
        '</td><td class="num">' + num(sku.orders) + '</td><td class="num ' + roiClass(sku.roi) + '">' + sku.roi + '</td></tr>').join('') +
      '</tbody></table>' : '<div class="empty">该组没有商品消耗</div>';
    state.drillCreatives = data.creatives || [];
    state.drill = row;
    renderCreativeTable(row);
    for (const tr of document.querySelectorAll('[data-spu]')) {
      tr.addEventListener('click', () => {
        const sku = data.skus.find((entry) => entry.spu === tr.dataset.spu);
        openModal({ kind: 'sku', advertiserId: row.advertiserId, campaignId: row.campaignId, spu: sku.spu, name: ((sku.sku || '') + ' ' + (sku.name || '')).trim() || ('商品 ' + sku.spu), days: state.days });
      });
    }
  } catch (error) {
    $('#drillSku').innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
    $('#drillCreative').innerHTML = '';
  }
}

/* 素材表：支持按列排序 + 状态筛选（点击行看历史曲线） */
function renderCreativeTable(row) {
  const container = $('#drillCreative');
  const list = state.drillCreatives || [];
  if (!list.length) {
    container.innerHTML = '<div class="empty">该组没有素材消耗</div>';
    return;
  }
  const query = (state.drillSearch || '').trim();
  const filteredBase = query ? list.filter((creative) => String(creative.itemId).includes(query)) : list;
  const counts = { all: filteredBase.length, kill: 0, watch: 0, scale: 0, normal: 0 };
  for (const creative of filteredBase) counts[creative.status || 'normal'] += 1;
  const chips = [['all', '全部'], ['kill', '待删'], ['scale', '加热'], ['watch', '观察'], ['normal', '正常']]
    .map(([key, label]) => '<button class="chip" data-status="' + key + '" aria-pressed="' + (state.drillStatus === key) + '">' + label + ' <span class="muted">' + (counts[key] || 0) + '</span></button>')
    .join('');
  const filtered = filteredBase.filter((creative) => state.drillStatus === 'all' || (creative.status || 'normal') === state.drillStatus)
    .sort((left, right) => {
      const { field, dir } = state.drillSort;
      const leftValue = field === 'status' ? String(left.status || 'normal') : Number(left[field]) || 0;
      const rightValue = field === 'status' ? String(right.status || 'normal') : Number(right[field]) || 0;
      const compare = leftValue > rightValue ? 1 : leftValue < rightValue ? -1 : 0;
      return compare * (dir === 'asc' ? 1 : -1);
    });
  const arrow = (field) => (state.drillSort.field === field ? (state.drillSort.dir === 'asc' ? ' ↑' : ' ↓') : '');
  const th = (field, label, numeric) => '<th class="sortable' + (numeric ? ' num' : '') + '" data-sort="' + field + '">' + label + arrow(field) + '</th>';
  container.innerHTML =
    '<div class="drillTools"><div class="chips">' + chips + '</div>' +
    '<span class="muted">点任意素材行 → 看历史曲线（可自定义时间）</span></div>' +
    '<table><thead><tr>' +
    th('status', '状态', false) + '<th>作品ID</th><th>达人</th><th>SKU</th>' + th('cost', '消耗', true) + th('orders', '订单', true) + th('roi', 'ROI', true) + th('ctr', 'CTR', true) + '<th>操作</th>' +
    '</tr></thead><tbody>' +
    (filtered.length ? filtered.map((creative) => {
      const meta = STATUS_META[creative.status] || STATUS_META.normal;
      return '<tr class="click" data-item="' + esc(creative.itemId) + '">' +
        '<td><span class="' + (meta.cls || '') + '">' + meta.label + '</span></td>' +
        '<td><span class="pid" data-copy-item="' + esc(creative.itemId) + '" title="点击复制作品ID">' + esc(creative.itemId) + '</span></td>' +
        '<td class="muted" title="' + esc(creative.authorTitle || '') + '">' + esc(creative.author || '-') + '</td>' +
        '<td class="muted" title="' + esc(creative.productName || '') + '">' + esc(creative.sku || '-') + '</td>' +
        '<td class="num">' + money(creative.cost) + '</td><td class="num">' + num(creative.orders) + '</td>' +
        '<td class="num ' + roiClass(creative.roi) + '">' + creative.roi + '</td><td class="num">' + pct(creative.ctr) + '</td>' +
        '<td><button class="act" data-watch-item="' + esc(creative.itemId) + '">盯盘</button> <button class="act" data-copy-item="' + esc(creative.itemId) + '">复制ID</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty">该状态下没有素材</td></tr>') +
    '</tbody></table>';
  void row;
}

/* 素材表事件委托（排序 / 筛选 / 复制 / 盯盘 / 打开历史） */
function bindDrillEvents() {
  const container = $('#drillCreative');
  if (!container || container.dataset.bound) return;
  container.dataset.bound = '1';
  const searchInput = $('#drillSearch');
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = '1';
    searchInput.addEventListener('input', () => {
      state.drillSearch = searchInput.value;
      renderCreativeTable(state.drill);
    });
  }
  container.addEventListener('click', (event) => {
    const sortTh = event.target.closest('[data-sort]');
    if (sortTh) {
      const field = sortTh.dataset.sort;
      if (state.drillSort.field === field) state.drillSort.dir = state.drillSort.dir === 'asc' ? 'desc' : 'asc';
      else state.drillSort = { field, dir: field === 'status' ? 'asc' : 'desc' };
      renderCreativeTable(state.drill);
      return;
    }
    const statusChip = event.target.closest('[data-status]');
    if (statusChip) {
      state.drillStatus = statusChip.dataset.status;
      renderCreativeTable(state.drill);
      return;
    }
    const copyTarget = event.target.closest('[data-copy-item]');
    if (copyTarget) {
      event.stopPropagation();
      copyText(copyTarget.dataset.copyItem);
      return;
    }
    const watchButton = event.target.closest('[data-watch-item]');
    if (watchButton) {
      event.stopPropagation();
      if (state.drill) openAddModule({ advertiserId: state.drill.advertiserId, campaignId: state.drill.campaignId, itemId: watchButton.dataset.watchItem });
      return;
    }
    const tr = event.target.closest('tr[data-item]');
    if (tr && state.drill) {
      openModal({
        kind: 'creative',
        advertiserId: state.drill.advertiserId,
        campaignId: state.drill.campaignId,
        itemId: tr.dataset.item,
        name: '素材 ' + String(tr.dataset.item).slice(-8),
        days: state.days,
      });
    }
  });
}

/* ---------------- 详情弹窗 ---------------- */
async function openModal(params) {
  state.modal = { ...params, days: params.days || state.days, metric: 'cost', custom: params.custom || null };
  const modalCustom = $('#modalCustomRange');
  if (modalCustom) modalCustom.hidden = !state.modal.custom;
  if (state.modal.custom) {
    $('#modalStart').value = state.modal.custom.start;
    $('#modalEnd').value = state.modal.custom.end;
  }
  $('#modal').setAttribute('open', 'true');
  $('#modalTitle').textContent = params.name || '详情';
  $('#modalMeta').textContent = params.kind === 'account' ? '账户趋势' : params.kind === 'sku' ? 'SKU 趋势' : '素材趋势';
  for (const el of document.querySelectorAll('#modalRangeChips .chip')) el.setAttribute('aria-pressed', String(Number(el.dataset.days) === state.modal.days));
  for (const el of document.querySelectorAll('#modalMetricChips .chip')) el.setAttribute('aria-pressed', String(el.dataset.metric === 'cost'));
  await renderModal();
}
async function renderModal() {
  const m = state.modal;
  if (!m) return;
  $('#modalChart').innerHTML = spinnerHtml('加载历史曲线…');
  const custom = m.custom || (state.custom && state.custom.start && state.custom.end ? state.custom : null);
  const query = '/api/trend?days=' + (custom ? m.days : m.days) + (custom ? '&start=' + encodeURIComponent(custom.start) + '&end=' + encodeURIComponent(custom.end) : '') + '&advertiser=' + encodeURIComponent(m.advertiserId) +
    (m.campaignId ? '&campaign=' + encodeURIComponent(m.campaignId) : '') +
    (m.spu ? '&spu=' + encodeURIComponent(m.spu) : '') + (m.itemId ? '&item=' + encodeURIComponent(m.itemId) : '');
  try {
    const data = await api(query);
    const series = data.series || [];
    const sums = series.reduce((acc, point) => ({ cost: acc.cost + point.cost, orders: acc.orders + point.orders, revenue: acc.revenue + point.revenue }), { cost: 0, orders: 0, revenue: 0 });
    $('#modalKpis').innerHTML = [
      ['消耗', money(sums.cost)], ['订单', num(sums.orders)], ['GMV', money(sums.revenue)],
      ['ROI', '<span class="' + roiClass(sums.cost > 0 ? sums.revenue / sums.cost : 0) + '">' + (sums.cost > 0 ? (sums.revenue / sums.cost).toFixed(2) : '0') + '</span>'],
    ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join('');
    $('#modalChart').innerHTML = lineChart([{ name: m.name || '', color: PALETTE[0], points: series }], m.metric, { width: 900, height: 300 });
    bindChartTip($('#modalChart'), series, [m.metric, 'cost', 'orders', 'revenue'].filter((metric, index, list) => list.indexOf(metric) === index));
    const values = series.map((point) => Number(point[m.metric]) || 0);
    const first = values[0] || 0, last = values[values.length - 1] || 0;
    const trend = first > 0 ? ((last - first) / first) * 100 : 0;
    $('#modalMeta').textContent = (data.range ? data.range.start + ' ~ ' + data.range.end : '') + ' · 首日→末日 ' + (trend >= 0 ? '+' : '') + trend.toFixed(1) + '%';
  } catch (error) {
    $('#modalChart').innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

/* ---------------- 历史整日对比 ---------------- */
/** 对比指标 = 今日主指标（KPI 里勾选的第一个） */
function primaryMetric(module) {
  const metrics = (module && module.metrics) || [];
  const first = metrics.find((metric) => METRIC_META[metric]);
  return first || (module && module.leftMetric === 'revenue' ? 'revenue' : 'cost');
}
function primaryMetricLabel(module) {
  const metric = primaryMetric(module);
  return (METRIC_META[metric] && METRIC_META[metric].label) || metric;
}
async function loadCompare(moduleId) {
  const node = document.querySelector('[data-compare-wrap="' + moduleId + '"]');
  if (!node) return;
  const module = (board.modules || []).find((item) => item.id === moduleId) || {};
  const date = module.compare === 'date' && module.compareDate ? module.compareDate : '';
  try {
    const data = await api('/api/board/compare?module=' + encodeURIComponent(moduleId) + (date ? '&date=' + encodeURIComponent(date) : ''));
    if (!data || !data.ok) {
      node.innerHTML = '<div class="empty">对比数据不可用</div>';
      return;
    }
    const metrics = ((module && module.metrics) || []).filter((metric) => METRIC_META[metric]).slice(0, 2);
    node.innerHTML = compareSummaryHtml(data, metrics) + compareChart(data, metrics);
    bindCompareTip(node, data, metrics);
  } catch (error) {
    node.innerHTML = '<div class="empty">对比加载失败：' + esc(error.message) + '</div>';
  }
}

function pctChange(current, previous) {
  if (!previous) return current > 0 ? '+100%' : '—';
  const delta = ((current - previous) / previous) * 100;
  return (delta >= 0 ? '+' : '') + delta.toFixed(1) + '%';
}

function compareSummaryHtml(data, metricsInput) {
  const metrics = (metricsInput && metricsInput.length ? metricsInput : ['cost']).filter((metric) => METRIC_META[metric]).slice(0, 2);
  const cur = data.current.totals || {};
  const prev = data.compare.totals || {};
  const metricValue = (totals, metric) => {
    const cost = Number(totals.cost) || 0;
    const revenue = Number(totals.revenue) || 0;
    const orders = Number(totals.orders) || 0;
    if (metric === 'roi') return cost > 0 ? Number((revenue / cost).toFixed(2)) : 0;
    if (metric === 'cpo') return orders > 0 ? Number((cost / orders).toFixed(2)) : 0;
    if (metric === 'revenue') return revenue;
    if (metric === 'orders') return orders;
    return cost;
  };
  const moneyMetric = (metric) => metric === 'cost' || metric === 'revenue' || metric === 'cpo';
  return '<div class="cmpSummary">' +
    '<span class="muted">' + esc(data.current.date) + ' vs ' + esc(data.compare.date) + '</span>' +
    metrics.map((metric) => {
      const a = metricValue(cur, metric);
      const b = metricValue(prev, metric);
      const change = pctChange(a, b);
      const cls = String(change).startsWith('-') ? 'cmpDown' : 'cmpUp';
      const fmt = (value) => moneyMetric(metric) ? money(value) : metric === 'roi' ? value : num(value);
      return '<span>' + esc(METRIC_META[metric].label) + ' <b>' + fmt(a) + '</b> ' +
        '<span class="' + cls + '">' + change + '</span><span class="muted"> vs ' + fmt(b) + '</span></span>';
    }).join('') +
    '</div>';
}



/**
 * 对比图：跟着「今日数据源」走。
 * 今日勾了 1 个指标 → 单轴两条线；勾了 2 个 → 左右双轴、每个指标两条线。
 */
function compareChart(data, metricsInput) {
  const metrics = (metricsInput && metricsInput.length ? metricsInput : ['cost']).filter((metric) => METRIC_META[metric]).slice(0, 2);
  if (!metrics.length) metrics.push('cost');
  const width = 760, height = 240;
  const pad = { left: 54, right: metrics.length > 1 ? 54 : 18, top: 14, bottom: 26 };
  const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
  const valueOf = (point, metric) => {
    const cost = Number(point.cost) || 0;
    const revenue = Number(point.revenue) || 0;
    const orders = Number(point.orders) || 0;
    if (metric === 'roi') return cost > 0 ? Number((revenue / cost).toFixed(2)) : 0;
    if (metric === 'cpo') return orders > 0 ? Number((cost / orders).toFixed(2)) : 0;
    return Number(point[metric]) || 0;
  };
  const axisOf = (metric) => {
    const values = [data.current.points || [], data.compare.points || []].flat().map((point) => valueOf(point, metric));
    const max = Math.max(1, ...values) * 1.15;
    return { max, meta: METRIC_META[metric] };
  };
  const axes = metrics.map(axisOf);
  const x = (index) => pad.left + (index / 23) * innerW;
  const yOn = (value, axis) => pad.top + innerH - (value / axis.max) * innerH;
  const fmtAxis = (value, unit) => unit === 'money' ? '$' + Math.round(value) : unit === 'ratio' ? value.toFixed(1) : Math.round(value);
  const unitOf = (metric) => (metric === 'cost' || metric === 'revenue') ? 'money' : metric === 'roi' ? 'ratio' : 'count';

  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" data-w="' + width + '" data-pl="' + pad.left + '" data-pr="' + pad.right + '">';
  for (let i = 0; i <= 4; i += 1) {
    const gy = pad.top + (innerH / 4) * i;
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + gy + '" y2="' + gy + '" stroke="#242a3a"/>';
    axes.forEach((axis, index) => {
      const value = axis.max * (1 - i / 4);
      const text = fmtAxis(value, unitOf(index === 0 ? metrics[0] : metrics[1]));
      if (index === 0) {
        svg += '<text x="' + (pad.left - 10) + '" y="' + (gy + 4) + '" fill="' + axis.meta.color + '" font-size="10.5" text-anchor="end">' + text + '</text>';
      } else {
        svg += '<text x="' + (width - pad.right + 10) + '" y="' + (gy + 4) + '" fill="' + axis.meta.color + '" font-size="10.5">' + text + '</text>';
      }
    });
  }
  for (let hour = 0; hour < 24; hour += 3) {
    svg += '<text x="' + x(hour) + '" y="' + (height - 8) + '" fill="#8f97a8" font-size="10.5" text-anchor="middle">' +
      (String(hour).padStart(2, '0') + ':00') + '</text>';
  }

  const draw = (points, metric, axis, color, dashed, name) => {
    let path = '';
    points.forEach((point, index) => {
      path += (path ? ' L' : 'M') + x(index).toFixed(1) + ' ' + yOn(valueOf(point, metric), axis).toFixed(1);
    });
    if (!path) return;
    svg += '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="' + (dashed ? 1.6 : 2) + '"' +
      (dashed ? ' stroke-dasharray="4 3" opacity="0.85"' : '') + ' stroke-linejoin="round"/>';
    if (!dashed) {
      points.forEach((point, index) => {
        svg += '<circle cx="' + x(index) + '" cy="' + yOn(valueOf(point, metric), axis) + '" r="2.2" fill="' + color + '"/>';
      });
    }
  };

  metrics.forEach((metric, index) => {
    const axis = axes[index];
    const color = axis.meta.color;
    // 对比日先用同色虚线（淡），今日再画实线盖在上面
    draw(data.compare.points || [], metric, axis, color, true, data.compare.date);
    draw(data.current.points || [], metric, axis, color, false, data.current.date);
  });
  svg += '</svg>';

  const legend = '<div class="cmpSummary">' + metrics.map((metric, index) => {
    const color = axes[index].meta.color;
    return '<span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + color + ';vertical-align:middle"></i> ' +
      esc(axes[index].meta.label) + '：今日（实线） / ' + esc(data.compare.date) + '（虚线）</span>';
  }).join('') + '</div>';
  return legend + svg;
}

/** 对比图的悬浮提示：同一点显示「今日 vs 对比日」+ 差值 */
function bindCompareTip(node, data, metricsInput) {
  const wrap = node.querySelector('.chartwrap') || node;
  const svg = wrap.querySelector('svg');
  if (!svg || svg.dataset.tipBound) return;
  svg.dataset.tipBound = '1';
  const metrics = (metricsInput && metricsInput.length ? metricsInput : ['cost']).filter((metric) => METRIC_META[metric]).slice(0, 2);
  if (!metrics.length) return;
  const width = Number(svg.dataset.w) || 760;
  const padLeft = Number(svg.dataset.pl) || 54;
  const padRight = Number(svg.dataset.pr) || 18;
  const tip = ensureChartTip();
  const ns = 'http://www.w3.org/2000/svg';
  let crosshair = svg.querySelector('.cmpCrosshair');
  if (!crosshair) {
    crosshair = document.createElementNS(ns, 'line');
    crosshair.setAttribute('class', 'cmpCrosshair');
    crosshair.setAttribute('stroke', '#6b7488');
    crosshair.setAttribute('stroke-width', '1');
    crosshair.setAttribute('stroke-dasharray', '3 3');
    crosshair.setAttribute('y1', '12');
    crosshair.setAttribute('y2', String((svg.viewBox.baseVal.height || 240) - 26));
    crosshair.style.display = 'none';
    svg.appendChild(crosshair);
  }
  const valueOf = (point, metric) => {
    if (!point) return 0;
    const cost = Number(point.cost) || 0;
    const revenue = Number(point.revenue) || 0;
    const orders = Number(point.orders) || 0;
    if (metric === 'roi') return cost > 0 ? Number((revenue / cost).toFixed(2)) : 0;
    if (metric === 'cpo') return orders > 0 ? Number((cost / orders).toFixed(2)) : 0;
    return Number(point[metric]) || 0;
  };
  const fmt = (metric, value) => {
    const meta = CHART_METRICS[metric] || { unit: 'count' };
    if (meta.unit === 'money') return money(value);
    if (meta.unit === 'ratio') return String(Number(value || 0).toFixed(2));
    return num(value);
  };
  const deltaLabel = (current, previous) => {
    if (!previous) return current > 0 ? '+100%' : '—';
    const delta = ((current - previous) / previous) * 100;
    const cls = delta >= 0 ? 'cmpUp' : 'cmpDown';
    return '<span class="' + cls + '">' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + '%</span>';
  };
  const highlight = (pointX) => {
    for (const circle of svg.querySelectorAll('circle')) {
      const cx = Number(circle.getAttribute('cx'));
      if (Math.abs(cx - pointX) <= 1.6) {
        if (!circle.dataset.baseR) circle.dataset.baseR = circle.getAttribute('r') || '2.2';
        circle.setAttribute('r', '4.4');
        circle.setAttribute('stroke', '#0b0d12');
        circle.setAttribute('stroke-width', '1.3');
      } else if (circle.dataset.baseR) {
        circle.setAttribute('r', circle.dataset.baseR);
        circle.removeAttribute('stroke');
        circle.removeAttribute('stroke-width');
      }
    }
  };
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relativeX = ((event.clientX - rect.left) / rect.width) * width;
    const inner = Math.max(1, width - padLeft - padRight);
    const ratio = Math.min(1, Math.max(0, (relativeX - padLeft) / inner));
    const index = Math.round(ratio * 23);
    const current = (data.current.points || [])[index];
    const previous = (data.compare.points || [])[index];
    if (!current && !previous) return;
    const pointX = padLeft + ratio * inner;
    crosshair.setAttribute('x1', String(pointX));
    crosshair.setAttribute('x2', String(pointX));
    crosshair.style.display = '';
    highlight(pointX);
    const rows = metrics.map((metric) => {
      const meta = CHART_METRICS[metric] || { label: metric, color: '#8f97a8' };
      const today = valueOf(current, metric);
      const compareValue = valueOf(previous, metric);
      return '<div class="r"><i style="background:' + meta.color + '"></i>' + meta.label +
        '<b>' + fmt(metric, today) + '</b> ' + deltaLabel(today, compareValue) +
        '<span class="muted" style="margin-left:6px">vs ' + fmt(metric, compareValue) + '</span></div>';
    }).join('');

    // 累计对比：只在与历史日期对比时显示。
    // 悬停到某个小时 → 给出「从 00:00 到这一小时」的累计值（订单必给，其它可累加的指标一起给；
    // ROI / 单均是小时点值，累计没有意义，跳过）。
    const sumUpTo = (points, metric) => {
      let total = 0;
      const list = points || [];
      for (let i = 0; i <= index && i < list.length; i += 1) total += valueOf(list[i], metric);
      return total;
    };
    const cumulativeTargets = [];
    const seenMetrics = new Set();
    const pushTarget = (metric, label) => {
      if (seenMetrics.has(metric)) return;
      seenMetrics.add(metric);
      cumulativeTargets.push({ metric, label });
    };
    // 订单永远给（用户最关心「到几点累计出了多少单」）
    if (!metrics.includes('orders')) pushTarget('orders', '累计订单');
    for (const metric of metrics) {
      const meta = CHART_METRICS[metric] || {};
      // ROI / 单均 也参与，但口径是「截至这一小时的均值」，不是把每小时的值加起来
      if (metric === 'roi') pushTarget('roi', '累计 ROI（均值）');
      else if (metric === 'cpo') pushTarget('cpo', '累计单均（均值）');
      else pushTarget(metric, '累计' + (meta.label || metric));
    }
    // 累计口径：可累加的直接求和；ROI = 累计GMV / 累计消耗，单均 = 累计消耗 / 累计订单
    const cumulativeValue = (points, metric) => {
      if (metric === 'roi') {
        const cost = sumUpTo(points, 'cost');
        const revenue = sumUpTo(points, 'revenue');
        return cost > 0 ? Number((revenue / cost).toFixed(2)) : 0;
      }
      if (metric === 'cpo') {
        const cost = sumUpTo(points, 'cost');
        const orders = sumUpTo(points, 'orders');
        return orders > 0 ? Number((cost / orders).toFixed(2)) : 0;
      }
      return sumUpTo(points, metric);
    };
    const cumulativeRows = cumulativeTargets.map(({ metric, label }) => {
      const meta = CHART_METRICS[metric] || { color: '#8f97a8' };
      const todayTotal = cumulativeValue(data.current.points || [], metric);
      const compareTotal = cumulativeValue(data.compare.points || [], metric);
      return '<div class="r" data-cumulative="1"><i style="background:' + meta.color + ';opacity:.55"></i>' + label +
        '<b>' + fmt(metric, todayTotal) + '</b> ' + deltaLabel(todayTotal, compareTotal) +
        '<span class="muted" style="margin-left:6px">vs ' + fmt(metric, compareTotal) + '</span></div>';
    }).join('');

    tip.innerHTML = '<div class="t">' + esc((current && current.hour) || (previous && previous.hour) || '') +
      ' · ' + esc(data.current.date) + ' vs ' + esc(data.compare.date) + '</div>' + rows +
      (cumulativeRows ? '<div class="cmpCumulative"><div class="cmpCumTitle">截至这一小时的累计</div>' + cumulativeRows + '</div>' : '');
    tip.style.display = 'block';
    const tipWidth = 220;
    const left = event.clientX + 14 + tipWidth > window.innerWidth ? event.clientX - tipWidth - 10 : event.clientX + 14;
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, event.clientY - 12) + 'px';
  };
  svg.addEventListener('mousemove', show);
  svg.addEventListener('mouseleave', () => {
    tip.style.display = 'none';
    crosshair.style.display = 'none';
    for (const circle of svg.querySelectorAll('circle')) {
      if (circle.dataset.baseR) {
        circle.setAttribute('r', circle.dataset.baseR);
        circle.removeAttribute('stroke');
        circle.removeAttribute('stroke-width');
      }
    }
  });
  wrap.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}

/* ---------------- 卡片内「素材实时」 ---------------- */
function creativeRowsForModule(module) {
  const boardRows = (state.creativeBoard && state.creativeBoard.rows) || [];
  if (!module) return [];
  return boardRows.filter((row) => {
    if (module.itemIds && module.itemIds.length) return module.itemIds.map(String).includes(String(row.itemId));
    if (module.campaignId) return String(row.advertiserId) === String(module.advertiserId);
    return String(row.advertiserId) === String(module.advertiserId);
  }).slice(0, 80);
}

const STATUS_LABEL = { kill: '待删', watch: '观察', scale: '加热', normal: '正常' };

function creativeTableHtml(rows) {
  if (!state.creativeBoard) return spinnerHtml('素材数据加载中…');
  if (!rows.length) return '<div class="empty">今天还没有素材消耗</div>';
  return '<table><thead><tr><th></th><th>状态</th><th>作品ID</th><th>SKU</th><th class="num">消耗</th><th class="num">订单</th><th class="num">ROI</th><th class="num">点击</th></tr></thead><tbody>' +
    rows.map((row) =>
      '<tr><td><button class="favBtn ' + (row.favorite ? 'on' : '') + '" data-fav-item="' + esc(row.itemId) + '" title="收藏并置顶">' + (row.favorite ? '★' : '☆') + '</button></td>' +
      '<td><span class="st-' + esc(row.status) + '">' + (STATUS_LABEL[row.status] || '正常') + '</span></td>' +
      '<td><span class="pid" data-copy-item="' + esc(row.itemId) + '" title="点击复制：' + esc(row.itemId) + '">' + esc(row.itemId) + '</span></td>' +
      '<td class="muted">' + esc(row.sku || '-') + '</td>' +
      '<td class="num">' + money(row.cost) + '</td>' +
      '<td class="num">' + num(row.orders) + '</td>' +
      '<td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td>' +
      '<td class="num muted">' + num(row.clicks) + '</td></tr>').join('') +
    '</tbody></table>';
}

async function toggleFavorite(itemId, button) {
  const next = !button.classList.contains('on');
  button.classList.toggle('on', next);
  button.textContent = next ? '★' : '☆';
  const boardRows = (state.creativeBoard && state.creativeBoard.rows) || [];
  const row = boardRows.find((candidate) => String(candidate.itemId) === String(itemId));
  if (row) row.favorite = next;
  boardRows.sort((left, right) => {
    if (left.favorite !== right.favorite) return left.favorite ? -1 : 1;
    return right.cost - left.cost;
  });
  const container = button.closest('.cardItems');
  if (container) {
    const moduleId = container.dataset.cardItems;
    const module = (board.modules || []).find((candidate) => candidate.id === moduleId);
    container.innerHTML = creativeTableHtml(creativeRowsForModule(module));
    bindCreativeCellEvents(container);
  }
  try {
    await api('/api/creative', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, favorite: next }),
    });
  } catch (error) {
    console.warn('收藏失败', error);
  }
}

function bindCreativeCellEvents(root) {
  for (const button of root.querySelectorAll('[data-fav-item]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleFavorite(button.dataset.favItem, button);
    });
  }
  for (const node of root.querySelectorAll('[data-copy-item]')) {
    node.addEventListener('click', () => copyText(node.dataset.copyItem));
  }
}
function enqueueCardItems(moduleId) {
  if (!state.cardQueue) state.cardQueue = [];
  if (state.cardQueue.includes(moduleId)) return;
  state.cardQueue.push(moduleId);
  drainCardQueue();
}

async function drainCardQueue() {
  if (state.cardBusy) return;
  state.cardBusy = true;
  try {
    while (state.cardQueue.length) {
      const moduleId = state.cardQueue.shift();
      await loadCardItems(moduleId);
    }
  } finally {
    state.cardBusy = false;
  }
}
async function loadCardItems(moduleId) {
  const node = document.querySelector('[data-card-items="' + moduleId + '"]');
  if (!node) return;
  try {
    const data = await api('/api/board/expanded?module=' + encodeURIComponent(moduleId) + '&mode=none');
    const rows = (data.rows || []).slice(0, 30);
    node.innerHTML = rows.length
      ? '<table><thead><tr><th></th><th>作品ID</th><th class="num">消耗</th><th class="num">订单</th><th class="num">ROI</th></tr></thead><tbody>' +
        rows.map((row) =>
          '<tr><td><button class="favBtn ' + (row.favorite ? 'on' : '') + '" data-card-fav="' + esc(row.itemId) + '">' + (row.favorite ? '★' : '☆') + '</button></td>' +
          '<td><span class="pid" data-copy-item="' + esc(row.itemId) + '">' + esc(row.itemId) + '</span></td>' +
          '<td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td>' +
          '<td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td></tr>').join('') +
        '</tbody></table>'
      : '<div class="empty">今天还没有素材消耗</div>';
    for (const button of node.querySelectorAll('[data-card-fav]')) {
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        const itemId = button.dataset.cardFav;
        await api('/api/board/creative', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moduleId, itemId, favorite: !button.classList.contains('on') }),
        });
        node.dataset.loaded = '';
        loadCardItems(moduleId);
      });
    }
    for (const pid of node.querySelectorAll('[data-copy-item]')) {
      pid.addEventListener('click', () => copyText(pid.dataset.copyItem));
    }
  } catch (error) {
    node.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

/* ---------------- 盯盘卡片展开：素材实时 + 收藏 + 备注 + 对比 ---------------- */
async function openExpandModal(moduleId) {
  state.expandModuleId = moduleId;
  const entry = (board.data || []).find((item) => item.module && item.module.id === moduleId);
  $('#expandTitle').textContent = '素材实时明细 · ' + ((entry && entry.label) || '');
  $('#expandMeta').textContent = '收藏置顶 · 可备注 · 可对比历史/均值';
  $('#expandModal').setAttribute('open', 'true');
  await loadExpanded(moduleId);
}

async function loadExpanded(moduleId) {
  const box = $('#expandBody');
  if (!box) return;
  state.expandedCompare = state.expandedCompare || {};
  const compare = state.expandedCompare[moduleId] || { mode: 'none', days: 7 };
  box.innerHTML = spinnerHtml('拉取素材明细…');
  const dateValue = compare.date || '';
  try {
    const query = '/api/board/expanded?module=' + encodeURIComponent(moduleId) +
      '&mode=' + encodeURIComponent(compare.mode || 'none') +
      '&days=' + encodeURIComponent(compare.days || 7) +
      (dateValue ? '&date=' + encodeURIComponent(dateValue) : '');
    const data = await api(query);
    const rows = data.rows || [];
    const baselineLabel = data.compare && data.compare.mode === 'avg'
      ? '近 ' + data.compare.days + ' 天均值（' + data.compare.start + ' ~ ' + data.compare.end + '）'
      : data.compare && data.compare.mode === 'day'
        ? data.compare.start
        : '不对比';
    box.innerHTML =
      '<div class="expandedTools">' +
        '<span>对比基线</span>' +
        '<select data-compare-mode="' + esc(moduleId) + '">' +
          '<option value="none"' + (compare.mode === 'none' ? ' selected' : '') + '>不对比</option>' +
          '<option value="avg"' + (compare.mode === 'avg' ? ' selected' : '') + '>近 N 天均值</option>' +
          '<option value="day"' + (compare.mode === 'day' ? ' selected' : '') + '>指定日期</option>' +
        '</select>' +
        '<select data-compare-days="' + esc(moduleId) + '">' + [3, 7, 14, 30].map((days) => '<option value="' + days + '"' + (Number(compare.days) === days ? ' selected' : '') + '>' + days + ' 天</option>').join('') + '</select>' +
        '<input type="date" data-compare-date="' + esc(moduleId) + '" value="' + esc(dateValue) + '"' + (compare.mode === 'day' ? '' : ' hidden') + '>' +
        '<span class="muted">' + esc(baselineLabel) + ' · ' + rows.length + ' 条素材</span>' +
      '</div>' +
      (rows.length
        ? '<div class="expandedTable"><table><thead><tr><th></th><th>作品ID</th><th class="num">今日消耗</th><th class="num">订单</th><th class="num">ROI</th><th class="num">对比</th><th>备注</th></tr></thead><tbody>' +
          rows.map((row) =>
            '<tr data-creative-row="' + esc(row.itemId) + '">' +
            '<td><button class="favBtn ' + (row.favorite ? 'on' : '') + '" data-fav="' + esc(row.itemId) + '" title="收藏并置顶">' + (row.favorite ? '★' : '☆') + '</button></td>' +
            '<td><span class="pid" data-copy-item="' + esc(row.itemId) + '" title="点击复制作品ID">' + esc(row.itemId) + '</span></td>' +
            '<td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td>' +
            '<td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td>' +
            '<td class="num">' + (row.baselineCost === null ? '<span class="muted">—</span>' :
              '<span class="' + (row.deltaCost > 0 ? 'bad' : row.deltaCost < 0 ? 'good' : 'muted') + '">' +
              (row.deltaCost > 0 ? '+' : '') + money(row.deltaCost) + '</span> <span class="muted">vs ' + money(row.baselineCost) + '</span>') + '</td>' +
            '<td><input class="rowNote" data-note="' + esc(row.itemId) + '" value="' + esc(row.note || '') + '" placeholder="备注…"></td>' +
            '</tr>').join('') +
          '</tbody></table></div>'
        : '<div class="empty">今天还没有素材消耗</div>');
    bindExpandedControls(moduleId);
  } catch (error) {
    box.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

function bindExpandedControls(moduleId) {
  const box = $('#expandBody');
  if (!box) return;
  state.expandedCompare = state.expandedCompare || {};
  const current = state.expandedCompare[moduleId] || { mode: 'none', days: 7 };
  const modeSelect = box.querySelector('[data-compare-mode]');
  if (modeSelect) modeSelect.addEventListener('change', () => {
    current.mode = modeSelect.value;
    state.expandedCompare[moduleId] = current;
    loadExpanded(moduleId);
  });
  const daysSelect = box.querySelector('[data-compare-days]');
  if (daysSelect) daysSelect.addEventListener('change', () => {
    current.days = Number(daysSelect.value) || 7;
    state.expandedCompare[moduleId] = current;
    loadExpanded(moduleId);
  });
  const dateInput = box.querySelector('[data-compare-date]');
  if (dateInput) {
    dateInput.addEventListener('change', () => {
      current.date = dateInput.value;
      if (current.mode !== 'day') { current.mode = 'day'; }
      state.expandedCompare[moduleId] = current;
      loadExpanded(moduleId);
    });
  }
  for (const button of box.querySelectorAll('[data-fav]')) {
    button.addEventListener('click', async () => {
      const itemId = button.dataset.fav;
      const nowFavorite = !button.classList.contains('on');
      await api('/api/board/creative', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleId, itemId, favorite: nowFavorite }),
      });
      loadExpanded(moduleId);
    });
  }
  for (const input of box.querySelectorAll('[data-note]')) {
    input.addEventListener('blur', async () => {
      await api('/api/board/creative', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleId, itemId: input.dataset.note, note: input.value }),
      });
    });
  }
  for (const node of box.querySelectorAll('[data-copy-item]')) {
    node.addEventListener('click', () => copyText(node.dataset.copyItem));
  }
}

/* ---------------- 商品信息 ---------------- */
async function renderProducts() {
  const status = await api('/api/products');
  const meta = $('#prodMeta');
  if (status.hasData) {
    meta.innerHTML = '已导入 <b>' + status.count + '</b> 个商品（' + esc(status.fileName || '') + '，区域 ' + esc(status.region || '') +
      '，' + new Date(status.importedAt).toLocaleString('zh-CN') + '）';
  } else {
    meta.textContent = '还没有导入商品，先按上面步骤导出并上传。';
  }
  $('#prodJoinHint').textContent = '· 按 SPU 合并广告消耗/订单（区间 ' + (state.custom ? state.custom.start + '~' + state.custom.end : state.days + ' 天') + '）';
  $('#prodTable').innerHTML = spinnerHtml('合并广告数据…');
  try {
    const joined = await api('/api/products/join?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
    if (!joined.ok) {
      $('#prodTable').innerHTML = '<div class="empty">' + esc(joined.error || '没有商品数据') + '</div>';
      return;
    }
    state.products = joined.products || [];
    renderProductRows();
  } catch (error) {
    $('#prodTable').innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

function renderProductRows() {
  const keyword = ($('#prodSearch').value || '').trim().toLowerCase();
  const rows = (state.products || []).filter((row) => !keyword ||
    String(row.sellerSku || '').toLowerCase().includes(keyword) ||
    String(row.name || '').toLowerCase().includes(keyword));
  $('#prodTable').innerHTML = rows.length
    ? '<table><thead><tr><th>商品</th><th>商家SKU</th><th class="num">价格</th><th>状态</th><th class="num">广告消耗</th><th class="num">订单</th><th class="num">GMV</th><th class="num">ROI</th></tr></thead><tbody>' +
      rows.slice(0, 400).map((row) =>
        '<tr><td title="' + esc(row.name) + '">' + esc((row.name || '').slice(0, 46)) + '</td>' +
        '<td>' + esc(row.sellerSku || '-') + '</td><td class="num">' + esc(row.price || '-') +
        '</td><td class="muted">' + esc(row.status || '-') + '</td>' +
        '<td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td>' +
        '<td class="num">' + money(row.revenue) + '</td>' +
        '<td class="num ' + roiClass(row.roi) + '">' + (row.roi || 0) + '</td></tr>').join('') +
      '</tbody></table>'
    : '<div class="empty">没有匹配的商品</div>';
}

async function uploadProducts() {
  const input = $('#prodFile');
  const file = input.files && input.files[0];
  if (!file) { $('#prodStatus').textContent = '先选择一个 xlsx / csv 文件'; return; }
  $('#prodStatus').innerHTML = '<span class="spinner"></span>导入解析中…';
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  try {
    const result = await api('/api/products/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64, fileName: file.name, region: $('#prodRegion').value }),
    });
    if (!result.ok) {
      $('#prodStatus').textContent = '导入失败：' + (result.error || '未知错误');
      return;
    }
    $('#prodStatus').textContent = '导入成功：' + result.count + ' 个商品（含 product_id ' + result.withProductId + ' 个，SKU ' + result.withSellerSku + ' 个）';
    renderProducts();
  } catch (error) {
    $('#prodStatus').textContent = '导入失败：' + error.message;
  }
}

const PRODUCT_GUIDE = [
  '【卖家中心商品导出步骤（SKU 编码就来自这份表）】',
  '1. 打开卖家中心：https://seller.eu.tiktokshopglobalselling.com/product/batch/edit-prods?entry-from=manage&shop_region=GB',
  '2. 左侧菜单：商品 → 批量操作 → 编辑商品',
  '3. 第 1 步点「选择商品」：筛选「在售」→ 勾选（或全选）→「选择筛选的商品」',
  '4. 第 2 步自定义模板：勾「全部信息」（别选基本/销售等子集，可能缺 seller_sku 列）',
  '5. 点「生成模板」，等下载记录里状态变「已完成」→ 点「已下载」',
  '6. 回到本面板：商品信息 → 选择文件 → 导入',
  '',
  '字段要求：product_id（商品 ID）与 seller_sku（商家 SKU）必须有；',
  '名称 / 价格 / 状态 / 类目 可选（有就一起显示）。',
  '图文教程：仓库 docs/PRODUCT-IMPORT.md',
].join('\n');

function bindProductControls() {
  const upload = $('#prodUpload');
  if (upload) upload.addEventListener('click', uploadProducts);
  const guide = $('#prodGuide');
  if (guide) guide.addEventListener('click', () => copyText(PRODUCT_GUIDE));
  const search = $('#prodSearch');
  if (search) search.addEventListener('input', () => { if (state.products) renderProductRows(); });
}

/* ---------------- AI 监控投放（规则巡检 + 摘要） ---------------- */
async function renderAI() {
  await loadCreativeBoard();
  await loadBoosts();
  renderBoostPicker();
  $('#aiKpis').innerHTML = spinnerHtml('正在巡检…');
  $('#aiConclusions').innerHTML = '';
  $('#aiActions').innerHTML = '';
  $('#aiAlerts').innerHTML = '';
  try {
    const data = await api('/api/inspect?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
    const totals = data.totals || {};
    $('#aiKpis').innerHTML = [
      ['消耗', money(totals.cost)], ['订单', num(totals.orders)], ['GMV', money(totals.revenue)],
      ['ROI', '<span class="' + roiClass(totals.roi) + '">' + totals.roi + '</span>'],
      ['单均', money(totals.costPerOrder)],
    ].map(([k, v]) => '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>').join('');
    $('#aiRange').textContent = data.range ? '· ' + data.range.start + ' ~ ' + data.range.end : '';
    $('#aiConclusions').innerHTML = (data.conclusions || []).map((line, index) =>
      '<div class="aiLine"><span class="n">' + (index + 1) + '.</span><span>' + esc(line) + '</span></div>').join('');
    $('#aiActions').innerHTML = (data.actions || []).length
      ? (data.actions || []).map((item) =>
        '<div class="aiLine"><span class="aiTag ' + esc(item.level) + '">' + esc(item.action) + '</span><span>' + esc(item.target) + '</span><span class="muted" style="margin-left:auto">' + esc(item.reason) + '</span></div>').join('')
      : '<div class="empty">当前没有需要处理的动作 👌</div>';
    $('#aiAlerts').innerHTML = (data.boardAlerts || []).length
      ? (data.boardAlerts || []).map((alert) => '<div class="aiLine"><span class="aiTag ' + esc(alert.level === 'critical' ? 'critical' : 'warning') + '">告警</span><span>' + esc(alert.message) + '</span></div>').join('')
      : '<div class="empty">盯盘无告警</div>';
    $('#aiCopy').onclick = async () => {
      await copyText(data.brief || '');
    };
  } catch (error) {
    $('#aiKpis').innerHTML = '';
    $('#aiConclusions').innerHTML = '<div class="empty">巡检失败：' + esc(error.message) + '</div>';
  }
}

/* ---------------- 数据导出 ---------------- */
/* ---------------- AI 页：素材加热监控 ---------------- */
function boostHoursOf(record) {
  const hours = [];
  for (let hour = Number(record.startHour); hour < Number(record.endHour); hour += 1) {
    if (hour >= 0 && hour <= 23) hours.push(hour);
  }
  return hours;
}

function renderBoostPicker() {
  const select = $("#boostPickSelect");
  if (!select) return;
  const rows = ((state.creativeBoard && state.creativeBoard.rows) || []).slice(0, 80);
  select.innerHTML = '<option value="">选择今日有消耗的素材…</option>' + rows.map((row) =>
    '<option value="' + esc(row.itemId) + '">' + esc(String(row.itemId).slice(-6)) + ' · ' + money(row.cost) + ' · ' +
    num(row.orders) + ' 单 · ' + esc(row.author || '-') + '</option>').join('');
  select.onchange = () => { if (select.value) showBoost(select.value); };
  const button = $("#boostPickBtn");
  if (button) {
    button.onclick = () => {
      const typed = ($("#boostPickInput").value || "").trim();
      const picked = typed || select.value;
      if (!picked) { $("#boostStatus").textContent = "先选一个素材或粘贴作品ID"; return; }
      showBoost(picked);
    };
  }
}

async function showBoost(itemId) {
  const status = $("#boostStatus");
  const view = $("#boostView");
  const row = ((state.creativeBoard && state.creativeBoard.rows) || []).find((entry) => String(entry.itemId) === String(itemId));
  const advertiserId = row ? String(row.advertiserId) : "";
  state.aiBoostItem = String(itemId);
  if (status) status.innerHTML = "查找素材所属广告组…";
  if (view) view.innerHTML = spinnerHtml("加载素材曲线…");
  try {
    const data = await api('/api/creative-hours?item=' + encodeURIComponent(itemId) + (advertiserId ? '&advertiser=' + encodeURIComponent(advertiserId) : ''));
    if (!data || !data.ok) {
      if (status) status.textContent = "";
      if (view) view.innerHTML = '<div class="empty">' + esc((data && data.error) || "没找到这条素材") + "</div>";
      return;
    }
    state.aiBoostData = data;
    if (status) status.textContent = "";
    renderBoostView();
  } catch (error) {
    if (status) status.textContent = "";
    if (view) view.innerHTML = '<div class="empty">加载失败：' + esc(error.message) + "</div>";
  }
}

function renderBoostView() {
  const view = $("#boostView");
  const data = state.aiBoostData;
  if (!view || !data) return;
  const itemId = String(data.itemId);
  const mine = (state.boosts || []).filter((record) => String(record.itemId) === itemId);
  const today = todayStr();
  const todayRecords = mine.filter((record) => record.date === today);
  const hours = new Set();
  for (const record of todayRecords) for (const hour of boostHoursOf(record)) hours.add(hour);
  const nowHour = new Date().getHours();
  const activeNow = todayRecords.some((record) => nowHour >= Number(record.startHour) && nowHour < Number(record.endHour));
  const link = (state.links && state.links[itemId]) || "";
  const series = data.series || [];
  const rows = mine.slice().reverse().slice(0, 8).map((record) => {
    const stats = windowStatsClient(series, record);
    return '<div class="boostRow">' +
      '<span class="boostWhen">' + esc(record.date.slice(5)) + " " + pad2(record.startHour) + ":00-" + pad2(record.endHour) + ":00</span>" +
      (record.note ? '<span class="muted">' + esc(record.note) + "</span>" : "") +
      '<span class="boostDelta">消耗 ' + pctText(stats.before.cost, stats.during.cost) +
        " · 订单 " + pctText(stats.before.orders, stats.during.orders) +
        " · ROI " + (stats.during.roi || 0) + "（前 " + (stats.before.roi || 0) + "）</span>" +
      '<button class="act" data-boost-remove="' + esc(record.id) + '">删除</button>' +
      "</div>";
  }).join("");
  const form = (state.boostForm && state.boostForm.ai) || { date: today, start: 16, end: 20, note: "" };
  view.innerHTML =
    '<div class="boostMini">' +
      "<span>" + esc(itemId) + "</span>" +
      "<span>所属广告组 <b>" + esc(data.campaignName || data.campaignId) + "</b></span>" +
      "<span>消耗 <b>" + money(data.totals.cost) + "</b></span>" +
      "<span>订单 <b>" + num(data.totals.orders) + "</b></span>" +
      "<span>ROI <b>" + (data.totals.roi || 0) + "</b></span>" +
      (activeNow ? '<span class="boostBadge on">🔥 加热中</span>' : (todayRecords.length ? '<span class="boostBadge">已加热 ' + todayRecords.length + ' 段</span>' : '<span class="boostBadge">未加热</span>')) +
    "</div>" +
    aiBoostChart(series, hours) +
    '<div class="muted" style="font-size:11px;margin:4px 0 6px">曲线为所属广告组的小时数据（TikTok 不提供素材级小时数据）；橙色带 = 你记录的加热时段，带内线段加粗</div>' +
    '<div class="boostPanel">' +
      '<div class="boostHead"><span>🔥 加热记录</span><span class="muted">今天 ' + (todayRecords.length ? todayRecords.length + " 段" : "未加热") + "</span>" +
        '<button class="act" data-ai-boost-toggle="1">' + (state.aiBoostEditor ? "收起" : "+ 记录加热") + "</button></div>" +
      (state.aiBoostEditor
        ? '<div class="boostForm">' +
            '<input type="date" data-ai-boost-field="date" value="' + esc(form.date) + '">' +
            '<input type="number" min="0" max="24" data-ai-boost-field="start" value="' + esc(form.start) + '" title="开始小时">' +
            '<span class="muted">:00 →</span>' +
            '<input type="number" min="0" max="24" data-ai-boost-field="end" value="' + esc(form.end) + '" title="结束小时">' +
            '<span class="muted">:00</span>' +
            '<input type="text" data-ai-boost-field="note" value="' + esc(form.note || "") + '" placeholder="备注（如：加预算 20%）" maxlength="60">' +
            '<button class="act primary" data-ai-boost-save="1">保存</button>' +
          "</div>"
        : "") +
      (rows || '<div class="muted" style="padding:3px 0">还没有加热记录</div>') +
      '<div class="boostLink">' +
        '<span class="muted">进入链接</span>' +
        '<input type="url" data-ai-link-field="1" value="' + esc(link) + '" placeholder="https://... 该素材的 TikTok 链接">' +
        '<button class="act" data-ai-link-save="1">保存</button>' +
        (link ? '<a class="act" href="' + esc(link) + '" target="_blank" rel="noopener">打开</a>' : "") +
      "</div>" +
    "</div>";
  bindAiBoostEvents(itemId);
}

function aiBoostChart(points, hours) {
  const width = 900, height = 220;
  const pad = { left: 52, right: 20, top: 16, bottom: 26 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const values = points.map((point) => Number(point.cost) || 0);
  const maxV = Math.max(1, ...values) * 1.15;
  const x = (hour) => pad.left + (hour / 23) * innerW;
  const y = (value) => pad.top + innerH - (value / maxV) * innerH;
  const padHour = (value) => String(value).padStart(2, "0");
  let svg = '<svg viewBox="0 0 ' + width + " " + height + '" width="100%" height="' + height + '">';
  for (let i = 0; i <= 4; i += 1) {
    const gy = pad.top + (innerH / 4) * i;
    svg += '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + gy + '" y2="' + gy + '" stroke="#242a3a"/>';
    svg += '<text x="' + (pad.left - 10) + '" y="' + (gy + 4) + '" fill="#8f97a8" font-size="10.5" text-anchor="end">' + "$" + (maxV * (1 - i / 4)).toFixed(0) + "</text>";
  }
  for (let hour = 0; hour < 24; hour += 3) {
    svg += '<text x="' + x(hour) + '" y="' + (height - 8) + '" fill="#8f97a8" font-size="10.5" text-anchor="middle">' + padHour(hour) + ":00</text>";
  }
  const sorted = [...hours].filter((hour) => Number.isFinite(hour)).sort((left, right) => left - right);
  const runs = [];
  for (const hour of sorted) {
    const last = runs[runs.length - 1];
    if (last && hour === last.end) last.end = hour + 1;
    else runs.push({ start: hour, end: hour + 1 });
  }
  for (const run of runs) {
    svg += '<rect x="' + x(run.start).toFixed(1) + '" y="' + pad.top + '" width="' + Math.max(2, x(run.end) - x(run.start)).toFixed(1) + '" height="' + innerH + '" fill="rgba(231,163,60,.12)"/>';
    svg += '<text x="' + Math.min(x(19), x(run.start) + 4).toFixed(1) + '" y="' + (pad.top + 11) + '" fill="#e7a33c" font-size="10">' + "🔥 加热 " +
      padHour(run.start % 24) + ":00-" + padHour(run.end % 24) + ":00</text>";
  }
  for (let index = 0; index < points.length - 1; index += 1) {
    const boosted = hours.has(index) || hours.has(index + 1);
    svg += '<path d="M' + x(index).toFixed(1) + " " + y(values[index]).toFixed(1) +
      " L" + x(index + 1).toFixed(1) + " " + y(values[index + 1]).toFixed(1) + '" fill="none" stroke="#4f7cff" stroke-width="' +
      (boosted ? 4 : 2) + '"' + (boosted ? ' stroke-linecap="round"' : "") + "/>";
  }
  points.forEach((point, index) => {
    svg += '<circle cx="' + x(index) + '" cy="' + y(values[index]) + '" r="2.4" fill="#4f7cff"><title>' +
      esc(point.hour) + " · 消耗 " + money(point.cost) + " · " + num(point.orders) + " 单</title></circle>";
  });
  svg += "</svg>";
  return svg;
}

function bindAiBoostEvents(itemId) {
  const view = $("#boostView");
  if (!view) return;
  const toggle = view.querySelector("[data-ai-boost-toggle]");
  if (toggle) toggle.onclick = () => {
    state.aiBoostEditor = !state.aiBoostEditor;
    state.boostForm = state.boostForm || {};
    state.boostForm.ai = state.boostForm.ai || { date: todayStr(), start: 16, end: 20, note: "" };
    renderBoostView();
  };
  for (const input of view.querySelectorAll("[data-ai-boost-field]")) {
    input.onchange = () => {
      state.boostForm = state.boostForm || {};
      state.boostForm.ai = state.boostForm.ai || { date: todayStr(), start: 16, end: 20, note: "" };
      state.boostForm.ai[input.dataset.aiBoostField] = input.value;
    };
  }
  const save = view.querySelector("[data-ai-boost-save]");
  if (save) save.onclick = async () => {
    const form = (state.boostForm && state.boostForm.ai) || { date: todayStr(), start: 16, end: 20, note: "" };
    try {
      await api('/api/boosts/add', {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemId,
          advertiserId: state.aiBoostData ? state.aiBoostData.advertiserId : "",
          campaignId: state.aiBoostData ? state.aiBoostData.campaignId : "",
          date: form.date || todayStr(),
          startHour: Number(form.start),
          endHour: Number(form.end),
          note: form.note || "",
        }),
      });
      state.aiBoostEditor = false;
      await loadBoosts();
      renderBoostView();
    } catch (error) {
      alert("保存失败：" + error.message);
    }
  };
  for (const button of view.querySelectorAll("[data-boost-remove]")) {
    button.onclick = async () => {
      if (!window.confirm("删除这条加热记录？")) return;
      try {
        await api('/api/boosts/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: button.dataset.boostRemove }) });
        await loadBoosts();
        renderBoostView();
      } catch (error) {
        alert("删除失败：" + error.message);
      }
    };
  }
  const linkSave = view.querySelector("[data-ai-link-save]");
  if (linkSave) linkSave.onclick = async () => {
    const input = view.querySelector("[data-ai-link-field]");
    try {
      await api('/api/creative-link', {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, url: input ? input.value : "" }),
      });
      await loadBoosts();
      renderBoostView();
    } catch (error) {
      alert("链接保存失败：" + error.message);
    }
  };
}

async function renderExport() {
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  const yesterday = iso(new Date(today.getTime() - 86400000));
  if (!$('#expStart').value) $('#expStart').value = state.custom && state.custom.start ? state.custom.start : yesterday;
  if (!$('#expEnd').value) $('#expEnd').value = state.custom && state.custom.end ? state.custom.end : yesterday;
  $('#expRun').onclick = runExportNow;
  const status = await api('/api/export/status');
  if (status && status.running) {
    $('#expStatus').textContent = '正在导出…';
  }
  if (status && status.files && status.files.length) showExportFiles(status);
}

async function runExportNow() {
  const start = $('#expStart').value;
  const end = $('#expEnd').value;
  if (!start || !end) { alert('请选择开始和结束日期'); return; }
  if (start > end) { alert('开始日期不能晚于结束日期'); return; }
  $('#expStatus').innerHTML = '<span class="spinner"></span>导出中…';
  $('#expResult').innerHTML = '';
  $('#expRun').disabled = true;
  const startedAt = Date.now();
  const poll = setInterval(async () => {
    const status = await api('/api/export/status');
    if (status && status.running) {
      const done = status.progress || 0;
      const total = status.totalDays || 1;
      $('#expStatus').innerHTML = '<span class="spinner"></span>导出中… ' + done + '/' + total + ' 天' +
        (status.currentDate ? '（当前 ' + status.currentDate + '）' : '') + ' · 已用时 ' + Math.round((Date.now() - startedAt) / 1000) + ' 秒';
      return;
    }
    clearInterval(poll);
    $('#expRun').disabled = false;
    if (status && status.error) {
      $('#expStatus').textContent = '导出失败：' + status.error;
    } else {
      $('#expStatus').textContent = '完成，用时 ' + Math.round((Date.now() - startedAt) / 1000) + ' 秒';
    }
    if (status) showExportFiles(status);
  }, 3000);
  await api('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ start, end }) });
}

function showExportFiles(status) {
  const files = status.files || [];
  $('#expResult').innerHTML = files.length
    ? '<div class="muted" style="font-size:12px;margin-bottom:6px">已生成 ' + files.length + ' 个文件 · 保存在：' + esc(status.dir || '') +
        ' <button class="act" id="expCopyDir" style="padding:1px 8px;font-size:11px">复制路径</button></div>' +
      files.map((file) => '<div class="expFile"><span class="n" data-copy-path="' + esc(file.path) + '">' + esc(file.name) + '</span>' +
        '<span class="muted">' + Math.round(file.size / 1024) + ' KB</span>' +
        '<a class="dl" href="/api/export/download?name=' + encodeURIComponent(file.name) + '">下载</a></div>').join('')
    : '<div class="empty">暂无文件</div>';
  for (const node of document.querySelectorAll('[data-copy-path]')) {
    node.addEventListener('click', () => copyText(node.dataset.copyPath));
  const dirButton = $('#expCopyDir');
  if (dirButton) dirButton.addEventListener('click', () => copyText(status.dir || ''));
  }
}

/* ---------------- 诊断（素材赛马场 + SKU 作战室） ---------------- */
async function renderDiagnosis() {
  $('#diagKpis').innerHTML = '';
  $('#diagCreative').innerHTML = spinnerHtml('加载诊断数据…');
  $('#diagSku').innerHTML = '';
  try {
    const data = await api('/api/diagnosis?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
    if (data.loading) {
      $('#diagKpis').innerHTML = '';
      $('#diagCreative').innerHTML = '<div class="empty" style="padding:18px 0">诊断数据还没算过（这块待开发，口径未校准）。<br>' +
        '<span class="muted" style="font-size:11.5px">计算一次约 1~3 分钟，会占 TikTok 接口配额，所以改成手动触发；结果会在本地缓存 5 分钟。</span><br><br>' +
        '<button class="act primary" id="diagStart">仍要计算</button></div>';
      $('#diagSku').innerHTML = '';
      const startButton = $('#diagStart');
      if (startButton) {
        startButton.addEventListener('click', () => {
          $('#diagCreative').innerHTML = '<div class="loading">计算中…（约 1~3 分钟，算完自动显示）</div>';
          if (!state.diagTimer) {
            state.diagTimer = setInterval(async () => {
              if (state.tab !== 'diagnosis') { clearInterval(state.diagTimer); state.diagTimer = null; return; }
              const again = await api('/api/diagnosis?' + rangeQuery() + '&accounts=' + encodeURIComponent(accountQuery()));
              if (!again.loading) {
                clearInterval(state.diagTimer);
                state.diagTimer = null;
                renderDiagnosis();
              }
            }, 6000);
          }
        });
      }
      return;
    }
    const creative = data.creative || {};
    const sku = data.sku || {};
    $('#diagKpis').innerHTML = [
      ['待删素材', (creative.kill || []).length + ' 条'],
      ['素材浪费', money(creative.wasted || 0)],
      ['待止损 SKU', (sku.kill || []).length + ' 个'],
      ['SKU 浪费', money(sku.wasted || 0)],
    ].map(([key, value]) => '<div class="kpi"><div class="k">' + key + '</div><div class="v">' + value + '</div></div>').join('');

    const bucketBlock = (title, cls, list, empty, showAdvice) => {
      const rows = (list || []).slice(0, 8).map((row) => {
        if (row.itemId) {
          return '<div class="horseRow">' +
            '<span class="id" data-copy-item="' + esc(row.itemId) + '" title="点击复制作品ID">' + esc(String(row.itemId).slice(-8)) + '</span>' +
            '<span class="m">' + money(row.cost) + ' · ' + num(row.orders) + '单 · ROI ' + row.roi + '</span>' +
            '<button class="act" data-add-watch="' + esc(row.itemId) + '|' + esc(row.advertiserId) + '|' + esc(row.campaignId) + '">盯盘</button>' +
            '</div>';
        }
        return '<div class="horseRow">' +
          '<span>' + esc(row.sku || String(row.spu).slice(-6)) + '</span>' +
          '<span class="m">' + money(row.cost) + ' · ' + num(row.orders) + '单 · ROI ' + row.roi + (showAdvice ? ' · ' + esc(row.advice) : '') + '</span>' +
          '</div>';
      }).join('') || '<div class="empty" style="padding:10px 0">' + empty + '</div>';
      return '<div class="horse"><h4><span class="diagTag ' + cls + '">' + title + '</span><span>' + ((list || []).length) + ' 条</span></h4>' + rows + '</div>';
    };
    $('#diagCreative').innerHTML =
      bucketBlock('待删', 'kill', creative.kill, '没有该杀的素材 👍') +
      bucketBlock('观察', 'watch', creative.watch, '暂无') +
      bucketBlock('加热', 'scale', creative.scale, '暂无可加热素材');
    $('#diagSku').innerHTML = '<table><thead><tr><th>状态</th><th>建议</th><th>SKU</th><th>商品</th><th>广告组</th><th class="num">消耗</th><th class="num">订单</th><th class="num">ROI</th><th class="num">AOV</th></tr></thead><tbody>' +
      (sku.all ? [].concat(sku.kill || [], sku.fix || [], sku.scale || [], sku.watch || []).slice(0, 60).map((row) => {
        const tag = row.status === 'kill' ? 'kill' : row.status === 'fix' ? 'fix' : row.status === 'scale' ? 'scale' : 'watch';
        return '<tr><td><span class="diagTag ' + tag + '">' + (tag === 'kill' ? '止损' : tag === 'fix' ? '检查' : tag === 'scale' ? '扩量' : '观察') + '</span></td>' +
          '<td class="muted">' + esc(row.advice) + '</td><td>' + esc(row.sku || String(row.spu).slice(-6)) + '</td><td title="' + esc(row.name) + '">' + esc(row.name || '-') + '</td>' +
          '<td class="muted">' + esc(row.campaignName) + '</td><td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td>' +
          '<td class="num ' + roiClass(row.roi) + '">' + row.roi + '</td><td class="num">' + money(row.aov) + '</td></tr>';
      }).join('') : '<tr><td colspan="9" class="empty">当前区间没有数据</td></tr>') + '</tbody></table>';

    for (const button of document.querySelectorAll('[data-add-watch]')) {
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        const [itemId, advertiserId, campaignId] = button.dataset.addWatch.split('|');
        openAddModule({ advertiserId, campaignId, itemId });
      });
    }
  } catch (error) {
    $('#diagCreative').innerHTML = '<div class="empty">加载失败：' + esc(error.message) + '</div>';
  }
}

/* ---------------- 告警 / 设置 ---------------- */
async function renderAlerts() {
  const data = await api('/api/alerts');
  $('#alertBadge').textContent = data.active.length ? '(' + data.active.length + ')' : '';
  const badge2 = $('#alertBadge2');
  if (badge2) badge2.textContent = data.active.length ? '(' + data.active.length + ')' : '';
  $('#scanInfo').textContent = data.lastScanAt ? '上次扫描 ' + new Date(data.lastScanAt).toLocaleString('zh-CN') : '尚未扫描';
  const rowHtml = (row) => '<tr><td><span class="pill ' + esc(row.level) + '">' + (row.level === 'critical' ? '严重' : '警告') + '</span></td><td>' + esc(row.store) + '</td><td>' +
    (row.scope === 'creative' ? '素材' : '系列') + '</td><td title="' + esc(row.targetName) + '">' + esc(row.targetName) + '</td><td title="' + esc(row.message) + '">' + esc(row.message) +
    '</td><td class="num">' + money(row.cost) + '</td><td class="num">' + num(row.orders) + '</td></tr>';
  const head = '<thead><tr><th>级别</th><th>店铺</th><th>类型</th><th>对象</th><th>说明</th><th class="num">消耗</th><th class="num">订单</th></tr></thead>';
  $('#activeAlerts').innerHTML = data.active.length ? '<table>' + head + '<tbody>' + data.active.map(rowHtml).join('') + '</tbody></table>' : '<div class="empty">当前没有异常</div>';
  $('#historyAlerts').innerHTML = data.history.length ? '<table>' + head + '<tbody>' + data.history.slice(0, 50).map(rowHtml).join('') + '</tbody></table>' : '<div class="empty">暂无历史</div>';
}
/** 代理不可用时在顶部提示（面板能打开但拉不到数据就是这个原因） */
async function refreshProxyBanner() {
  const node = $('#proxyBanner');
  if (!node) return;
  try {
    const data = await api('/api/settings');
    if (data.authorized === false) {
      node.hidden = false;
      const expired = data.tokenExpiresAt ? ('（令牌 ' + new Date(data.tokenExpiresAt).toLocaleString('zh-CN') + ' 已过期）') : '';
      node.innerHTML = '<b>还没连上 TikTok 广告后台：授权已失效</b>　TikTok 的刷新令牌过期后必须重新授权一次' + expired +
        '　<button class="act" id="authRelogin" style="margin-left:6px">重新授权</button>';
      const button = $('#authRelogin');
      if (button) button.onclick = async () => {
        button.textContent = '生成授权链接…';
        try {
          const result = await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          if (result && result.url) {
            window.open(result.url, '_blank');
            button.textContent = '已打开浏览器，请点 Authorize';
            node.insertAdjacentHTML('beforeend', '<div style="margin-top:6px;font-size:11.5px;word-break:break-all">如果浏览器没反应，手动打开：' + esc(result.url) + '</div>');
          } else {
            button.textContent = '重新授权';
            alert('生成授权链接失败：' + ((result && result.error) || '未知原因'));
          }
        } catch (error) {
          button.textContent = '重新授权';
          alert('生成授权链接失败：' + error.message);
        }
      };
    } else if (data.proxyOk === false) {
      node.hidden = false;
      node.innerHTML = '<b>连不上 TikTok：没有可用代理</b>　' + esc(data.proxyHint || '请先启动 Clash / v2rayN 等代理客户端') +
        '　检测到的代理：' + esc(String(data.proxy || '未配置')) +
        '　<button class="act" id="proxyRecheck" style="margin-left:6px">重新检测</button>';
      const recheck = $('#proxyRecheck');
      if (recheck) recheck.onclick = async () => {
        recheck.textContent = '检测中…';
        await refreshProxyBanner();
      };
    } else {
      node.hidden = true;
      node.innerHTML = '';
    }
  } catch { /* 状态接口失败不影响页面 */ }
}

async function renderSettings() {
  const data = await api('/api/settings');
  state.watchAll = data.watchAll !== false;
  state.watchAccounts = data.watchAccounts || [];
  $('#s-days').value = data.rules.windowDays;
  $('#s-spend').value = data.rules.spendThreshold;
  $('#s-roi').value = data.rules.roiTarget;
  $('#s-ratio').value = data.rules.roiRatio;
  $('#s-interval').value = data.monitorIntervalMinutes;
  $('#s-feishu').value = data.feishuWebhook || '';
  $('#s-creative-spend').value = data.creativeSpendThreshold || 5;
  $('#s-speed').value = data.boardSpeedThreshold || 40;
  $('#s-stall').value = data.boardStallMinutes || 120;
  $('#w-all').setAttribute('aria-pressed', String(state.watchAll));
  $('#w-sel').setAttribute('aria-pressed', String(!state.watchAll));
  const names = state.watchAccounts.map((id) => (state.accounts.find((a) => a.advertiserId === id) || {}).storeName || String(id).slice(-6));
  $('#watchInfo').textContent = state.watchAll ? '（当前：全部账户）' : '（当前：' + (names.join('、') || '未选') + '）';
}
async function saveSettings() {
  const body = {
    rules: { windowDays: +$('#s-days').value, spendThreshold: +$('#s-spend').value, roiTarget: +$('#s-roi').value, roiRatio: +$('#s-ratio').value },
    monitorIntervalMinutes: +$('#s-interval').value,
    feishuWebhook: $('#s-feishu').value.trim(),
    creativeSpendThreshold: +$('#s-creative-spend').value,
    boardSpeedThreshold: +$('#s-speed').value,
    boardStallMinutes: +$('#s-stall').value,
    watchAll: state.watchAll !== false,
    watchAccounts: state.watchAll === false
      ? (state.selected.size ? Array.from(state.selected) : state.watchAccounts)
      : [],
  };
  const saved = await api('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  state.watchAll = saved.watchAll !== false;
  state.watchAccounts = saved.watchAccounts || [];
  $('#saveInfo').textContent = '已保存';
  renderSettings();
  setTimeout(() => { $('#saveInfo').textContent = ''; }, 2500);
}

/* ---------------- 路由 ---------------- */
const TITLES = { adsauth: '认证中心', desk: '展示台', watch: '盯盘', campaigns: '广告组', skusales: 'SKU 销售', ai: 'AI 监控投放', export: '数据导出', videos: '素材数据', products: '商品信息', shopdata: '店铺概览', orders: '订单展示', realtime: '实时数据', returns: '售后管理', profit: '利润看板', video: '定时发布', cs: '客服工作台', diagnosis: '诊断', alerts: '告警', settings: '设置' };
async function render() {
  const tab = state.tab;
  try { localStorage.setItem('tiktok-ads-tab', tab); } catch { /* ignore */ }
  $('#pageTitle').textContent = TITLES[tab];
  if (tab === 'adsauth') $('#pageSub').textContent = '授权状态 / 全部广告户 / 商务中心';
  if (tab === 'watch') $('#pageSub').textContent = '模块化盯盘看板';
  if (tab === 'campaigns' || tab === 'desk' || tab === 'diagnosis') {
    $('#pageSub').textContent = state.custom && state.custom.start && state.custom.end
      ? state.custom.start + ' ~ ' + state.custom.end
      : (state.selected.size === 0 ? '全部账户合并' : state.selected.size === 1 ? '单账户' : state.selected.size + ' 个账户分开对比');
  }
  if (tab === 'shopdata') $('#pageSub').textContent = '店铺商品 / 结算（TikTok Shop Open API）';
  if (tab === 'orders') $('#pageSub').textContent = '按 日 / 周 / 月 / 年 / 自定义 查看订单情况';
  if (tab === 'realtime') $('#pageSub').textContent = '今日出单（全量）· 可切换时区 / 货币 / 排除订单类型';
  if (tab === 'video') $('#pageSub').textContent = '到点自动发布（本机调度）';
  if (tab === 'cs') $('#pageSub').textContent = '客服会话与 AI 草稿';
  if (tab === 'videos') $('#pageSub').textContent = '粘贴视频链接即可盯播放/点赞/评论 + GMV Max 消耗';
  if (tab === 'returns') $('#pageSub').textContent = '退换货 / 仅退款 申请记录（TikTok Shop Open API）';
  if (tab === 'profit') $('#pageSub').textContent = 'SKU × 天 完整 P&L（来自公司日报表）';
  const boardOnly = tab === 'watch';
  const shopTab = tab === 'shopdata' || tab === 'cs' || tab === 'video' || tab === 'adsauth' || tab === 'orders' || tab === 'realtime' || tab === 'videos' || tab === 'returns' || tab === 'profit';
  const filterBar = $('#filterBar');
  if (filterBar) {
    filterBar.style.display = shopTab ? 'none' : '';
    if (!shopTab) {
      filterBar.classList.toggle('faded', boardOnly);
      $('#filterHint').textContent = boardOnly ? '盯盘为实时数据，不受上面筛选影响' : '';
    }
  }
  for (const el of document.querySelectorAll('nav button')) el.setAttribute('aria-current', String(el.dataset.tab === tab));
  for (const name of ['adsauth', 'desk', 'watch', 'campaigns', 'skusales', 'ai', 'export', 'videos', 'products', 'shopdata', 'orders', 'realtime', 'returns', 'profit', 'video', 'cs', 'diagnosis', 'alerts', 'settings']) $('#tab-' + name).hidden = name !== tab;
  if (tab !== 'realtime' && typeof stopRealtimePoll === 'function') stopRealtimePoll();
  if (tab !== 'cs' && typeof stopCsPoll === 'function') stopCsPoll();
  if (tab !== 'videos' && typeof stopVideoTimer === 'function') stopVideoTimer();
  window.scrollTo({ top: 0, behavior: 'instant' });
  try {
    if (tab === 'desk') await renderDesk();
    if (tab === 'watch') await renderWatch();
    if (tab === 'ai') await renderAI();
    if (tab === 'export') await renderExport();
    if (tab === 'products') await renderProducts();
    if (tab === 'diagnosis') await renderDiagnosis();
    if (tab === 'campaigns') await renderCampaigns();
    if (tab === 'skusales') await renderSkuSales();
    if (tab === 'adsauth') { await renderAuthCenter(); await renderAdsAuth(); }
    if (tab === 'shopdata') await renderShopData();
    if (tab === 'orders') await renderOrders();
    if (tab === 'realtime') await renderRealtime();
    if (tab === 'cs') await renderCs();
    if (tab === 'returns') await renderReturns();
    if (tab === 'profit') await renderProfit();
    if (tab === 'videos') { await renderVideos(); startVideoTimer(); }
    if (tab === 'video') await renderVideoTab();
    if (tab === 'alerts') await renderAlerts();
    if (tab === 'settings') await renderSettings();
  } catch (error) {
    console.error(error);
  }
}
for (const el of document.querySelectorAll('button[data-group-toggle]')) {
  el.addEventListener('click', () => {
    const group = el.closest('.navGroup');
    if (!group) return;
    group.classList.toggle('collapsed');
    try {
      const collapsed = [...document.querySelectorAll('.navGroup')].filter((node) => node.classList.contains('collapsed')).map((node) => node.dataset.group);
      localStorage.setItem('tiktok-ads-nav-collapsed', JSON.stringify(collapsed));
    } catch { /* ignore */ }
  });
}
try {
  const saved = JSON.parse(localStorage.getItem('tiktok-ads-nav-collapsed') || '[]');
  for (const name of saved) {
    const group = document.querySelector('.navGroup[data-group="' + name + '"]');
    if (group) group.classList.add('collapsed');
  }
} catch { /* ignore */ }

for (const el of document.querySelectorAll('nav button[data-tab]')) el.addEventListener('click', () => { state.tab = el.dataset.tab; render(); });
document.getElementById('orderRefresh')?.addEventListener('click', () => { void renderOrders(); });
document.getElementById('orderImportBtn')?.addEventListener('click', () => { document.getElementById('orderImportFile')?.click(); });
document.getElementById('orderImportFile')?.addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const hint = document.getElementById('orderHint') || document.getElementById('orderMeta');
  try {
    if (hint) hint.textContent = '解析导入中…';
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.readAsDataURL(file);
    });
    const result = await api('/api/orders/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base64, fileName: file.name }) });
    if (result.ok === false) { alert('导入失败：' + (result.error || '未知错误')); return; }
    alert('导入完成：\n共 ' + result.total + ' 行\n达人订单 ' + result.affiliate + ' 单\n广告订单 ' + result.ad + ' 单\n匹配到本地订单 ' + result.matched + ' 单\n\n识别到的列：订单ID=' + (result.columns?.orderId || '-') + '，佣金列=' + ((result.columns?.affiliate || []).join('/') || '-'));
    await renderOrders();
    if (state.tab === 'realtime') await renderRealtime({ silent: true });
  } catch (error) {
    alert('导入失败：' + error.message);
  } finally {
    event.target.value = '';
  }
});
document.getElementById('orderFinanceSync')?.addEventListener('click', async () => {
  const btn = document.getElementById('orderFinanceSync');
  if (btn) { btn.disabled = true; btn.textContent = '解析中…'; }
  try {
    const result = await api('/api/finance/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ maxStatements: 30 }) });
    alert('解析完成：扫描 ' + result.scanned + ' 单，标记 ' + result.changed + ' 单（' + result.statements + ' 个结算单）');
    if (state.tab === 'realtime') await renderRealtime({ silent: true });
  } catch (error) {
    alert('解析失败：' + error.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '同步达人/广告标记'; }
  }
});
document.getElementById('orderSync')?.addEventListener('click', async () => {
  const btn = document.getElementById('orderSync');
  if (btn) { btn.disabled = true; btn.textContent = '同步中…（约1分钟）'; }
  try {
    const result = await api('/api/orders/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: 30 }) });
    alert('同步完成：' + result.synced + ' 单（官方 ' + result.total + ' 单）');
    await renderOrders();
  } catch (error) {
    alert('同步失败：' + error.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '同步订单'; }
  }
});
document.getElementById('orderApplyCustom')?.addEventListener('click', () => {
  const from = $('#orderFrom').value, to = $('#orderTo').value;
  if (!from || !to) { alert('请选择开始和结束日期'); return; }
  state.orderCustom = { fromMs: new Date(from + 'T00:00:00').getTime(), toMs: new Date(to + 'T23:59:59').getTime() };
  void renderOrders();
});
for (const chip of document.querySelectorAll('#orderGranularity .chip')) {
  chip.addEventListener('click', () => {
    state.orderGranularity = chip.dataset.granularity;
    $('#orderCustomRange').hidden = chip.dataset.granularity !== 'custom';
    for (const c of document.querySelectorAll('#orderGranularity .chip')) c.setAttribute('aria-pressed', String(c === chip));
    void renderOrders();
  });
}
for (const chip of document.querySelectorAll('#orderStatusTabs .chip')) {
  chip.addEventListener('click', () => {
    state.orderStatus = chip.dataset.status;
    for (const c of document.querySelectorAll('#orderStatusTabs .chip')) c.setAttribute('aria-pressed', String(c === chip));
    void renderOrders();
  });
}
document.getElementById('rtRefresh')?.addEventListener('click', () => { void renderRealtime(); });
document.getElementById('rtCurrency')?.addEventListener('change', (event) => { state.rtCurrency = event.target.value; void renderRealtime(); });
document.getElementById('rtTz')?.addEventListener('change', (event) => { state.rtTz = event.target.value; void renderRealtime(); });
/** 按所选时区算「今天 - N 天」的日期字符串 */
function rtShiftDate(days, tz) {
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const parts = todayStr.split('-').map(Number);
  const base = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  base.setUTCDate(base.getUTCDate() - days);
  return base.toISOString().slice(0, 10);
}
function rtSyncCompareChips() {
  const input = document.getElementById('rtCompareDate');
  const tz = state.rtTz;
  const current = input ? input.value : '';
  for (const button of document.querySelectorAll('[data-rt-metric]')) {
  button.addEventListener('click', () => {
    state.rtTrendMetric = button.dataset.rtMetric === 'count' ? 'count' : 'amount';
    for (const other of document.querySelectorAll('[data-rt-metric]')) other.classList.toggle('on', other === button);
    void renderRealtime({ silent: true });
  });
}
for (const button of document.querySelectorAll('[data-rt-mode]')) {
  button.addEventListener('click', () => {
    state.rtTrendMode = button.dataset.rtMode === 'cum' ? 'cum' : 'hour';
    for (const other of document.querySelectorAll('[data-rt-mode]')) other.classList.toggle('on', other === button);
    void renderRealtime({ silent: true });
  });
}
for (const chip of document.querySelectorAll('.rt-cmp-chip[data-cmp-days]')) {
    const days = Number(chip.dataset.cmpDays);
    chip.classList.toggle('on', current === rtShiftDate(days, tz));
  }
}
for (const button of document.querySelectorAll('[data-rt-metric]')) {
  button.addEventListener('click', () => {
    state.rtTrendMetric = button.dataset.rtMetric === 'count' ? 'count' : 'amount';
    for (const other of document.querySelectorAll('[data-rt-metric]')) other.classList.toggle('on', other === button);
    void renderRealtime({ silent: true });
  });
}
for (const button of document.querySelectorAll('[data-rt-mode]')) {
  button.addEventListener('click', () => {
    state.rtTrendMode = button.dataset.rtMode === 'cum' ? 'cum' : 'hour';
    for (const other of document.querySelectorAll('[data-rt-mode]')) other.classList.toggle('on', other === button);
    void renderRealtime({ silent: true });
  });
}
for (const chip of document.querySelectorAll('.rt-cmp-chip[data-cmp-days]')) {
  chip.addEventListener('click', () => {
    const input = document.getElementById('rtCompareDate');
    if (input) input.value = rtShiftDate(Number(chip.dataset.cmpDays), state.rtTz);
    rtSyncCompareChips();
    void renderRealtime({ silent: true });
  });
}
document.getElementById('rtCompareDate')?.addEventListener('change', () => { rtSyncCompareChips(); void renderRealtime({ silent: true }); });
document.getElementById('rtFeedDate')?.addEventListener('change', () => { void renderRealtime({ silent: true }); });
document.getElementById('creatorDetailClose')?.addEventListener('click', () => {
  document.getElementById('creatorDetailModal')?.classList.remove('on');
});
document.getElementById('rtGoImportFromBoard')?.addEventListener('click', () => {
  document.getElementById('rtGoImport')?.click();
});
document.getElementById('rtSyncAffiliate')?.addEventListener('click', async () => {
  const button = document.getElementById('rtSyncAffiliate');
  if (button) { button.disabled = true; button.textContent = '同步中…'; }
  try {
    const data = await api('/api/affiliate/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: 30 }) });
    if (!data.ok) throw new Error(data.error || '同步失败');
    alert('联盟订单扫描 ' + (data.scanned || 0) + ' 条\n写入达人名 ' + (data.applied || 0) + ' 单');
    await renderRealtime({ silent: true });
  } catch (error) {
    const message = String(error.message || error);
    alert('同步失败：' + message + (/105005|auth pkg|Access denied/i.test(message)
      ? '\n\n原因：应用还没开通联盟权限。\n去 Partner Center → 应用和服务 → 管理权限范围，\n搜索 affiliate，打开「Read Seller Affiliate Collaboration」，\n保存后重新授权一次店铺（认证中心 → 生成授权链接）。'
      : ''));
  } finally {
    if (button) { button.disabled = false; button.textContent = '同步联盟订单'; }
  }
});
document.getElementById('rtDeadlineRefresh')?.addEventListener('click', () => { void renderDeadlines(); });
document.getElementById('rtGoSellerLogin')?.addEventListener('click', async () => {
  try {
    await api('/api/seller/login-window', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    alert('已打开浏览器窗口。\n\n请在弹出的 Chrome 里登录 TikTok 卖家中心，登录成功后关掉窗口，回来点「抓取后台达人名」。');
  } catch (error) {
    alert('打开登录窗口失败：' + String(error.message || error));
  }
});
document.getElementById('rtGoScrapeCreators')?.addEventListener('click', async () => {
  const button = document.getElementById('rtGoScrapeCreators');
  if (button) { button.disabled = true; button.textContent = '抓取中（约 1 分钟）…'; }
  try {
    const data = await api('/api/orders/scrape-creators', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!data.ok) throw new Error(data.error || '抓取失败');
    alert('抓取完成\n\n拦截 ' + (data.capturedResponses || 0) + ' 个接口响应\n解析 ' + (data.items || []).length + ' 单\n写入达人名 ' + (data.creators || 0) + ' 单\n写入来源 ' + (data.contentTypes || 0) + ' 单');
    await renderRealtime({ silent: true });
  } catch (error) {
    alert('抓取失败：' + String(error.message || error) + '\n\n订单页需要卖家中心登录态：先去「售后管理」点「登录卖家中心」登录一次。');
  } finally {
    if (button) { button.disabled = false; button.textContent = '抓取后台达人名'; }
  }
});
for (const chip of document.querySelectorAll('[data-spend-range]')) {
  chip.addEventListener('click', () => {
    spendRange = chip.dataset.spendRange === 'day' ? 'day' : 'hour';
    for (const other of document.querySelectorAll('[data-spend-range]')) {
      other.classList.toggle('on', other === chip);
    }
    void renderSpendChart();
  });
}
document.getElementById('videoAddBtn')?.addEventListener('click', async () => {
  const button = document.getElementById('videoAddBtn');
  const input = document.getElementById('videoUrlInput');
  if (!input || !input.value.trim()) { alert('先粘贴 TikTok 视频链接'); return; }
  if (button) { button.disabled = true; button.textContent = '添加中…'; }
  try {
    await addVideoFromInput();
  } finally {
    if (button) { button.disabled = false; button.textContent = '添加监控'; }
  }
});
document.getElementById('rtnImport')?.addEventListener('click', () => {
  document.getElementById('rtnImportFile')?.click();
});
document.getElementById('rtnImportFile')?.addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const button = document.getElementById('rtnImport');
  if (button) { button.disabled = true; button.textContent = '解析中…'; }
  rtnSetLive('syncing', '导入中…');
  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.readAsDataURL(file);
    });
    const data = await api('/api/returns/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64, fileName: file.name }),
    });
    if (!data.ok) throw new Error(data.error || '导入失败');
    const cols = data.columns || {};
    const colNames = [];
    if (cols.note >= 0) colNames.push('客户备注');
    if (cols.image >= 0) colNames.push('凭证图片');
    alert('导入完成\n\n解析 ' + data.total + ' 行\n带备注 ' + data.withNote + ' 行，带图片 ' + data.withImage + ' 行\n' +
      '写入备注 ' + data.noteApplied + ' 条，写入图片 ' + data.imageApplied + ' 条' +
      (colNames.length ? '\n识别到的列：' + colNames.join(' / ') : '\n⚠ 没识别到备注/图片列') +
      (data.unmatchedCount ? '\n未匹配 ' + data.unmatchedCount + ' 行（本地没有这些售后单，已补建）' : ''));
    await renderReturns({ silent: true });
  } catch (error) {
    alert('导入失败：' + String(error.message || error));
  } finally {
    if (button) { button.disabled = false; button.textContent = '导入后台导出表'; }
    event.target.value = '';
    rtnSetLive('ok', '已同步');
  }
});
document.getElementById('pfScan')?.addEventListener('click', async () => {
  const button = document.getElementById('pfScan');
  if (button) { button.disabled = true; button.textContent = '导入中…'; }
  pfSetLive('syncing', '导入中…');
  try {
    const data = await api('/api/profit/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto: true }),
    });
    if (!data.ok) throw new Error(data.error || '导入失败');
    const lines = (data.results || []).map((item) => '  ' + (item.file || '') + ' → ' + (item.ok ? (item.written + ' 行 / ' + (item.days || []).length + ' 天') : ('失败：' + item.error)));
    alert('扫描目录：' + data.dir + '\n\n' + lines.join('\n'));
    await renderProfit({ silent: true });
  } catch (error) {
    alert('导入失败：' + String(error.message || error));
  } finally {
    if (button) { button.disabled = false; button.textContent = '扫描日报并导入'; }
  }
});
document.getElementById('pfRefresh')?.addEventListener('click', () => { void renderProfit(); });
document.getElementById('rtnExport')?.addEventListener('click', () => {
  const query = '/api/returns/export?status=' + encodeURIComponent(returnsState.status || '') +
    '&search=' + encodeURIComponent(returnsState.search || '');
  window.open(query, '_blank', 'noopener');
});
document.getElementById('rtnSellerLogin')?.addEventListener('click', async () => {
  try {
    await api('/api/seller/login-window', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    alert('已打开浏览器窗口。\n\n请在弹出的 Chrome 里登录 TikTok 卖家中心（seller-uk.tiktok.com），\n登录成功后关掉那个窗口，回来点「抓取凭证图片」。');
  } catch (error) {
    alert('打开登录窗口失败：' + String(error.message || error));
  }
});
document.getElementById('rtnSellerScrape')?.addEventListener('click', async () => {
  const button = document.getElementById('rtnSellerScrape');
  if (button) { button.disabled = true; button.textContent = '抓取中（约 40 秒）…'; }
  rtnSetLive('syncing', '抓取凭证中…');
  try {
    const data = await api('/api/seller/scrape-returns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    if (!data.ok) throw new Error(data.error || '抓取失败');
    alert('抓取完成：\n拦截 ' + data.capturedResponses + ' 个接口响应\n解析出 ' + data.items.length + ' 个订单的凭证\n写入 ' + data.saved + ' 条售后记录');
    await renderReturns({ silent: true });
  } catch (error) {
    alert('抓取失败：' + String(error.message || error) + '\n\n如果是首次使用，先点「登录卖家中心」。');
  } finally {
    if (button) { button.disabled = false; button.textContent = '抓取凭证图片'; }
    rtnSetLive('ok', '已同步');
  }
});
document.addEventListener('click', (event) => {
  const target = event.target;
  if (target && target.getAttribute && target.getAttribute('data-evidence')) {
    window.open(target.getAttribute('data-evidence'), '_blank', 'noopener');
  }
});
document.getElementById('rtnSync')?.addEventListener('click', async () => {
  const button = document.getElementById('rtnSync');
  if (button) { button.disabled = true; button.textContent = '同步中…'; }
  rtnSetLive('syncing', '同步中…');
  try {
    await api('/api/returns/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: 60 }) });
    await renderReturns({ silent: true });
  } catch (error) {
    alert('同步失败：' + String(error.message || error));
  } finally {
    if (button) { button.disabled = false; button.textContent = '同步售后数据'; }
  }
});
document.addEventListener('click', async (event) => {
  const target = event.target;
  if (!target || !target.getAttribute) return;
  const noteId = target.getAttribute('data-copy-note');
  const fullId = target.getAttribute('data-copy-full');
  if (!noteId && !fullId) return;
  const list = (returnsState.cache && returnsState.cache.returns) || [];
  const item = list.find((row) => row.returnId === (noteId || fullId));
  if (!item) return;
  const text = noteId ? String(item.customerNote || '') : rtnBuildFullText(item);
  const ok = await rtnCopyText(text);
  const original = target.textContent;
  target.textContent = ok ? '已复制' : '复制失败';
  setTimeout(() => { target.textContent = original; }, 1200);
});
document.getElementById('rtnSearch')?.addEventListener('change', (event) => {
  returnsState.search = String(event.target.value || '').trim();
  void renderReturns({ silent: true });
});
document.getElementById('videoRefreshAll')?.addEventListener('click', async () => {
  const button = document.getElementById('videoRefreshAll');
  if (button) { button.disabled = true; button.textContent = '刷新中…'; }
  try {
    const result = await api('/api/videos/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    await renderVideos({ silent: true });
    if (result.failed) alert('有 ' + result.failed + ' 个素材抓取失败（可能是代理或链接问题）');
  } finally {
    if (button) { button.disabled = false; button.textContent = '立即刷新'; }
  }
});
document.getElementById('videoGroupAdd')?.addEventListener('click', async () => {
  const input = document.getElementById('videoGroupName');
  const name = String((input && input.value) || '').trim();
  if (!name) { alert('先填分组名称'); return; }
  try {
    const data = await api('/api/videos/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name }),
    });
    if (!data.ok) throw new Error(data.error || '创建失败');
    if (input) input.value = '';
    // 保持在「全部」视图，方便把视频分到新分组（切到空分组会看不到卡片）
    videoState.activeGroup = 'all';
    await renderVideos({ silent: true });
    alert('分组「' + data.group.name + '」已创建。\n在每张素材卡片下方的下拉框里就能把视频分到这个组。');
  } catch (error) {
    alert('创建分组失败：' + String(error.message || error));
  }
});
document.getElementById('videoSort')?.addEventListener('change', (event) => {
  videoState.sort = event.target.value || 'plays';
  if (videoState.cache) {
    videoRenderGrid(videoState.cache);
    videoRenderDeltaChart(videoState.cache);
  }
});
document.getElementById('videoAutoRefresh')?.addEventListener('change', () => { startVideoTimer(); });
document.getElementById('videoModalX')?.addEventListener('click', () => closeVideoModal());
document.getElementById('commentsModalX')?.addEventListener('click', () => closeCommentsModal());
document.addEventListener('click', (event) => {
  const target = event.target;
  if (target && target.getAttribute && target.getAttribute('data-trans-id')) {
    void translateComment(target.getAttribute('data-trans-id'));
  }
});
document.getElementById('creatorScrapeBtn')?.addEventListener('click', () => { void scrapeCreatorFromInput(); });
document.getElementById('creatorModalX')?.addEventListener('click', () => closeCreatorModal());
document.getElementById('creatorModal')?.addEventListener('click', (event) => {
  if (event.target && event.target.id === 'creatorModal') closeCreatorModal();
});
document.getElementById('creatorImportAll')?.addEventListener('click', () => { void importCreatorItems(false); });
document.getElementById('creatorImportSelected')?.addEventListener('click', () => { void importCreatorItems(true); });
document.getElementById('commentsModal')?.addEventListener('click', (event) => {
  if (event.target && event.target.id === 'commentsModal') closeCommentsModal();
});
document.getElementById('commentsMore')?.addEventListener('click', () => { void loadCommentsPage(false); });
document.addEventListener('click', (event) => {
  const target = event.target;
  const opener = target && target.closest ? target.closest('[data-open-comments]') : null;
  if (opener && videoState.selectedId) openCommentsModal(videoState.selectedId);
});
document.getElementById('videoModal')?.addEventListener('click', (event) => {
  if (event.target && event.target.id === 'videoModal') closeVideoModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeVideoModal();
});
for (const chip of document.querySelectorAll('[data-video-range]')) {
  chip.addEventListener('click', async () => {
    videoState.range = chip.dataset.videoRange || 'today';
    for (const other of document.querySelectorAll('[data-video-range]')) {
      other.classList.toggle('on', other === chip);
    }
    await refreshVideoRangeInModal();
  });
}
for (const chip of document.querySelectorAll('[data-video-grain]')) {
  chip.addEventListener('click', async () => {
    videoState.granularity = chip.dataset.videoGrain === 'day' ? 'day' : 'hour';
    for (const other of document.querySelectorAll('[data-video-grain]')) {
      other.classList.toggle('on', other === chip);
    }
    // 按天看时，单日没有意义，自动放宽到近 7 天
    if (videoState.granularity === 'day' && (videoState.range === 'today' || videoState.range === 'yesterday')) {
      videoState.range = '7d';
      for (const other of document.querySelectorAll('[data-video-range]')) {
        other.classList.toggle('on', other.dataset.videoRange === '7d');
      }
    }
    await refreshVideoRangeInModal();
  });
}
document.getElementById('videoBackToHour')?.addEventListener('click', async () => {
  const back = document.getElementById('videoBackToHour');
  if (back) back.hidden = true;
  await refreshVideoRangeInModal();
});
document.getElementById('videoModalGroupSelect')?.addEventListener('change', async (event) => {
  const videoId = videoState.selectedId;
  if (!videoId) return;
  const groupId = Number(event.target.value) || 0;
  try {
    await api('/api/videos/group-assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId, groupId }),
    });
    await renderVideos({ silent: true });
  } catch (error) {
    alert('分组失败：' + String(error.message || error));
  }
});
document.getElementById('videoModalDownload')?.addEventListener('click', () => { void downloadVideoAction(videoState.selectedId); });
document.getElementById('videoModalOpen')?.addEventListener('click', () => {
  const video = ((videoState.cache && videoState.cache.videos) || []).find((item) => item.videoId === videoState.selectedId);
  if (video) window.open(video.url, '_blank', 'noopener');
});
document.getElementById('videoModalRemove')?.addEventListener('click', () => { void removeVideoAction(videoState.selectedId); });
document.addEventListener('click', (event) => {
  const target = event.target;
  if (target && target.hasAttribute && target.hasAttribute('data-vmodal-download')) {
    void downloadVideoAction(videoState.selectedId);
  }
});
document.getElementById('csRefresh')?.addEventListener('click', () => { void renderCs(); });
document.getElementById('csLoadMore')?.addEventListener('click', () => { if (state.csConvToken) void renderCs({ silent: true, loadMore: true }); });
document.getElementById('csInterval')?.addEventListener('change', (event) => { state.csInterval = Number(event.target.value) || 0; csStartPoll(); void renderCs({ silent: true }); });
document.getElementById('csOnlyUnread')?.addEventListener('change', () => { if (state.csConversationsSummary) csRenderList(state.csConversationsSummary); });
document.getElementById('rtGoImport')?.addEventListener('click', () => { state.tab = 'orders'; void render(); setTimeout(() => { document.getElementById('orderImportBtn')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 600); });
document.getElementById('rtInterval')?.addEventListener('change', (event) => {
  state.rtInterval = Number(event.target.value) || 0;
  startRealtimePoll();
  void renderRealtime({ silent: true });
});
for (const input of document.querySelectorAll('#rtFilters input[data-rt-filter]')) {
  input.addEventListener('change', () => {
    state.rtFilters = {
      normal: document.querySelector('[data-rt-filter=normal]').checked,
      sample: document.querySelector('[data-rt-filter=sample]').checked,
      cancelled: document.querySelector('[data-rt-filter=cancelled]').checked,
      ad: document.querySelector('[data-rt-filter=ad]').checked,
      affiliate: document.querySelector('[data-rt-filter=affiliate]').checked,
    };
    void renderRealtime();
  });
}
(function initOrderDates() {
  const from = document.getElementById('orderFrom'), to = document.getElementById('orderTo');
  if (!from || !to) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  from.value = iso(new Date(now.getTime() - 29 * 86400000));
  to.value = iso(now);
})();
document.getElementById('adsAuthRefresh')?.addEventListener('click', () => { void renderAdsAuth(); });
document.getElementById('authCenterRefresh')?.addEventListener('click', () => { void renderAuthCenter(); });
document.getElementById('authAdsLogin')?.addEventListener('click', async () => {
  await startAdsLogin();
});
document.getElementById('authAdsLogout')?.addEventListener('click', async () => {
  if (!confirm('退出当前广告账号？\n\n会清除本机保存的 TikTok 广告授权令牌，之后可以换另一个账号重新授权。')) return;
  try {
    const result = await api('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!result.ok) throw new Error(result.error || '退出失败');
    alert('已退出当前广告账号。\n\n点「去授权」用另一个 TikTok 账号登录授权。\n如果授权页仍显示旧账号，请先在浏览器里退出 TikTok 再试。');
    await renderAuthCenter();
    await renderAdsAuth();
  } catch (error) {
    alert('退出失败：' + String(error.message || error));
  }
});
document.getElementById('authAdsRelogin2')?.addEventListener('click', async () => {
  await startAdsLogin();
});
document.getElementById('authShopSave')?.addEventListener('click', async () => {
  const appKey = String(($('#authShopAppKey') || {}).value || '').trim();
  const appSecret = String(($('#authShopAppSecret') || {}).value || '').trim();
  const serviceId = String(($('#authShopServiceId') || {}).value || '').trim();
  if (!appKey || !appSecret) { alert('app_key 和 app_secret 都要填'); return; }
  try {
    const result = await api('/api/shop/app-config', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appKey, appSecret, serviceId }),
    });
    if (!result.ok) throw new Error(result.error || '保存失败');
    if ($('#authShopAppSecret')) $('#authShopAppSecret').value = '';
    alert('应用配置已保存到本机。\n\n下一步点「生成授权链接」。');
    await renderAuthCenter();
  } catch (error) {
    alert('保存失败：' + String(error.message || error));
  }
});
document.getElementById('authShopAuthorize')?.addEventListener('click', async () => {
  const button = document.getElementById('authShopAuthorize');
  if (button) { button.disabled = true; button.textContent = '生成中…'; }
  try {
    const result = await api('/api/shop/authorize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!result.ok) throw new Error(result.error || '生成失败');
    window.open(result.url, '_blank', 'noopener');
    alert('已打开商家授权页。\n\n在页面里点「同意授权」，成功后会自动回调到本机并保存令牌。\n\n回调地址：' + result.redirectUri);
    await renderAuthCenter();
  } catch (error) {
    alert('生成授权链接失败：' + String(error.message || error) + '\n\n如果是第一次用，先在上面填 app_key / app_secret 并保存。');
  } finally {
    if (button) { button.disabled = false; button.textContent = '生成授权链接'; }
  }
});
document.getElementById('adsAuthRelogin')?.addEventListener('click', async () => {
  const hint = document.getElementById('adsAuthHint');
  if (hint) hint.textContent = '正在生成授权链接…';
  try {
    const result = await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (result.url) {
      window.open(result.url, '_blank', 'noopener');
      if (hint) hint.textContent = '已在浏览器打开授权页，完成后回来点「刷新」';
    } else if (hint) {
      hint.textContent = result.error || '当前入口不支持在面板里发起授权';
    }
  } catch (error) {
    if (hint) hint.innerHTML = '<span class="bad">授权失败：' + esc(error.message) + '</span>';
  }
});
document.getElementById('shopRefresh')?.addEventListener('click', () => { void renderShopData(); });
document.getElementById('videoRefresh')?.addEventListener('click', () => { void renderVideoTab(); });
document.getElementById('vidCreate')?.addEventListener('click', async () => {
  const hint = document.getElementById('vidHint');
  try {
    await api('/api/video/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: $('#vidFile').value.trim(),
        title: $('#vidTitle').value.trim(),
        productId: $('#vidProduct').value.trim(),
        productTitle: $('#vidProductTitle').value.trim(),
        date: $('#vidDate').value,
        time: $('#vidTime').value,
        timezone: $('#vidTz').value,
        dryRun: $('#vidDry').checked,
      }),
    });
    if (hint) hint.textContent = '已加入队列';
    await renderVideoTab();
  } catch (error) {
    if (hint) hint.innerHTML = '<span class="bad">创建失败：' + esc(error.message) + '</span>';
  }
});
(function initVideoDefaults() {
  const node = document.getElementById('vidDate');
  if (!node) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  node.value = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
})();
document.getElementById('shopSearch')?.addEventListener('input', (event) => {
  state.shopQuery = event.target.value || '';
  if (state.shopData) renderShopData();
});
document.getElementById('shopSync')?.addEventListener('click', async () => {
  const hint = document.getElementById('shopHint');
  if (hint) hint.textContent = '同步中…';
  try {
    const result = await api('/api/shop/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (hint) hint.innerHTML = '已同步到本地：商品 ' + result.products + ' 条，结算单 ' + result.statements + ' 条（本地累计 ' + result.totals.products + ' / ' + result.totals.statements + '）';
  } catch (error) {
    if (hint) hint.innerHTML = '<span class="bad">同步失败：' + esc(error.message) + '</span>';
  }
});
document.getElementById('shopExport')?.addEventListener('click', exportShopCsv);
const skuSalesSearch = document.getElementById('skuSalesSearch');
if (skuSalesSearch) {
  skuSalesSearch.addEventListener('input', () => {
    state.skuSalesQuery = skuSalesSearch.value || '';
    if (state.skuSales) renderSkuSalesTable();
  });
}
for (const el of document.querySelectorAll('#rangeChips .chip')) el.addEventListener('click', () => {
  if (el.dataset.mode === 'custom') {
    for (const chip of document.querySelectorAll('#rangeChips .chip')) chip.setAttribute('aria-pressed', String(chip === el));
    const box = $('#customRange');
    box.hidden = !box.hidden;
    if (!box.hidden) {
      const today = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      // 默认就是「今天」：不再从 7 天前开始，也不沿用上次的旧区间
      const end = state.custom && state.custom.end ? state.custom.end : iso(today);
      const start = state.custom && state.custom.start ? state.custom.start : iso(today);
      $('#rangeStart').value = start;
      $('#rangeEnd').value = end;
      $('#rangeStart').max = iso(today);
      $('#rangeEnd').max = iso(today);
    }
    return;
  }
  $('#customRange').hidden = true;
  state.custom = null;
  if (el.dataset.mode === 'today') { state.today = true; state.days = 1; }
  else { state.today = false; state.days = Number(el.dataset.days); }
  for (const chip of document.querySelectorAll('#rangeChips .chip')) chip.setAttribute('aria-pressed', String(chip === el));
  render();
});
$('#applyRange').addEventListener('click', () => {
  const start = $('#rangeStart').value;
  const end = $('#rangeEnd').value;
  if (!start || !end) { alert('请选择开始和结束日期'); return; }
  if (start > end) { alert('开始日期不能晚于结束日期'); return; }
  state.custom = { start, end };
  $('#pageSub').textContent = start + ' ~ ' + end + '（加载中…）';
  state.today = false;
  state.days = Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000) + 1);
  localStorage.setItem('tiktok-ads-custom-range', JSON.stringify(state.custom));
  $('#customRange').hidden = false;
  render();
});
for (const el of document.querySelectorAll('#metricChips .chip')) el.addEventListener('click', () => {
  state.metric = el.dataset.metric;
  for (const chip of document.querySelectorAll('#metricChips .chip')) chip.setAttribute('aria-pressed', String(chip === el));
  render();
});
for (const el of document.querySelectorAll('#modalRangeChips .chip')) el.addEventListener('click', () => {
  if (el.dataset.mode === 'custom') {
    const box = $('#modalCustomRange');
    box.hidden = !box.hidden;
    const today = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const end = state.modal.custom ? state.modal.custom.end : iso(today);
    const start = state.modal.custom ? state.modal.custom.start : iso(new Date(today.getTime() - 6 * 86400000));
    $('#modalStart').value = start;
    $('#modalEnd').value = end;
    for (const chip of document.querySelectorAll('#modalRangeChips .chip')) chip.setAttribute('aria-pressed', String(chip.dataset.mode === 'custom'));
    return;
  }
  state.modal.custom = null;
  $('#modalCustomRange').hidden = true;
  state.modal.days = Number(el.dataset.days);
  for (const chip of document.querySelectorAll('#modalRangeChips .chip')) chip.setAttribute('aria-pressed', String(chip === el));
  renderModal();
});
for (const el of document.querySelectorAll('#modalMetricChips .chip')) el.addEventListener('click', () => {
  state.modal.metric = el.dataset.metric;
  for (const chip of document.querySelectorAll('#modalMetricChips .chip')) chip.setAttribute('aria-pressed', String(chip === el));
  renderModal();
});
$('#modalApply').addEventListener('click', () => {
  const start = $('#modalStart').value;
  const end = $('#modalEnd').value;
  if (!start || !end) { alert('请选择开始和结束日期'); return; }
  if (start > end) { alert('开始日期不能晚于结束日期'); return; }
  state.modal.custom = { start, end };
  state.modal.days = Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000) + 1);
  for (const chip of document.querySelectorAll('#modalRangeChips .chip')) chip.setAttribute('aria-pressed', String(chip.dataset.mode === 'custom'));
  renderModal();
});
$('#modalClose').addEventListener('click', () => { $('#modal').removeAttribute('open'); state.modal = null; });
$('#expandClose').addEventListener('click', () => { $('#expandModal').removeAttribute('open'); state.expandModuleId = null; });
$('#expandModal').addEventListener('click', (event) => { if (event.target === $('#expandModal')) { $('#expandModal').removeAttribute('open'); state.expandModuleId = null; } });
$('#modal').addEventListener('click', (event) => { if (event.target === $('#modal')) { $('#modal').removeAttribute('open'); state.modal = null; } });
$('#btnAlerts').addEventListener('click', () => { state.tab = 'alerts'; render(); });
$('#btnSettings').addEventListener('click', () => { state.tab = 'settings'; render(); });
const tzSelectNode = $('#tzSelect');
if (tzSelectNode) {
  tzSelectNode.addEventListener('change', () => {
    state.tz = tzSelectNode.value;
    try { localStorage.setItem('tiktok-ads-tz', state.tz); } catch { /* ignore */ }
    render();
    startTzClock();
  });
}
$('#btnRefresh').addEventListener('click', render);
$('#btnScan').addEventListener('click', async () => {
  $('#btnScan').textContent = '扫描中…';
  try { await api('/api/scan?accounts=' + encodeURIComponent(accountQuery()), { method: 'POST' }); } catch (error) { console.error(error); }
  $('#btnScan').textContent = '立即扫描';
  render();
});
$('#btnSave').addEventListener('click', saveSettings);
bindBoardControls();
bindDrillEvents();
bindProductControls();
$('#w-all').addEventListener('click', () => {
  state.watchAll = true;
  $('#w-all').setAttribute('aria-pressed', 'true');
  $('#w-sel').setAttribute('aria-pressed', 'false');
  $('#watchInfo').textContent = '（保存后自动扫描全部账户）';
});
$('#w-sel').addEventListener('click', () => {
  state.watchAll = false;
  $('#w-all').setAttribute('aria-pressed', 'false');
  $('#w-sel').setAttribute('aria-pressed', 'true');
  const names = Array.from(state.selected).map((id) => (state.accounts.find((a) => a.advertiserId === id) || {}).storeName || String(id).slice(-6));
  $('#watchInfo').textContent = names.length ? '（保存后只监控：' + names.join('、') + '）' : '（请先在左侧勾选要监控的账户）';
});

(async () => {
  // Deep links: ?tab=campaigns&days=30&accounts=id1,id2&drill=id|campaignId
  const params = new URLSearchParams(location.search);
  // 刷新后停留在上次的页面（否则每次刷新都回到第一版面）
  try {
    const savedTab = localStorage.getItem('tiktok-ads-tab');
    if (savedTab && TITLES[savedTab]) state.tab = savedTab;
  } catch { /* ignore */ }
  if (params.get('days')) state.days = Math.max(1, Number(params.get('days')) || 7);
  if (params.get('tab') && TITLES[params.get('tab')]) state.tab = params.get('tab');
  try {
    const stored = JSON.parse(localStorage.getItem('tiktok-ads-custom-range') || 'null');
    const now = new Date();
    const pad2 = (value) => String(value).padStart(2, '0');
    const todayIso = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    // 过期的自定义区间会把界面卡在很久以前（比如 11-04），只在「结束日期是今天」时才恢复
    if (stored && stored.start && stored.end && stored.end === todayIso) {
      state.custom = stored;
    } else if (stored) {
      localStorage.removeItem('tiktok-ads-custom-range');
    }
  } catch { /* ignore */ }
  if (params.get('accounts')) state.selected = new Set(params.get('accounts').split(',').map((v) => v.trim()).filter(Boolean));
  if (params.get('mode') === 'today') { state.today = true; state.days = 1; }
  if (params.get('campaign')) {
    state.watch.pending = {
      advertiserId: params.get('accounts') ? params.get('accounts').split(',')[0] : '',
      campaignId: params.get('campaign'),
      itemId: params.get('item') || '',
    };
  }
  try { await loadAccounts(); } catch (error) { $('#accountList').innerHTML = '<div class="empty">账户加载失败：' + esc(error.message) + '</div>'; }
  if (state.selected.size) {
    $('#chkAll').checked = false;
    for (const el of document.querySelectorAll('[data-account]')) el.checked = state.selected.has(el.dataset.account);
    $('#pageSub').textContent = state.selected.size + ' 个账户分开对比';
  }
  const customActive = Boolean(state.custom && state.custom.start && state.custom.end);
  if (customActive) { $('#rangeStart').value = state.custom.start; $('#rangeEnd').value = state.custom.end; }
  $('#customRange').hidden = !customActive;
  for (const chip of document.querySelectorAll('#rangeChips .chip')) {
    let active = false;
    if (chip.dataset.mode === 'custom') active = customActive;
    else if (customActive) active = false;
    else if (chip.dataset.mode === 'today') active = state.today;
    else active = !state.today && Number(chip.dataset.days) === state.days;
    chip.setAttribute('aria-pressed', String(active));
  }
  for (const chip of document.querySelectorAll('#boardInterval .chip')) {
    chip.setAttribute('aria-pressed', String(Number(chip.dataset.interval) === (Number(localStorage.getItem('tiktok-ads-board-interval')) || 60)));
  }
  try {
    const savedTz = localStorage.getItem('tiktok-ads-tz');
    if (savedTz) state.tz = savedTz;
  } catch { /* ignore */ }
  await loadTimezones();
  const tzNode = $('#tzSelect');
  if (tzNode) tzNode.value = state.tz || 'account';
  startTzClock();
  const drillParam = params.get('drill');
  if (drillParam && drillParam.includes('|')) {
    const [advertiserId, campaignId] = drillParam.split('|');
    state.pendingDrill = { advertiserId, campaignId };
  }
  const trendParam = params.get('trend');
  if (trendParam && trendParam.includes('|')) {
    const [kind, advertiserId, campaignId, id, label] = trendParam.split('|');
    state.pendingTrend = { kind, advertiserId, campaignId: campaignId || undefined, id: id || undefined, name: label ? decodeURIComponent(label) : undefined };
  }
  await render();
  void refreshProxyBanner();
  setInterval(() => { void refreshProxyBanner(); }, 60_000);
  // 预热盯盘数据：首屏不管停在哪个 tab，后台先把看板拉一次
  if (state.tab !== 'watch') {
    api('/api/board').then((list) => { board.modules = list.modules || []; return api('/api/board/data'); })
      .then((payload) => {
        board.data = payload.modules || [];
        try { sessionStorage.setItem('tiktok-ads-board-cache', JSON.stringify(board.data)); } catch { /* quota */ }
      })
      .catch(() => { /* 首屏预热失败无所谓，切过去会再拉 */ });
  }
  if (params.get('add') === '1') openAddModule(null);
  if (state.pendingTrend) {
    const pending = state.pendingTrend;
    state.pendingTrend = null;
    await openModal({
      kind: pending.kind,
      advertiserId: pending.advertiserId,
      campaignId: pending.campaignId,
      spu: pending.kind === 'sku' ? pending.id : undefined,
      itemId: pending.kind === 'creative' ? pending.id : undefined,
      name: pending.name,
      days: state.days,
    });
  }
  setInterval(() => { if (state.tab === 'desk' && !state.modal) render(); }, 120000);
})();
</script></body></html>`

/**
 * @typedef {object} DashboardDeps
 * @property {() => { authorized: boolean, mode: string }} getStatus
 * @property {() => Promise<{ rules: object, monitorIntervalMinutes: number, feishuWebhook: string }>} getSettings
 * @property {(patch: object) => Promise<object>} saveSettings
 * @property {() => Promise<object[]>} listAccounts
 * @property {(days: number, accountIds?: string[]) => Promise<object>} getDesk
 * @property {(days: number, accountIds?: string[]) => Promise<object>} getCampaigns
 * @property {(days: number, advertiserId: string, campaignId: string) => Promise<object>} getCampaignDetail
 * @property {(query: object) => Promise<object>} getTrend
 * @property {() => Promise<object>} getAlerts
 * @property {() => Promise<object>} runScan
 */

/**
 * Start the dashboard server.
 * @param {DashboardDeps} deps
 * @param {{ port: number, host?: string }} options
 * @returns {Promise<{ url: string, close: () => void, port: number }>}
 */
export async function startDashboard(deps, { port, host = '127.0.0.1' }) {
  const readJson = async (request, maxBytes = 512 * 1024) => {
    const chunks = []
    let total = 0
    for await (const chunk of request) {
      total += chunk.length
      if (total > maxBytes) throw new Error('body too large')
      chunks.push(chunk)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  }

  /**
   * 本地面板的请求防护：
   *  - Host 必须是 127.0.0.1 / localhost（防 DNS rebinding）
   *  - 有 Origin 时必须同源（防 CSRF）
   *  - 写操作必须是 application/json（浏览器发不出这种跨域简单请求）
   */
  const guard = (request) => {
    const hostHeader = String(request.headers.host || '')
    const hostName = hostHeader.replace(/:\d+$/, '').toLowerCase()
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostName)) {
      return 'host not allowed'
    }
    const origin = request.headers.origin
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(origin))) {
      return 'origin not allowed'
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const type = String(request.headers['content-type'] || '')
      if (!type.toLowerCase().includes('application/json')) return 'content-type must be application/json'
    }
    return null
  }
  const server = http.createServer(async (request, response) => {
    const rejected = guard(request)
    if (rejected) {
      response.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: rejected }))
      return
    }
    const url = new URL(request.url || '/', `http://${host}:${port}`)
    const json = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify(body))
    }
    const accountIds = () => (url.searchParams.get('accounts') || '').split(',').map((item) => item.trim()).filter(Boolean)
    const rangeQuery = (source) => ({
      days: Number(source.searchParams.get('days')) || 7,
      today: source.searchParams.get('today') === '1',
      start: source.searchParams.get('start') || undefined,
      end: source.searchParams.get('end') || undefined,
    })
    try {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        response.end(PAGE)
        return
      }
      if (url.pathname === '/api/accounts') return json(200, { accounts: await deps.listAccounts() })
      if (url.pathname === '/api/desk') return json(200, await deps.getDesk(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/sku-sales') return json(200, await deps.getSkuSales(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/video/tasks' && request.method === 'GET') return json(200, deps.getVideoTasks())
      if (url.pathname === '/api/video/tasks' && request.method === 'POST') {
        try {
          const payload = (await readJson(request)) || {}
          return json(200, { ok: true, task: deps.createVideoTask(payload) })
        } catch (error) { return json(200, { ok: false, error: error.message }) }
      }
      if (url.pathname.startsWith('/api/video/tasks/') && request.method === 'POST') {
        const parts = url.pathname.split('/').filter(Boolean)
        const id = Number(parts[3])
        const action = parts[4]
        try {
          if (action === 'cancel') return json(200, { ok: true, task: deps.cancelVideoTask(id) })
          if (action === 'run') return json(200, { ok: true, task: await deps.runVideoTaskNow(id) })
          return json(200, { ok: false, error: '未知操作' })
        } catch (error) { return json(200, { ok: false, error: error.message }) }
      }
      if (url.pathname === '/api/orders/import' && request.method === 'POST') {
        try {
          const payload = (await readJson(request, 32 * 1024 * 1024)) || {}
          return json(200, await deps.importOrderExport(payload.base64, { fileName: payload.fileName }))
        } catch (error) { return json(200, { ok: false, error: error.message }) }
      }
      if (url.pathname === '/api/finance/sync' && request.method === 'POST') {
        try {
          const payload = (await readJson(request)) || {}
          return json(200, await deps.syncFinanceFlags({ maxStatements: Number(payload.maxStatements) || 30 }))
        } catch (error) { return json(200, { error: error.message, scanned: 0, changed: 0 }) }
      }
      if (url.pathname === '/api/orders/sync' && request.method === 'POST') {
        try {
          const payload = (await readJson(request)) || {}
          return json(200, await deps.syncOrders({ days: Number(payload.days) || 30 }))
        } catch (error) { return json(200, { error: error.message }) }
      }
      if (url.pathname === '/api/cs/conversations') {
        try { return json(200, await deps.getCsConversations({ pageSize: Number(url.searchParams.get('pageSize')) || 20, pageToken: url.searchParams.get('pageToken') || '' })) }
        catch (error) { return json(200, { error: error.message, conversations: [], stats: {} }) }
      }
      if (url.pathname === '/api/cs/buyer') {
        try { return json(200, await deps.getCsBuyer({ userId: url.searchParams.get('userId') || '' })) }
        catch (error) { return json(200, { error: error.message, count: 0, gmv: 0, orders: [] }) }
      }
      if (url.pathname === '/api/cs/messages') {
        try { return json(200, await deps.getCsMessages({ conversationId: url.searchParams.get('conversationId') || '', force: url.searchParams.get('force') === '1', buyerUserId: url.searchParams.get('buyerUserId') || '' })) }
        catch (error) { return json(200, { error: error.message, messages: [] }) }
      }
      if (url.pathname === '/api/orders/overview') {
        try { return json(200, await deps.getOrderOverview({ granularity: url.searchParams.get('granularity') || 'day', fromMs: Number(url.searchParams.get('fromMs')) || 0, toMs: Number(url.searchParams.get('toMs')) || 0, status: url.searchParams.get('status') || 'all' })) }
        catch (error) { return json(200, { error: error.message, demo: true, summary: {}, buckets: [], orders: [] }) }
      }
      if (url.pathname === '/api/orders/deadlines') {
        try { return json(200, deps.getDispatchDeadlines({ limit: 200 })) }
        catch (error) { return json(200, { error: String(error.message || error).slice(0, 200), items: [], total: 0 }) }
      }
      if (url.pathname === '/api/orders/realtime') {
        try {
          let filters;
          try { filters = JSON.parse(url.searchParams.get('filters') || '{}') } catch { filters = {} }
          return json(200, await deps.getRealtimeOrders({ currency: url.searchParams.get('currency') || 'GBP', filters, compareDate: url.searchParams.get('compareDate') || '', feedDate: url.searchParams.get('feedDate') || '' }))
        } catch (error) { return json(200, { error: error.message, demo: true, summary: {}, orders: [] }) }
      }
      if (url.pathname === '/api/ads/auth') {
        try { return json(200, await deps.getAdsAuth()) }
        catch (error) { return json(200, { error: error.message, advertisers: [], bcs: [], status: {} }) }
      }
      if (url.pathname === '/api/shop/status') return json(200, deps.getShopStatus())
      if (url.pathname === '/api/shop/snapshot') return json(200, deps.getShopSnapshot())
      if (url.pathname === '/api/shop/sync' && request.method === 'POST') {
        try { return json(200, await deps.syncShopData()) }
        catch (error) { return json(200, { error: error.message }) }
      }
      if (url.pathname === '/api/shop/products') {
        try { return json(200, await deps.getShopProducts({ pageSize: Number(url.searchParams.get('pageSize')) || 100 })) }
        catch (error) { return json(200, { error: error.message, products: [] }) }
      }
      if (url.pathname === '/api/shop/statements') {
        try { return json(200, await deps.getShopStatements({ pageSize: Number(url.searchParams.get('pageSize')) || 30 })) }
        catch (error) { return json(200, { error: error.message, statements: [] }) }
      }
      if (url.pathname === '/api/campaigns') return json(200, await deps.getCampaigns(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/campaign-detail') {
        return json(200, await deps.getCampaignDetail(
          rangeQuery(url),
          String(url.searchParams.get('advertiser') || ''),
          String(url.searchParams.get('campaign') || ''),
          { skipSkuMap: url.searchParams.get('light') === '1' },
        ))
      }
      if (url.pathname === '/api/trend') {
        return json(200, await deps.getTrend({
          days: Number(url.searchParams.get('days')) || 7,
          today: url.searchParams.get('today') === '1',
          start: url.searchParams.get('start') || undefined,
          end: url.searchParams.get('end') || undefined,
          advertiserId: String(url.searchParams.get('advertiser') || ''),
          campaignId: url.searchParams.get('campaign') || undefined,
          spu: url.searchParams.get('spu') || undefined,
          itemId: url.searchParams.get('item') || undefined,
        }))
      }
      if (url.pathname === '/api/watch') {
        return json(200, await deps.getWatch({
          advertiserId: String(url.searchParams.get('advertiser') || ''),
          campaignId: url.searchParams.get('campaign') || undefined,
          itemId: url.searchParams.get('item') || undefined,
        }))
      }
      if (url.pathname === '/api/diagnosis') return json(200, await deps.getDiagnosis(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/inspect') return json(200, await deps.getInspect(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/timezones') return json(200, await deps.getTimezones())
      if (url.pathname === '/api/creative-board') return json(200, await deps.getCreativeBoard(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/creators') return json(200, deps.getCreators())
      if (url.pathname === '/api/boosts') return json(200, deps.getBoosts())
      if (url.pathname === '/api/creative-hours') {
        return json(200, await deps.getCreativeHours(
          String(url.searchParams.get('item') || ''),
          String(url.searchParams.get('advertiser') || ''),
        ))
      }
      if (url.pathname === '/api/boosts/add' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, { ok: true, record: deps.addBoost(payload) })
      }
      if (url.pathname === '/api/boosts/remove' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, deps.removeBoost(payload.id))
      }
      if (url.pathname === '/api/creative-link' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, deps.setCreativeLink(payload.itemId, payload.url))
      }
      if (url.pathname === '/api/creators/build' && request.method === 'POST') return json(200, await deps.buildCreators())
      if (url.pathname === '/api/board/compare') {
        return json(200, await deps.dayCompare(
          String(url.searchParams.get('module') || ''),
          String(url.searchParams.get('date') || ''),
        ))
      }
      if (url.pathname === '/api/creative' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, { ok: true, meta: deps.setGlobalCreativeMeta(payload.itemId, payload) })
      }
      if (url.pathname === '/api/board/expanded') {
        return json(200, await deps.expandedCreatives(
          String(url.searchParams.get('module') || ''),
          {
            mode: url.searchParams.get('mode') || 'none',
            days: Number(url.searchParams.get('days')) || 7,
            date: url.searchParams.get('date') || '',
          },
        ))
      }
      if (url.pathname === '/api/board/creative' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, { ok: true, meta: deps.setCreativeMeta(payload.moduleId, payload.itemId, payload) })
      }
      if (url.pathname === '/api/products') return json(200, deps.listProducts())
      if (url.pathname === '/api/products/join') return json(200, await deps.productAdsJoin(rangeQuery(url), accountIds()))
      if (url.pathname === '/api/products/import' && request.method === 'POST') {
        const payload = await readJson(request, 8 * 1024 * 1024)
        return json(200, await deps.importProducts(payload.base64, { fileName: payload.fileName, region: payload.region }))
      }
      if (url.pathname === '/api/export' && request.method === 'POST') {
        const payload = await readJson(request)
        const result = await deps.runExport({ start: payload.start, end: payload.end, out: payload.out })
        return json(200, result)
      }
      if (url.pathname === '/api/export/status') return json(200, deps.exportStatus())
      if (url.pathname === '/api/export/download') {
        const status = deps.exportStatus()
        const name = String(url.searchParams.get('name') || '').replace(/[^0-9A-Za-z._-]/g, '')
        let file = (status.files || []).find((item) => item.name === name)
        if (!file) {
          // job 里的列表可能因为重启丢了，直接按导出目录兜底
          const pathMod = await import('node:path')
          const osMod = await import('node:os')
          const dir = status.dir || pathMod.join(osMod.homedir(), 'Desktop', '广告', '每日广告订单')
          const candidate = pathMod.join(dir, name)
          if (/^\d{4}-\d{2}-\d{2}\.xlsx$/.test(name) && fs.existsSync(candidate)) {
            file = { name, path: candidate }
          }
        }
        if (!file) return json(404, { error: '文件不存在' })
        const stat = fs.statSync(file.path)
        response.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Length': stat.size,
          'Content-Disposition': 'attachment; filename="' + encodeURIComponent(name) + '"',
        })
        fs.createReadStream(file.path).pipe(response)
        return
      }
      if (url.pathname === '/api/board') return json(200, { modules: deps.board.list() })
      if (url.pathname === '/api/board/data') return json(200, await deps.board.data())
      if (url.pathname === '/api/board/add' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, deps.board.add(payload))
      }
      if (url.pathname === '/api/videos/spend') {
        try {
          const range = url.searchParams.get('range') === 'hour' ? 'hour' : 'day';
          return json(200, await deps.getAdSpendSeries({ range, days: Number(url.searchParams.get('days')) || 7 }));
        } catch (error) { return json(200, { error: error.message, points: [], total: 0 }) }
      }
      if (url.pathname === '/api/videos') {
        try {
          return json(200, deps.getVideos({
            hours: Number(url.searchParams.get('hours')) || 24,
            fromSec: Number(url.searchParams.get('from')) || 0,
            toSec: Number(url.searchParams.get('to')) || 0,
            granularity: (() => { const g = url.searchParams.get('granularity'); return g === 'day' ? 'day' : (g === 'minute' ? 'minute' : 'hour') })(),
          }))
        } catch (error) { return json(200, { error: error.message, videos: [], count: 0 }) }
      }
      // 本地视频文件（下载过的可直接离线播放，不走网络）
      if (url.pathname === '/api/videos/file') {
        const file = deps.videoFile ? deps.videoFile(url.searchParams.get('videoId') || '') : null
        if (!file) return json(404, { error: '本地没有该视频' })
        const stat = fs.statSync(file)
        response.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(stat.size),
          'Cache-Control': 'public, max-age=3600',
          'Accept-Ranges': 'bytes',
        })
        fs.createReadStream(file).pipe(response)
        return
      }
      if (url.pathname === '/api/videos/groups' && request.method === 'GET') {
        try { return json(200, { ok: true, groups: deps.listVideoGroups() }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error), groups: [] }) }
      }
      if (url.pathname === '/api/videos/groups' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          const action = String(payload.action || 'create')
          if (action === 'create') return json(200, { ok: true, group: deps.createVideoGroup(payload.name || '') })
          if (action === 'rename') return json(200, { ok: true, group: deps.renameVideoGroup(payload.id, payload.name || '') })
          if (action === 'delete') return json(200, { ok: true, ...deps.deleteVideoGroup(payload.id) })
          return json(200, { ok: false, error: '未知操作' })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/videos/group-assign' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, ...deps.assignVideoGroup(payload.videoId || '', payload.groupId || 0) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/videos/creator') {
        try { return json(200, await deps.scrapeCreator(url.searchParams.get('handle') || '', { maxScrolls: 3 })) }
        catch (error) { return json(200, { error: String(error.message || error).slice(0, 300), items: [] }) }
      }
      if (url.pathname === '/api/videos/creator-import' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, ...deps.importCreatorVideos(payload.handle || '', payload.items || []) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/seller/login-window' && request.method === 'POST') {
        try { return json(200, { ok: true, ...deps.openSellerCenterLogin() }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/seller/status') {
        try { return json(200, { ok: true, ...deps.getSellerCenterStatus(), ...(await deps.checkSellerCenterLogin()) }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/seller/scrape-returns' && request.method === 'POST') {
        try { return json(200, { ok: true, ...(await deps.scrapeSellerReturnEvidence()) }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/returns') {
        try {
          return json(200, await deps.getReturns({
            status: url.searchParams.get('status') || '',
            search: url.searchParams.get('search') || '',
            days: Number(url.searchParams.get('days')) || 60,
          }))
        } catch (error) { return json(200, { error: String(error.message || error).slice(0, 200), returns: [], total: 0 }) }
      }
      if (url.pathname === '/api/affiliate/sync' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, ...(await deps.syncAffiliateOrders({ days: Number(payload.days) || 30 })) })
        } catch (error) {
          const message = String(error.message || error)
          const hint = /105005|auth pkg|Access denied/i.test(message)
            ? '；需要开通 seller.affiliate_collaboration.read 权限并重新授权店铺'
            : ''
          return json(200, { ok: false, error: message.slice(0, 260) + hint })
        }
      }
      if (url.pathname === '/api/orders/scrape-creators' && request.method === 'POST') {
        try { return json(200, { ok: true, ...(await deps.scrapeSellerOrderCreators()) }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/orders/creator') {
        try {
          return json(200, deps.getCreatorDetail({
            creator: url.searchParams.get('creator') || '',
            date: url.searchParams.get('date') || '',
            tz: url.searchParams.get('tz') || 'Europe/London',
            currency: url.searchParams.get('currency') || 'GBP',
          }))
        } catch (error) { return json(200, { error: String(error.message || error).slice(0, 200), skus: [], orders: [] }) }
      }
      if (url.pathname === '/api/auth/center') {
        try { return json(200, await deps.getAuthCenter()) }
        catch (error) { return json(200, { error: String(error.message || error).slice(0, 200), ads: {}, shop: {} }) }
      }
      if (url.pathname === '/api/shop/app-config' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, ...deps.saveShopAppConfig(payload) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/shop/authorize' && request.method === 'POST') {
        try { return json(200, { ok: true, ...(await deps.startShopAuthorize()) }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/shop/auth-status') {
        try { return json(200, { ok: true, ...deps.getShopAuthStatus() }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/profit') {
        try {
          return json(200, deps.getProfitOverview({
            from: url.searchParams.get('from') || '',
            to: url.searchParams.get('to') || '',
            site: url.searchParams.get('site') || '',
          }))
        } catch (error) { return json(200, { error: String(error.message || error).slice(0, 200), totals: {}, byDay: [], bySku: [] }) }
      }
      if (url.pathname === '/api/profit/files') {
        try { return json(200, { ok: true, ...deps.scanProfitFolder() }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200), files: [] }) }
      }
      if (url.pathname === '/api/profit/import' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, await deps.importProfitReport({ path: payload.path || '', auto: Boolean(payload.auto) }))
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/returns/import' && request.method === 'POST') {
        try {
          const payload = await readJson(request, 12 * 1024 * 1024)
          return json(200, await deps.importReturnsExport(payload.base64 || '', { fileName: payload.fileName || 'returns.xlsx' }))
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/returns/export') {
        try {
          const result = deps.exportReturnsCsv({
            status: url.searchParams.get('status') || '',
            search: url.searchParams.get('search') || '',
            days: Number(url.searchParams.get('days')) || 60,
          })
          const stamp = new Date().toISOString().slice(0, 10)
          response.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="returns-' + stamp + '.csv"',
            'Cache-Control': 'no-store',
          })
          response.end('\uFEFF' + result.csv)
          return
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/returns/sync' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, ...(await deps.syncReturns({ days: Number(payload.days) || 60 })) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/translate' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, text: await deps.translateText(payload.text || '') })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/videos/comments') {
        try {
          const data = await deps.getVideoComments(url.searchParams.get('videoId') || '', {
            cursor: Number(url.searchParams.get('cursor')) || 0,
            count: Number(url.searchParams.get('count')) || 20,
          })
          return json(200, data)
        } catch (error) { return json(200, { error: String(error.message || error).slice(0, 300), comments: [], total: 0, hasMore: false }) }
      }
      if (url.pathname === '/api/videos/download' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          const result = await deps.downloadVideo(payload.videoId, { force: payload.force === true })
          return json(200, { ok: true, ...result, status: deps.getVideos({ hours: 168 }) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/videos/add' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          const result = await deps.addVideo({ url: payload.url, kind: payload.kind || 'unknown', download: payload.download === true })
          if (deps.startVideoWatchTimer) deps.startVideoWatchTimer()
          return json(200, { ok: true, ...result, status: deps.getVideos({ hours: 24 }) })
        } catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 300) }) }
      }
      if (url.pathname === '/api/videos/remove' && request.method === 'POST') {
        try {
          const payload = await readJson(request)
          return json(200, { ok: true, removed: deps.removeVideo(payload.videoId), status: deps.getVideos({ hours: 24 }) })
        } catch (error) { return json(200, { ok: false, error: error.message }) }
      }
      if (url.pathname === '/api/videos/refresh' && request.method === 'POST') {
        try {
          const result = await deps.refreshVideos()
          return json(200, { ok: true, ...result, status: deps.getVideos({ hours: 24 }) })
        } catch (error) { return json(200, { ok: false, error: error.message }) }
      }
      if (url.pathname === '/api/board/update' && request.method === 'POST') {
        const payload = await readJson(request)
        const { id, ...patch } = payload
        return json(200, deps.board.update(id, patch))
      }
      if (url.pathname === '/api/board/remove' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, deps.board.remove(payload.id))
      }
      if (url.pathname === '/api/board/search' && request.method === 'POST') {
        const payload = await readJson(request)
        return json(200, await deps.board.search(payload.q || '', { rebuild: payload.rebuild === true }))
      }
      if (url.pathname === '/api/board/preview' && request.method === 'POST') {
        return json(200, await deps.board.preview(await readJson(request)))
      }
      if (url.pathname === '/api/alerts') return json(200, await deps.getAlerts())
      if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
        try { return json(200, deps.logoutAds ? await deps.logoutAds() : { ok: false, error: '入口不支持' }) }
        catch (error) { return json(200, { ok: false, error: String(error.message || error).slice(0, 200) }) }
      }
      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        return json(200, deps.startLogin ? await deps.startLogin() : { ok: false, error: '入口不支持' })
      }
      if (url.pathname === '/api/settings' && request.method === 'GET') return json(200, { ...(await deps.getSettings()), ...(await deps.getStatus()) })
      if (url.pathname === '/api/settings' && request.method === 'POST') {
        const chunks = []
        for await (const chunk of request) {
          chunks.push(chunk)
          if (Buffer.concat(chunks).length > 64 * 1024) throw new Error('body too large')
        }
        const patch = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        return json(200, { ok: true, ...(await deps.saveSettings(patch)) })
      }
      if (url.pathname === '/api/scan' && request.method === 'POST') return json(200, await deps.runScan({ accountIds: accountIds() }))
      return json(404, { error: 'not found' })
    } catch (error) {
      return json(500, { error: String(error?.message || error) })
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve())
  })
  return {
    url: `http://${host}:${port}/`,
    port,
    close: () => {
      try {
        server.close()
      } catch { /* already closed */ }
    },
  }
}
