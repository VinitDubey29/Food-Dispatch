const crypto = require('crypto')
const { users, orders, offers, idempotency, queue, newId } = require('./store')
const { fail, checkPoint } = require('./errors')
const { publish } = require('./tracking')

const next = { PLACED: 'ACCEPTED', ACCEPTED: 'READY', READY: 'PICKED_UP', PICKED_UP: 'DELIVERED' }
const cancelRules = {
  customer: ['PLACED'],
  restaurant: ['PLACED', 'ACCEPTED'],
  admin: ['PLACED', 'ACCEPTED', 'READY'],
}

function readItems(body) {
  if (!Array.isArray(body.items) || !body.items.length) fail(400, 'VALIDATION_ERROR', 'items are required')
  for (const item of body.items) {
    const qty = item.qty ?? item.quantity ?? 1
    if (!Number.isInteger(qty) || qty < 1) fail(400, 'VALIDATION_ERROR', 'quantity must be a positive whole number')
    if (item.price !== undefined && !(item.price >= 0)) fail(400, 'VALIDATION_ERROR', 'price cannot be negative')
  }
  const sum = body.items.reduce((s, i) => s + (i.price || 0) * (i.qty ?? i.quantity ?? 1), 0)
  const total = sum || body.total
  if (!(total > 0)) fail(400, 'VALIDATION_ERROR', 'total must be more than zero')
  return { items: body.items, total }
}

function create(customerId, key, body) {
  if (!key) fail(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required')
  const scope = customerId + ':' + key
  const bodyHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')
  const old = idempotency.get(scope)
  if (old) {
    if (old.bodyHash !== bodyHash) fail(409, 'IDEMPOTENCY_CONFLICT', 'key was used with a different body')
    return { order: orders.get(old.orderId), created: false }
  }
  const restaurant = users.get(body.restaurant_id)
  if (restaurant?.role !== 'restaurant') fail(400, 'VALIDATION_ERROR', 'restaurant_id is not valid')
  const dropoff = checkPoint(body.dropoff || body.location || users.get(customerId)?.location)
  const order = {
    id: newId('order'),
    customer_id: customerId,
    restaurant_id: restaurant.id,
    ...readItems(body),
    pickup: checkPoint(restaurant.location),
    dropoff,
    status: 'PLACED',
    paid: false,
    rider_id: null,
    tried: new Set(),
    history: { PLACED: Date.now() },
  }
  orders.set(order.id, order)
  idempotency.set(scope, { bodyHash, orderId: order.id })
  return { order, created: true }
}

function find(orderId, user) {
  const order = orders.get(orderId)
  if (!order) fail(404, 'NOT_FOUND', 'order not found')
  const owner = { customer: order.customer_id, restaurant: order.restaurant_id, rider: order.rider_id }
  if (user.role !== 'admin' && owner[user.role] !== user.id) fail(403, 'FORBIDDEN', 'this is not your order')
  return order
}

function changeStatus(orderId, user, status) {
  const order = find(orderId, user)
  if (status === 'CANCELLED') {
    if (!cancelRules[user.role]?.includes(order.status)) fail(409, 'ILLEGAL_TRANSITION', `cannot cancel from ${order.status}`)
    for (const offer of offers.values()) {
      if (offer.order_id === order.id && offer.state === 'PENDING') offer.state = 'EXPIRED'
    }
  } else {
    if (next[order.status] !== status) fail(409, 'ILLEGAL_TRANSITION', `cannot move from ${order.status} to ${status}`)
    const actor = ['ACCEPTED', 'READY'].includes(status) ? 'restaurant' : 'rider'
    if (![actor, 'admin'].includes(user.role)) fail(403, 'FORBIDDEN', `only the ${actor} can set ${status}`)
    if (status === 'ACCEPTED' && !order.paid) fail(409, 'PAYMENT_PENDING', 'order is not paid yet')
    if (status === 'PICKED_UP' && !order.rider_id) fail(409, 'NO_RIDER', 'no rider is assigned yet')
  }
  order.status = status
  order.history[status] = Date.now()
  if (status === 'READY') queue.push(order.id)
  publish(order, 'status')
  return order
}

module.exports = { create, find, changeStatus }
