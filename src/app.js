const express = require('express')
const swagger = require('swagger-ui-express')
const { users, riders, offers } = require('./store')
const { AppError, fail, checkPoint } = require('./errors')
const auth = require('./auth')
const orders = require('./orders')
const dispatch = require('./dispatch')
const location = require('./location')
const tracking = require('./tracking')
const payments = require('./payments')
const support = require('./support')

const app = express()
app.use(express.json({ verify: (req, res, buf) => (req.rawBody = buf) }))
app.use((req, res, next) => {
  req.body = req.body || {}
  next()
})
app.use('/docs', swagger.serve, swagger.setup(require('./docs')))

const { allow } = auth

const ownRider = (req) => {
  if (req.user.id !== req.params.id) fail(403, 'FORBIDDEN', 'this is not your account')
  return riders.get(req.params.id) || fail(404, 'NOT_FOUND', 'rider not found')
}

app.get('/', (req, res) => res.redirect('/docs'))

app.post('/api/auth/register', (req, res) => res.status(201).json(auth.register(req.body)))
app.post('/api/auth/login', (req, res) => res.json(auth.login(req.body)))

app.post('/api/orders', allow('customer'), (req, res) => {
  const { order, created } = orders.create(req.user.id, req.get('Idempotency-Key'), req.body)
  res.status(created ? 201 : 200).json(tracking.view(order))
})

app.get('/api/orders/:id', allow(), (req, res) => res.json(tracking.view(orders.find(req.params.id, req.user))))

app.post('/api/orders/:id/status', allow(), (req, res) => {
  res.json(tracking.view(orders.changeStatus(req.params.id, req.user, req.body.status)))
})

app.get('/api/orders/:id/track', allow(), (req, res) => tracking.subscribe(orders.find(req.params.id, req.user), req, res))

app.post('/api/riders/:id/location', allow('rider'), (req, res) => {
  const rider = ownRider(req)
  location.save(rider, checkPoint(req.body))
  tracking.publishRider(rider.id)
  res.json({ ok: true })
})

app.get('/api/riders/:id/offers', allow('rider'), (req, res) => {
  const rider = ownRider(req)
  const list = [...offers.values()]
    .filter((o) => o.rider_id === rider.id && o.state === 'PENDING' && o.expires_at > Date.now())
    .map((o) => ({ offer_id: o.id, order_id: o.order_id }))
  res.json({ offers: list })
})

app.post('/api/riders/:id/offers/:offerId/accept', allow('rider'), (req, res) => {
  res.json(tracking.view(dispatch.accept(ownRider(req).id, req.params.offerId)))
})

app.post('/api/payments/webhook', (req, res) => {
  payments.verify(req.get('X-Signature'), req.rawBody)
  payments.handle(req.body)
  res.json({ ok: true })
})

app.post('/api/support/ask', allow('customer', 'admin'), async (req, res, next) => {
  try {
    res.json(await support.ask(req.user, req.body))
  } catch (error) {
    next(error)
  }
})

app.get('/api/admin/delays', allow('admin'), (req, res) => res.json({ delays: support.delays() }))

app.post('/api/eval/actors', (req, res) => {
  if (process.env.ENABLE_EVAL !== 'true') fail(404, 'NOT_FOUND', 'route not found')
  const near = checkPoint(req.body.near)
  const capacity = req.body.rider_capacity ?? 2
  if (!Number.isInteger(capacity) || capacity < 1) fail(400, 'VALIDATION_ERROR', 'rider_capacity must be 1 or more')
  const make = (role, count = 0, extra = {}) => {
    if (!Number.isInteger(count) || count < 0 || count > 1000) fail(400, 'VALIDATION_ERROR', `invalid ${role} count`)
    return Array.from({ length: count }, () => {
      const user = auth.createUser(role, { ...extra })
      return { id: user.id, token: auth.sign(user), ...(role === 'rider' && { capacity }) }
    })
  }
  res.json({
    riders: make('rider', req.body.riders, { capacity }),
    restaurants: make('restaurant', req.body.restaurants, { location: near }),
    customers: make('customer', req.body.customers, { location: near }),
  })
})

app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } }))

app.use((error, req, res, next) => {
  if (error instanceof AppError) return res.status(error.status).json({ error: { code: error.code, message: error.message } })
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'body is not valid JSON' } })
  console.error(error)
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'something went wrong' } })
})

module.exports = app
