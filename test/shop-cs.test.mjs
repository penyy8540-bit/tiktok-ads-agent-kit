import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openStore } from '../lib/shop-store.js'
import { matchKnowledge, detectLang, listKnowledge } from '../lib/shop-knowledge.js'

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cs-test-'))

test('detectLang distinguishes German and English', () => {
  assert.equal(detectLang('Wie lange dauert der Versand nach Berlin?'), 'de')
  assert.equal(detectLang('When will my order ship?'), 'en')
})

test('matchKnowledge hits shipping intent in English', () => {
  const match = matchKnowledge('Hi, my order has not been shipped yet, when will it arrive?')
  assert.equal(match.intent, '物流时效')
  assert.equal(match.lang, 'en')
  assert.ok(match.confidence >= 0.5)
  assert.match(match.answer, /dispatch/i)
  assert.ok(match.hits.length > 0)
})

test('matchKnowledge answers in German for German questions', () => {
  const match = matchKnowledge('Hallo, kann ich den Entsafter in der Spülmaschine reinigen?')
  assert.equal(match.lang, 'de')
  assert.equal(match.intent, '清洁/保养')
  assert.match(match.answer, /Spülmaschine/i)
})

test('matchKnowledge falls back to low confidence when nothing matches', () => {
  const match = matchKnowledge('Do you sell spare parts for model XZ-99?')
  assert.equal(match.confidence, 0.25)
  assert.match(match.intent, /未命中/)
})

test('listKnowledge returns intents with keyword counts', () => {
  const list = listKnowledge()
  assert.ok(list.length >= 4)
  assert.ok(list.every((item) => typeof item.intent === 'string' && item.keywords > 0))
})

test('store groups conversations and records replies', () => {
  const dir = tmpDir()
  const store = openStore(dir)
  store.saveMessage({ messageId: 'a1', shopCipher: 'S1', conversationId: 'c1', direction: 'in', content: 'hello', sender: 'buyer_a', createTime: Date.now() - 60000 })
  store.saveMessage({ messageId: 'a2', shopCipher: 'S1', conversationId: 'c1', direction: 'in', content: 'any update?', sender: 'buyer_a', createTime: Date.now() })
  store.saveMessage({ messageId: 'b1', shopCipher: 'S1', conversationId: 'c2', direction: 'in', content: 'german question', sender: 'buyer_b', createTime: Date.now() - 30000 })

  const conversations = store.listConversations()
  assert.equal(conversations.length, 2)
  assert.equal(conversations[0].conversationId, 'c1', 'most recent conversation first')
  assert.equal(conversations[0].total, 2)
  assert.equal(conversations[0].inbound, 2)
  assert.equal(conversations[0].lastMessage, 'any update?')

  store.saveReply({ shopCipher: 'S1', conversationId: 'c1', draft: 'draft text', finalText: 'sent text', confidence: 0.7, mode: 'manual', status: 'sent' })
  const replies = store.listReplies('c1')
  assert.equal(replies.length, 1)
  assert.equal(replies[0].finalText, 'sent text')
  assert.equal(replies[0].status, 'sent')
  store.close()
})
