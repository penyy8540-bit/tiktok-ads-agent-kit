import fs from 'node:fs'

const path = 'lib/panel.js'
let text = fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const from = `        buyer: normalized.buyer_uid,
        payment: normalized.payment_info_raw || null,
      })
      shopStore.saveOrderLines(normalized.order_id, normalized.order_line_list, normalized.create_time)
      count += 1`
const to = `        buyer: normalized.buyer_uid,
        payment: normalized.payment_info_raw || null,
        image: (normalized.order_line_list || [])[0]?.sku_image || (normalized.order_line_list || [])[0]?.image || '',
      })
      shopStore.saveOrderLines(normalized.order_id, normalized.order_line_list, normalized.create_time)
      count += 1`
if (text.includes(from)) {
  text = text.split(from).join(to)
  fs.writeFileSync(path, text)
  console.log('ok ingestOrders 补 image')
} else {
  console.log('! MISS ingestOrders')
}
