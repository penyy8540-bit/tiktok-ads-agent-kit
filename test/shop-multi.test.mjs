import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { openStore } from '../lib/shop-store.js'
import { buildAuthorizeUrl, verifyWebhookSignature } from '../lib/shop-multi.js'
import { mapIncomingMessage } from '../lib/shop-cs.js'

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shop-store-test-'))

test('store persists shops and deduplicates messages by message_id', () => {
  const dir = tmpDir()
  const store = openStore(dir)
  store.upsertShop({
    shopCipher: 'CIPHER-A',
    shopId: '7494178074073728795',
    sellerName: 'SUPERLEX UK',
    accessToken: 'token-a',
    accessExpireAt: Date.now() + 3600_000,
    refreshToken: 'refresh-a',
  })
  assert.equal(store.listShops().length, 1)
  assert.equal(store.getShop('CIPHER-A').sellerName, 'SUPERLEX UK')

  const message = {
    messageId: 'm-1',
    shopCipher: 'CIPHER-A',
    conversationId: 'c-1',
    direction: 'in',
    type: 'text',
    content: 'hello',
    createTime: Date.now(),
  }
  assert.equal(store.saveMessage(message), true, 'first insert should be new')
  assert.equal(store.saveMessage(message), false, 'second insert should be ignored (dedupe)')
  assert.equal(store.countMessages(), 1)

  // 更新店铺（重新授权）不应产生重复行
  store.upsertShop({ shopCipher: 'CIPHER-A', sellerName: 'SUPERLEX UK (renamed)', accessToken: 'token-b' })
  assert.equal(store.listShops().length, 1)
  assert.equal(store.getShop('CIPHER-A').sellerName, 'SUPERLEX UK (renamed)')

  store.logWebhook({ eventType: 'NEW_MESSAGE', shopId: '7494178074073728795', verified: true, payload: '{"a":1}' })
  assert.equal(store.listWebhookLogs(5).length, 1)
  store.close()
})

test('buildAuthorizeUrl prefers service_id link and falls back to app_key link', () => {
  const withService = buildAuthorizeUrl({ appKey: 'k', serviceId: '7714098595733079809', redirectUri: 'http://127.0.0.1:8787/callback', state: 'st' })
  assert.match(withService.url, /^https:\/\/services\.tiktokshop\.com\/open\/authorize\?/)
  assert.match(withService.url, /service_id=7714098595733079809/)
  assert.match(withService.url, /state=st/)
  assert.equal(withService.state, 'st')

  const withoutService = buildAuthorizeUrl({ appKey: 'appkey123', redirectUri: 'http://127.0.0.1:8787/callback' })
  assert.match(withoutService.url, /^https:\/\/auth\.tiktok-shops\.com\/oauth\/authorize\?/)
  assert.match(withoutService.url, /app_key=appkey123/)
  assert.match(withoutService.url, /redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A8787%2Fcallback/)
})

test('verifyWebhookSignature follows HMAC-SHA256(appKey + body, appSecret)', () => {
  const appKey = 'test-app-key'
  const appSecret = 'test-app-secret'
  const body = JSON.stringify({ type: 'NEW_MESSAGE', shop_id: '123' })
  const expected = crypto.createHmac('sha256', appSecret).update(`${appKey}${body}`).digest('hex')

  assert.equal(verifyWebhookSignature({ appKey, appSecret, rawBody: body, header: expected }), true)
  assert.equal(verifyWebhookSignature({ appKey, appSecret, rawBody: body, header: `Bearer ${expected}` }), true)
  assert.equal(verifyWebhookSignature({ appKey, appSecret, rawBody: body, header: 'deadbeef' }), false)
  assert.equal(verifyWebhookSignature({ appKey, appSecret, rawBody: body + 'x', header: expected }), false, 'tampered body must fail')
  assert.equal(verifyWebhookSignature({ appKey, appSecret: '', rawBody: body, header: expected }), false, 'no secret -> fail')
})

test('mapIncomingMessage tolerates different field names and second-based timestamps', () => {
  const mapped = mapIncomingMessage({ id: 'mid-1', text: '你好', sender_id: 'buyer-1', create_time: 1_700_000_000 }, { shopCipher: 'C-A', conversationId: 'c-1' })
  assert.equal(mapped.messageId, 'mid-1')
  assert.equal(mapped.content, '你好')
  assert.equal(mapped.shopCipher, 'C-A')
  assert.equal(mapped.createTime, 1_700_000_000_000, 'seconds should be converted to ms')
  assert.equal(mapIncomingMessage({}, { shopCipher: 'C-A', conversationId: 'c-1' }), null)
})
