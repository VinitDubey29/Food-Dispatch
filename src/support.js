const { orders } = require('./store')
const { view } = require('./tracking')
const { find } = require('./orders')
const { fail } = require('./errors')

const minutesSince = (time) => Math.round((Date.now() - time) / 60000)

function delayReason(order) {
  const age = minutesSince(order.history[order.status])
  if (['DELIVERED', 'CANCELLED'].includes(order.status)) return 'NOT_ACTIVE'
  if (!order.paid) return 'PAYMENT_PENDING'
  if (order.status === 'PLACED' && age >= 5) return 'RESTAURANT_NOT_ACCEPTING'
  if (order.status === 'ACCEPTED' && age >= 20) return 'KITCHEN_SLOW'
  if (order.status === 'READY' && !order.rider_id && age >= 2) return 'NO_RIDER_AVAILABLE'
  if (order.status === 'READY' && order.rider_id && age >= 10) return 'RIDER_LATE_FOR_PICKUP'
  if (order.status === 'PICKED_UP' && age >= 30) return 'DELIVERY_SLOW'
  return 'NO_DELAY'
}

const getOrder = (order) => ({
  ...view(order),
  delay_reason: delayReason(order),
  minutes_in_status: minutesSince(order.history[order.status]),
})

function simpleAnswer(data) {
  const time = data.eta_seconds ? ` Expected in about ${Math.ceil(data.eta_seconds / 60)} minutes.` : ''
  const reason = data.delay_reason === 'NO_DELAY' ? ' No delay is detected.' : ` Delay check: ${data.delay_reason.replaceAll('_', ' ').toLowerCase()}.`
  return `Your order ${data.id} is ${data.status}.${time}${reason}`
}

async function callModel(messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-haiku-5-5',
      max_tokens: 1000,
      system: 'You are food delivery support. Always call get_order first. Answer only from its result. Never guess a status, time or reason.',
      tools: [{ name: 'get_order', description: 'Get live data of the customer order', input_schema: { type: 'object', properties: {} } }],
      messages,
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error('model request failed')
  return res.json()
}

async function aiAnswer(question, data) {
  const messages = [{ role: 'user', content: question }]
  let usedTool = false
  for (let turn = 0; turn < 3; turn++) {
    const reply = await callModel(messages)
    const calls = reply.content.filter((c) => c.type === 'tool_use')
    if (!calls.length) {
      const text = reply.content.filter((c) => c.type === 'text').map((c) => c.text).join(' ')
      return usedTool && text ? text : null
    }
    usedTool = true
    messages.push({ role: 'assistant', content: reply.content })
    messages.push({ role: 'user', content: calls.map((c) => ({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(data) })) })
  }
  return null
}

async function ask(user, { question, order_id }) {
  if (typeof question !== 'string' || !question.trim()) fail(400, 'VALIDATION_ERROR', 'question is required')
  const order = order_id
    ? find(order_id, user)
    : [...orders.values()].filter((o) => o.customer_id === user.id).pop()
  if (!order) fail(404, 'NOT_FOUND', 'no order found')
  const data = getOrder(order)
  let answer = null
  if (process.env.ANTHROPIC_API_KEY) answer = await aiAnswer(question, data).catch(() => null)
  return { answer: answer || simpleAnswer(data), order_id: data.id, status: data.status, delay_reason: data.delay_reason }
}

const delays = () =>
  [...orders.values()]
    .map((o) => ({ order_id: o.id, status: o.status, reason: delayReason(o) }))
    .filter((o) => !['NO_DELAY', 'NOT_ACTIVE'].includes(o.reason))

module.exports = { ask, delays }
