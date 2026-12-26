const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { users, riders, newId } = require('./store')
const { fail } = require('./errors')

const secret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex')
const roles = ['customer', 'restaurant', 'rider']

const sign = (user) => jwt.sign({ id: user.id, role: user.role }, secret, { expiresIn: '7d' })

const hash = (password, salt) => crypto.scryptSync(password, salt, 32).toString('hex')

function createUser(role, extra = {}) {
  const user = { id: newId(role), role, ...extra }
  users.set(user.id, user)
  if (role === 'rider') riders.set(user.id, { id: user.id, capacity: extra.capacity || 2, lastSeen: 0 })
  return user
}

function register({ email, password, role, location }) {
  if (typeof email !== 'string' || !email.includes('@')) fail(400, 'VALIDATION_ERROR', 'valid email is required')
  if (typeof password !== 'string' || password.length < 6) fail(400, 'VALIDATION_ERROR', 'password needs 6 or more characters')
  if (!roles.includes(role)) fail(400, 'VALIDATION_ERROR', 'role must be customer, restaurant or rider')
  if ([...users.values()].some((u) => u.email === email)) fail(409, 'EMAIL_TAKEN', 'email already registered')
  const salt = crypto.randomBytes(16).toString('hex')
  const user = createUser(role, { email, salt, password: hash(password, salt), location })
  return { id: user.id, role, token: sign(user) }
}

function login({ email, password }) {
  if (process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
    return { id: 'admin', role: 'admin', token: sign({ id: 'admin', role: 'admin' }) }
  }
  const user = [...users.values()].find((u) => u.email === email)
  if (!user || typeof password !== 'string' || hash(password, user.salt) !== user.password) {
    fail(401, 'BAD_LOGIN', 'wrong email or password')
  }
  return { id: user.id, role: user.role, token: sign(user) }
}

const allow = (...allowed) => (req, res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token
  try {
    req.user = jwt.verify(token, secret)
  } catch {
    return fail(401, 'UNAUTHORIZED', 'missing or invalid token')
  }
  if (allowed.length && !allowed.includes(req.user.role)) fail(403, 'FORBIDDEN', 'you cannot do this')
  next()
}

module.exports = { sign, createUser, register, login, allow }
