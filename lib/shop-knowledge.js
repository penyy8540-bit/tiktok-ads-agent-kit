/**
 * 客服知识库（规则版）：把买家常问的问题映射到标准答案。
 *
 * 这里先用「关键词 + 语言」的规则打分，不依赖任何外部模型：
 *  - 输入：买家消息文本 + 店铺信息（可选）
 *  - 输出：{ answer, confidence, hits, lang }
 *
 * 后续接 LLM 时，把这个模块当成「检索层」，把 hits 作为上下文注入即可。
 */

const KB = [
  {
    id: 'shipping-time',
    lang: ['en', 'de'],
    intent: '物流时效',
    keywords: {
      en: ['when', 'ship', 'shipped', 'shipping', 'delivery', 'tracking', 'dispatch', 'arrive', 'how long'],
      de: ['wann', 'versand', 'lieferung', 'sendung', 'tracking', 'dauert', 'ankunft'],
    },
    answer: {
      en: 'Thanks for reaching out! Orders are usually dispatched within 24 hours (Mon–Fri). Once shipped, UK delivery takes 2–4 working days and tracking updates within 24 hours. If your order shows no update after 3 working days, just reply here and we will chase the carrier for you.',
      de: 'Vielen Dank für Ihre Nachricht! Bestellungen werden in der Regel innerhalb von 24 Stunden (Mo–Fr) versendet. Die Lieferung dauert 2–4 Werktage und das Tracking aktualisiert sich innerhalb von 24 Stunden. Sollte sich nach 3 Werktagen nichts ändern, antworten Sie einfach hier – wir haken beim Versanddienstleister nach.',
    },
  },
  {
    id: 'order-status',
    lang: ['en', 'de'],
    intent: '订单状态',
    keywords: {
      en: ['my order', 'order number', 'where is my order', 'not shipped', 'still processing', 'status'],
      de: ['meine bestellung', 'bestellnummer', 'wo ist meine', 'noch nicht versendet', 'status'],
    },
    answer: {
      en: 'I can check that for you. Please confirm your order number (it starts with 577…) and I will look up the current fulfilment status right away.',
      de: 'Das prüfe ich gern für Sie. Bitte bestätigen Sie Ihre Bestellnummer (beginnt mit 577…) – dann sehe ich sofort den aktuellen Status nach.',
    },
  },
  {
    id: 'washable',
    lang: ['en', 'de'],
    intent: '清洁/保养',
    keywords: {
      en: ['wash', 'washable', 'clean', 'dishwasher', 'waterproof', 'machine wash'],
      de: ['waschen', 'spülmaschine', 'reinigen', 'wasserfest'],
    },
    answer: {
      en: 'Most of our kitchen gadgets can be wiped with a damp cloth; removable parts are dishwasher-safe on the top rack unless the manual states otherwise. Please avoid submerging the motor base. If you tell me which product you have, I can confirm the exact cleaning method.',
      de: 'Die meisten unserer Küchenhelfer lassen sich mit einem feuchten Tuch reinigen; abnehmbare Teile sind – sofern die Anleitung nichts anderes sagt – spülmaschinengeeignet (oberes Fach). Bitte tauchen Sie das Motorgehäuse nicht unter Wasser. Wenn Sie mir das Produkt nennen, bestätige ich die genaue Reinigungsart.',
    },
  },
  {
    id: 'return-policy',
    lang: ['en', 'de'],
    intent: '退换货',
    keywords: {
      en: ['return', 'refund', 'exchange', 'broken', 'damaged', 'defective', 'money back'],
      de: ['rücksendung', 'rückgabe', 'erstattung', 'umtausch', 'defekt', 'kaputt', 'beschädigt'],
    },
    answer: {
      en: 'I am sorry about that. We accept returns within 30 days of delivery for unused items in original packaging. For a damaged or faulty item, please send a photo of the product and the outer packaging — we will arrange a replacement or refund once confirmed. Could you share a photo here?',
      de: 'Das tut mir leid. Innerhalb von 30 Tagen nach Lieferung nehmen wir unbenutzte Artikel in der Originalverpackung zurück. Bei beschädigten oder defekten Artikeln senden Sie uns bitte ein Foto des Produkts und der Verpackung – nach Prüfung veranlassen wir Ersatz oder Erstattung. Können Sie hier ein Foto teilen?',
    },
  },
  {
    id: 'invoice',
    lang: ['en', 'de'],
    intent: '发票',
    keywords: {
      en: ['invoice', 'receipt', 'vat', 'tax'],
      de: ['rechnung', 'beleg', 'mwst', 'steuer'],
    },
    answer: {
      en: 'Of course — I can send a VAT invoice. Please confirm the billing name and email address, and I will have it issued within 1 working day.',
      de: 'Gerne – ich kann eine Rechnung mit ausgewiesener MwSt. erstellen. Bitte bestätigen Sie Rechnungsname und E-Mail-Adresse, dann erstellen wir sie innerhalb eines Werktags.',
    },
  },
]

/** 粗略判断语言：统计德语/英语特征词命中数，德语胜出才算德语 */
export function detectLang(text) {
  const value = String(text || '').toLowerCase()
  const deWords = /\b(und|nicht|bitte|danke|wie|wann|meine|mein|bestellung|versand|lieferung|kann|können|ich|sie|wir|ist|sind|habe|hat|für|mit|auf|der|die|das|den|dem|eine|einen|spülmaschine|reinigen|rücksendung|rückgabe|rechnung|dauert|hallo|guten)\b/g
  const enWords = /\b(the|is|are|my|can|could|you|please|thanks|thank|order|ship|shipped|shipping|delivery|when|how|long|return|refund|exchange|wash|clean|damaged|broken|invoice)\b/g
  const deHits = (value.match(deWords) || []).length
  const enHits = (value.match(enWords) || []).length
  return deHits > enHits ? 'de' : 'en'
}

/**
 * 匹配知识库。
 * @param {string} text
 * @returns {{ answer: string, confidence: number, intent: string, hits: string[], lang: string }}
 */
export function matchKnowledge(text) {
  const value = String(text || '').toLowerCase()
  const lang = detectLang(value)
  let best = null
  for (const entry of KB) {
    const words = entry.keywords[lang] || entry.keywords.en || []
    const hits = words.filter((word) => value.includes(word))
    if (!hits.length) continue
    const score = Math.min(1, hits.length / Math.max(2, Math.min(3, words.length)))
    if (!best || score > best.score) best = { entry, score, hits }
  }
  if (!best) {
    return {
      answer: lang === 'de'
        ? 'Danke für Ihre Nachricht! Ich schaue mir Ihr Anliegen an und melde mich in Kürze mit einer genauen Antwort.'
        : 'Thanks for reaching out! I am looking into your question and will get back to you shortly with a precise answer.',
      confidence: 0.25,
      intent: '未命中知识库（建议转人工）',
      hits: [],
      lang,
    }
  }
  return {
    answer: best.entry.answer[lang] || best.entry.answer.en,
    confidence: Number(Math.min(0.95, 0.55 + best.score * 0.4).toFixed(2)),
    intent: best.entry.intent,
    hits: best.hits,
    lang,
  }
}

/** 知识库条目（给管理页展示用） */
export function listKnowledge() {
  return KB.map((entry) => ({ id: entry.id, intent: entry.intent, keywords: entry.keywords.en.length + entry.keywords.de.length }))
}
