import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(path.join(process.env.USERPROFILE, '.dsh', 'plugin-data', 'tiktok-shop', 'shop.db'))
const sampleBuyers = ['7494572620992775788', '7494003201999669426']
for (const buyer of sampleBuyers) {
  const row = db.prepare('SELECT COUNT(*) AS n, ROUND(SUM(amount), 2) AS gmv, MAX(create_time) AS last FROM orders WHERE buyer = ?').get(buyer)
  console.log('买家', buyer, '-> 订单', row.n, '| GMV', row.gmv, '| 最近', row.last ? new Date(row.last * 1000).toISOString().slice(0, 16) : '-')
}
// 看看 buyer 字段样本
const buyers = db.prepare("SELECT buyer, COUNT(*) n FROM orders WHERE buyer != '' GROUP BY buyer ORDER BY n DESC LIMIT 3").all()
for (const row of buyers) console.log('订单买家样本:', row.buyer, '|', row.n, '单')
db.close()
