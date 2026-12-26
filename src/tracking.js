const { orders, riders, listeners } = require('./store')
const { distanceKm } = require('./location')

const speedKmh = 20

function eta(order) {
  const rider = riders.get(order.rider_id)
  if (!rider?.location || ['DELIVERED', 'CANCELLED'].includes(order.status)) return null
  const km = order.status === 'PICKED_UP'
    ? distanceKm(rider.location, order.dropoff)
    : distanceKm(rider.location, order.pickup) + distanceKm(order.pickup, order.dropoff)
  return Math.round((km / speedKmh) * 3600)
}

const view = (order) => ({
  id: order.id,
  status: order.status,
  total: order.total,
  paid: order.paid,
  customer_id: order.customer_id,
  restaurant_id: order.restaurant_id,
  rider_id: order.rider_id,
  items: order.items,
  eta_seconds: eta(order),
})

const snapshot = (order) => ({
  ...view(order),
  rider_location: riders.get(order.rider_id)?.location || null,
})

function publish(order, type) {
  for (const res of listeners.get(order.id) || []) {
    res.write(`event: ${type}\ndata: ${JSON.stringify(snapshot(order))}\n\n`)
  }
}

function publishRider(riderId) {
  for (const orderId of listeners.keys()) {
    const order = orders.get(orderId)
    if (order.rider_id === riderId && !['DELIVERED', 'CANCELLED'].includes(order.status)) publish(order, 'location')
  }
}

function subscribe(order, req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  if (!listeners.has(order.id)) listeners.set(order.id, new Set())
  listeners.get(order.id).add(res)
  res.write(`event: status\ndata: ${JSON.stringify(snapshot(order))}\n\n`)
  const beat = setInterval(() => res.write(': ping\n\n'), 15000)
  req.on('close', () => {
    clearInterval(beat)
    listeners.get(order.id)?.delete(res)
    if (!listeners.get(order.id)?.size) listeners.delete(order.id)
  })
}

module.exports = { view, eta, publish, publishRider, subscribe }
