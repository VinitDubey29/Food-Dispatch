const crypto = require('crypto')

const users = new Map()
const orders = new Map()
const offers = new Map()
const riders = new Map()
const idempotency = new Map()
const events = new Set()
const queue = []
const listeners = new Map()

const newId = (prefix) => prefix + '_' + crypto.randomBytes(8).toString('hex')

module.exports = { users, orders, offers, riders, idempotency, events, queue, listeners, newId }
