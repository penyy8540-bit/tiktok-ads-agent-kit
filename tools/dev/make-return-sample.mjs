import fs from 'node:fs'
import path from 'node:path'

// 造一个「卖家中心售后导出表」样例来验证解析链路
const rows = [
  ['售后单号', '订单号', '售后类型', '售后原因', '客户备注', '凭证图片', '退款金额'],
  ['4035310238723513156', '576997552939375428', '退货退款', '商品有缺陷或无法使用',
    'Food becomes trapped inside the appliance during use. The grating attachment is now completely stuck and cannot be removed. Please advise.',
    'https://p16-oec-eu-common-no.tiktokcdn-eu.com/test-evidence-1.jpg, https://p16-oec-eu-common-no.tiktokcdn-eu.com/test-evidence-2.jpg', '18.64'],
  ['4035310848109943676', '577006573185047420', '仅退款', '未收到货', '', '', '49.57'],
]

const csv = rows.map((row) => row.map((cell) => {
  const text = String(cell)
  return /[",\n]/.test(text) ? ('"' + text.split('"').join('""') + '"') : text
}).join(',')).join('\r\n')

const outPath = process.env.TEMP + '\\returns-export-sample.csv'
fs.writeFileSync(outPath, '\uFEFF' + csv, 'utf8')
console.log('样例文件:', outPath)
console.log('大小:', fs.statSync(outPath).size, 'bytes')
