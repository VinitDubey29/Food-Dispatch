const { orders, offers, riders, queue, newId } = require('./store')
const { nearby } = require('./location')
const { publish } = require('./tracking')
const { fail } = require('./errors')

const offerTime = Number(process.env.OFFER_TIMEOUT_MS || 30000)
const radiusKm = Number(process.env.DISPATCH_RADIUS_KM || 5)

const activeCount = (riderId) =>
  [...orders.values()].filter((o) => o.rider_id === riderId && ['READY', 'PICKED_UP'].includes(o.status)).length

const pendingCount = (riderId) =>
  [...offers.values()].filter((o) => o.rider_id === riderId && o.state === 'PENDING').length

function expireOffers() {
  for (const offer of offers.values()) {
    if (offer.state === 'PENDING' && Date.now() >= offer.expires_at) offer.state = 'EXPIRED'
  }
}

function makeOffer(order) {
  const open = [...offers.values()].some((o) => o.order_id === order.id && o.state === 'PENDING')
  if (open) return
  const free = nearby(order.pickup, radiusKm)
    .filter((r) => activeCount(r.id) + pendingCount(r.id) < r.capacity)
  let rider = free.find((r) => !order.tried.has(r.id))
  if (!rider && free.length) {
    order.tried.clear()
    rider = free[0]
  }
  if (!rider) return
  order.tried.add(rider.id)
  const offer = { id: newId('offer'), order_id: order.id, rider_id: rider.id, state: 'PENDING', expires_at: Date.now() + offerTime }
  offers.set(offer.id, offer)
}

function runWorker() {
  expireOffers()
  for (const orderId of queue.splice(0)) {
    const order = orders.get(orderId)
    if (order.status !== 'READY' || order.rider_id) continue
    makeOffer(order)
    queue.push(orderId)
  }
}

function accept(riderId, offerId) {
  expireOffers()
  const offer = offers.get(offerId)
  if (!offer || offer.rider_id !== riderId) fail(404, 'NOT_FOUND', 'offer not found')
  const order = orders.get(offer.order_id)
  if (offer.state === 'ACCEPTED') return order
  if (offer.state === 'EXPIRED') fail(410, 'OFFER_EXPIRED', 'offer has timed out')
  if (order.status !== 'READY' || order.rider_id) fail(409, 'ORDER_TAKEN', 'order is no longer available')
  if (activeCount(riderId) >= riders.get(riderId).capacity) fail(409, 'CAPACITY_FULL', 'rider is at capacity')
  offer.state = 'ACCEPTED'
  order.rider_id = riderId
  publish(order, 'status')
  return order
}

module.exports = { runWorker, accept, activeCount }
