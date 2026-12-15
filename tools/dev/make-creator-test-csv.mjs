import fs from 'node:fs'

// 用真实订单号造一份「后台订单导出表」，验证达人名/内容来源导入
const rows = [
  ['订单ID', '商品名称', '卖家SKU', '数量', '订单金额', '联盟达人', '达人佣金', '内容类型', 'GMV Max广告费'],
  ['577012735822175059', 'SUPERLEX 750W Electric Deep Fryer', 'SOM001UK', '1', '16.49', '@midlifemum_finds', '1.65', '视频出单', '0'],
  ['577012727205697810', 'SUPERLEX Electric Multicooker', 'SSC001UK', '1', '29.57', '@midlifemum_finds', '2.96', '视频出单', '0'],
  ['577012727232043096', 'SUPERLEX 750W Electric Deep Fryer', 'SOM001UK', '1', '17.52', '小花生活', '1.75', '直播出单', '0'],
  ['577012734587869961', 'SUPERLEX Salad slicer Multi Grater', 'KCA0098UK', '1', '26.64', '小花生活', '2.66', '直播出单', '0'],
  ['577012734273428411', 'SUPERLEX Salad slicer Multi Grater', 'KCA0098UK', '1', '24.99', '@mumlife_uk', '2.5', '视频出单', '0'],
  ['577012729217063460', 'SUPERLEX 750W Electric Deep Fryer', 'SOM001UK', '1', '20.61', '小花生活', '2.06', '视频出单', '0'],
  ['577000000000000999', '不在库里的订单', 'XXX', '1', '10', '某个达人', '1', '直播出单', '0'],
]
const csv = rows.map((row) => row.map((cell) => {
  const text = String(cell)
  return /[",\n]/.test(text) ? ('"' + text.split('"').join('""') + '"') : text
}).join(',')).join('\r\n')
const out = process.env.TEMP + '\\order-export-creator-test.csv'
fs.writeFileSync(out, '\uFEFF' + csv, 'utf8')
console.log('写出样例:', out)
