process.env.ENABLE_EVAL = 'true'
process.env.OFFER_TIMEOUT_MS = '300'

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')
const app = require('../src/app')
const { runWorker } = require('../src/dispatch')

const near = { lat: 24.45, lng: 54.37 }
let server, base

test.before(() => {
  server = app.listen(0)
  base = `http://localhost:${server.address().port}`
})
test.after(() => server.close())

async function call(path, { token, body, headers, method = body ? 'POST' : 'GET' } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: typeof body === 'string' ? body : body && JSON.stringify(body),
  })
  return { status: res.status, data: await res.json() }
}

function pay(orderId, amount, eventId) {
  const body = JSON.stringify({ id: eventId, type: 'payment.succeeded', data: { order_id: orderId, amount } })
  const t = Math.floor(Date.now() / 1000)
  const v1 = crypto.createHmac('sha256', 'whsec_aiopen_r2_test').update(`${t}.${body}`).digest('hex')
  return call('/api/payments/webhook', { body, headers: { 'x-signature': `t=${t},v1=${v1}` } })
}

test('payment, idempotency and dispatch races', async () => {
  const { data } = await call('/api/eval/actors', { body: { riders: 3, restaurants: 1, customers: 1, near, rider_capacity: 2 } })
  const [customer] = data.customers
  const [restaurant] = data.restaurants
  for (const rider of data.riders) await call(`/api/riders/${rider.id}/location`, { token: rider.token, body: near })

  const ids = []
  for (let i = 0; i < 8; i++) {
    const request = { token: customer.token, headers: { 'idempotency-key': 'k' + i }, body: { restaurant_id: restaurant.id, items: [{ name: 'Food', qty: 1, price: 20 }] } }
    const first = await call('/api/orders', request)
    const second = await call('/api/orders', request)
    assert.strictEqual(first.data.id, second.data.id)
    ids.push(first.data.id)
    const status = (s) => call(`/api/orders/${first.data.id}/status`, { token: restaurant.token, body: { status: s } })
    assert.strictEqual((await status('ACCEPTED')).status, 409)
    assert.strictEqual((await pay(first.data.id, 20, 'evt' + i)).status, 200)
    assert.strictEqual((await pay(first.data.id, 20, 'evt' + i)).status, 409)
    await status('ACCEPTED')
    assert.strictEqual((await status('READY')).data.status, 'READY')
  }

  runWorker()
  const getOffers = async (r) => (await call(`/api/riders/${r.id}/offers`, { token: r.token })).data.offers
  const accept = (r, o) => call(`/api/riders/${r.id}/offers/${o.offer_id}/accept`, { token: r.token, method: 'POST' })

  const all = []
  for (const rider of data.riders) for (const offer of await getOffers(rider)) all.push({ rider, offer })
  assert.strictEqual(all.length, 6)
  assert.strictEqual(new Set(all.map((a) => a.offer.order_id)).size, 6)
  const results = await Promise.all(all.map((a) => accept(a.rider, a.offer)))
  assert.ok(results.every((r) => r.status === 200))

  const owned = {}
  for (const r of results) owned[r.data.rider_id] = (owned[r.data.rider_id] || 0) + 1
  assert.ok(Object.values(owned).every((n) => n <= 2))
})

test('late accept is refused', async () => {
  const { data } = await call('/api/eval/actors', { body: { riders: 1, restaurants: 1, customers: 1, near: { lat: 10, lng: 10 } } })
  const [rider] = data.riders
  const [restaurant] = data.restaurants
  await call(`/api/riders/${rider.id}/location`, { token: rider.token, body: { lat: 10, lng: 10 } })
  const { data: order } = await call('/api/orders', { token: data.customers[0].token, headers: { 'idempotency-key': 'late' }, body: { restaurant_id: restaurant.id, items: [{ name: 'Tea', price: 5 }] } })
  await pay(order.id, 5, 'evt_late')
  for (const status of ['ACCEPTED', 'READY']) await call(`/api/orders/${order.id}/status`, { token: restaurant.token, body: { status } })
  runWorker()
  const { data: list } = await call(`/api/riders/${rider.id}/offers`, { token: rider.token })
  await new Promise((r) => setTimeout(r, 400))
  const late = await call(`/api/riders/${rider.id}/offers/${list.offers[0].offer_id}/accept`, { token: rider.token, method: 'POST' })
  assert.strictEqual(late.status, 410)
})
