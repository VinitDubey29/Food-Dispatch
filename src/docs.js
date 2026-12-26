const paths = {}

function add(method, path, summary, body, headers = []) {
  const params = [...path.matchAll(/{(\w+)}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }))
  for (const name of headers) params.push({ name, in: 'header', required: true, schema: { type: 'string' } })
  paths[path] = paths[path] || {}
  paths[path][method] = {
    summary,
    parameters: params,
    ...(body && { requestBody: { content: { 'application/json': { example: body } } } }),
    responses: { 200: { description: 'Success' }, default: { description: '{"error":{"code","message"}}' } },
  }
}

const point = { lat: 24.45, lng: 54.37 }

add('post', '/api/auth/register', 'Register', { email: 'a@b.com', password: 'secret1', role: 'customer', location: point })
add('post', '/api/auth/login', 'Login', { email: 'a@b.com', password: 'secret1' })
add('post', '/api/orders', 'Create order (customer)', { restaurant_id: 'restaurant_x', items: [{ name: 'Pizza', qty: 1, price: 40 }], dropoff: point }, ['Idempotency-Key'])
add('get', '/api/orders/{id}', 'Get order')
add('post', '/api/orders/{id}/status', 'Change status', { status: 'ACCEPTED' })
add('get', '/api/orders/{id}/track', 'Live tracking (SSE)')
add('post', '/api/riders/{id}/location', 'Rider location ping', point)
add('get', '/api/riders/{id}/offers', 'Pending offers')
add('post', '/api/riders/{id}/offers/{offerId}/accept', 'Accept offer')
add('post', '/api/payments/webhook', 'Payment webhook', { id: 'evt_1', type: 'payment.succeeded', data: { order_id: 'order_x', amount: 40 } }, ['X-Signature'])
add('post', '/api/support/ask', 'Ask support', { question: 'Where is my order?', order_id: 'order_x' })
add('get', '/api/admin/delays', 'Delay reasons (admin)')
add('post', '/api/eval/actors', 'Create test actors', { riders: 2, restaurants: 1, customers: 1, near: point, rider_capacity: 2 })

module.exports = {
  openapi: '3.0.0',
  info: { title: 'Food Dispatch API', version: '1.0.0' },
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  security: [{ bearer: [] }],
  paths,
}
