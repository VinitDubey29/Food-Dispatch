const crypto = require('crypto')
const { orders, events } = require('./store')
const { fail } = require('./errors')
const { publish } = require('./tracking')

const secret = process.env.WEBHOOK_SECRET || 'whsec_aiopen_r2_test'

function verify(header, rawBody) {
  const parts = Object.fromEntries((header || '').split(',').map((p) => p.split('=')))
  if (!/^\d+$/.test(parts.t || '') || !parts.v1) fail(401, 'BAD_SIGNATURE', 'signature header is missing or broken')
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.`).update(rawBody || '').digest('hex')
  const same = parts.v1.length === expected.length && crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected))
  if (!same) fail(401, 'BAD_SIGNATURE', 'signature does not match')
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) fail(401, 'OLD_SIGNATURE', 'signature is too old')
}

function handle({ id, type, data }) {
  if (!id || !type || !data?.order_id) fail(400, 'VALIDATION_ERROR', 'id, type and data.order_id are required')
  if (events.has(id)) fail(409, 'DUPLICATE_EVENT', 'event was already processed')
  if (type !== 'payment.succeeded') fail(400, 'VALIDATION_ERROR', 'unknown event type')
  const order = orders.get(data.order_id)
  if (!order) fail(404, 'NOT_FOUND', 'order not found')
  if (data.amount !== order.total) fail(400, 'AMOUNT_MISMATCH', 'amount does not match order total')
  if (order.status === 'CANCELLED') fail(409, 'ORDER_CANCELLED', 'order is cancelled')
  events.add(id)
  order.paid = true
  publish(order, 'status')
}

module.exports = { verify, handle }
