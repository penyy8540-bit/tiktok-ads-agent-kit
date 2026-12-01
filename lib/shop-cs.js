/**
 * 客服消息（Customer Service API）拉取与发送。
 *
 * ⚠️ 路径是根据官方文档整理的，**尚未用真实店铺验证**（需要 seller.customer_service scope）。
 * 所以所有方法都会把原始响应返回/落库，方便第一次真实调用时对账调整。
 *
 * 已知约束（官方文档）：
 *  - 需要 seller.customer_service scope
 *  - 会话消息分页：page_size 最大 10，下一页用 next_page_token
 *  - webhook 事件是 NEW_MESSAGE；推送 3 秒内必须回 200，漏推靠这里轮询补
 */
import { API_BASE } from './shop-multi.js'

export const CS_BASE = process.env.TIKTOK_SHOP_CS_BASE || '/customer_service/202309'

/** 取会话列表（按更新时间倒序） */
export async function listConversations(service, shop, { pageSize = 20, pageToken = '' } = {}) {
  return service.request(shop, `${CS_BASE}/conversations`, {
    method: 'POST',
    query: { page_size: Math.min(50, Math.max(1, pageSize)), ...(pageToken ? { page_token: pageToken } : {}) },
    body: {},
  })
}

/** 取某个会话的消息（page_size 最大 10） */
export async function listMessages(service, shop, conversationId, { pageSize = 10, pageToken = '' } = {}) {
  const safeSize = Math.min(10, Math.max(1, pageSize))
  const path = `${CS_BASE}/conversations/${encodeURIComponent(conversationId)}/messages`
  return service.request(shop, path, {
    query: { page_size: safeSize, ...(pageToken ? { next_page_token: pageToken } : {}) },
  })
}

/** 发送文本消息 */
export async function sendText(service, shop, conversationId, text) {
  const path = `${CS_BASE}/conversations/${encodeURIComponent(conversationId)}/messages`
  return service.request(shop, path, {
    method: 'POST',
    body: { type: 'TEXT', content: String(text || '') },
  })
}

const pick = (object, keys) => {
  for (const key of keys) {
    if (object && object[key] !== undefined && object[key] !== null) return object[key]
  }
  return undefined
}

/** 把一条官方消息对象映射成我们的存储结构 */
export function mapIncomingMessage(raw, { shopCipher, conversationId }) {
  const messageId = pick(raw, ['message_id', 'id', 'msg_id'])
  const content = pick(raw, ['content', 'text', 'body']) || ''
  const sender = pick(raw, ['sender_id', 'sender', 'from_id']) || ''
  const direction = String(pick(raw, ['direction', 'role']) || '').toLowerCase().includes('buyer') ? 'in' : 'in'
  const createTime = Number(pick(raw, ['create_time', 'timestamp', 'send_time'])) || Date.now()
  const type = String(pick(raw, ['type', 'msg_type']) || 'text').toLowerCase()
  if (!messageId) return null
  return {
    messageId: String(messageId),
    shopCipher,
    conversationId: String(conversationId || ''),
    direction,
    type,
    content: typeof content === 'string' ? content : JSON.stringify(content),
    sender: String(sender),
    createTime: createTime < 1e12 ? createTime * 1000 : createTime,
    raw,
  }
}

/**
 * 轮询一个店铺的新消息并落库。
 * 返回 { conversations, fetched, saved, errors }
 */
export async function pollShop(service, store, shop, { conversations = 10, log = () => {} } = {}) {
  const result = { conversations: 0, fetched: 0, saved: 0, errors: [] }
  let convList = []
  try {
    const response = await listConversations(service, shop, { pageSize: conversations })
    convList = pick(response?.data || {}, ['conversations', 'list', 'items']) || []
  } catch (error) {
    result.errors.push(`会话列表失败: ${error.message}`)
    store.touchShop(shop.shopCipher, { lastPollAt: Date.now(), lastError: error.message.slice(0, 300) })
    return result
  }
  result.conversations = convList.length

  for (const conversation of convList) {
    const conversationId = pick(conversation, ['conversation_id', 'id'])
    if (!conversationId) continue
    try {
      const response = await listMessages(service, shop, conversationId, { pageSize: 10 })
      const list = pick(response?.data || {}, ['messages', 'list', 'items']) || []
      result.fetched += list.length
      for (const raw of list) {
        const mapped = mapIncomingMessage(raw, { shopCipher: shop.shopCipher, conversationId })
        if (!mapped) continue
        if (store.saveMessage(mapped)) result.saved += 1
      }
    } catch (error) {
      result.errors.push(`会话 ${conversationId} 消息失败: ${error.message}`)
    }
  }

  store.touchShop(shop.shopCipher, {
    lastPollAt: Date.now(),
    lastError: result.errors.length ? result.errors.slice(0, 2).join(' | ').slice(0, 300) : '',
  })
  log(`轮询 ${shop.sellerName || shop.shopCipher}: 会话 ${result.conversations}, 拉取 ${result.fetched}, 新增 ${result.saved}${result.errors.length ? `, 错误 ${result.errors.length}` : ''}`)
  return result
}

export { API_BASE }
