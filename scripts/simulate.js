const crypto = require('crypto')

const base = process.env.BASE_URL || 'http://localhost:3000'
const secret = process.env.WEBHOOK_SECRET || 'whsec_aiopen_r2_test'
const near = { lat: 24.45, lng: 54.37 }
const spread = () => ({ lat: near.lat + (Math.random() - 0.5) / 50, lng: near.lng + (Math.random() - 0.5) / 50 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(path, token, body, headers = {}, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
    body: typeof body === 'string' ? body : body && JSON.stringify(body),
  })
  return res.json()
}

async function main() {
  const actors = await call('/api/eval/actors', '', { riders: 100, restaurants: 10, customers: 50, near, rider_capacity: 2 })
  const ping = (r) => call(`/api/riders/${r.id}/location`, r.token, spread())
  await Promise.all(actors.riders.map(ping))
  const timer = setInterval(() => actors.riders.forEach((r) => ping(r).catch(() => {})), 5000)

  const orders = await Promise.all(Array.from({ length: 200 }, async (_, i) => {
    const restaurant = actors.restaurants[i % 10]
    const customer = actors.customers[i % 50]
    const order = await call('/api/orders', customer.token,
      { restaurant_id: restaurant.id, items: [{ name: 'Meal', qty: 1, price: 30 }], dropoff: spread() },
      { 'idempotency-key': crypto.randomUUID() })
    const body = JSON.stringify({ id: crypto.randomUUID(), type: 'payment.succeeded', data: { order_id: order.id, amount: 30 } })
    const t = Math.floor(Date.now() / 1000)
    const v1 = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
    await call('/api/payments/webhook', '', body, { 'x-signature': `t=${t},v1=${v1}` })
    for (const status of ['ACCEPTED', 'READY']) await call(`/api/orders/${order.id}/status`, restaurant.token, { status })
    return order.id
  }))

  const assigned = new Map()
  for (let round = 0; round < 60 && assigned.size < orders.length; round++) {
    await wait(1000)
    await Promise.all(actors.riders.map(async (rider) => {
      const { offers } = await call(`/api/riders/${rider.id}/offers`, rider.token)
      for (const offer of offers) {
        const order = await call(`/api/riders/${rider.id}/offers/${offer.offer_id}/accept`, rider.token, undefined, {}, 'POST')
        if (order.error) continue
        if (assigned.has(order.id)) console.log('DOUBLE ASSIGNMENT', order.id)
        assigned.set(order.id, rider.id)
        for (const status of ['PICKED_UP', 'DELIVERED']) await call(`/api/orders/${order.id}/status`, rider.token, { status })
      }
    }))
    console.log(`assigned ${assigned.size}/${orders.length}`)
  }
  clearInterval(timer)
}

main()
