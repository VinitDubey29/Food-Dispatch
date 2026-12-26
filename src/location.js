const { riders } = require('./store')

const cells = new Map()
const size = 0.01
const offlineAfter = 60000

const cellKey = (x, y) => x + ':' + y
const cellOf = (p) => cellKey(Math.floor(p.lat / size), Math.floor(p.lng / size))

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

function save(rider, point) {
  const key = cellOf(point)
  if (rider.cell && rider.cell !== key) cells.get(rider.cell)?.delete(rider.id)
  if (!cells.has(key)) cells.set(key, new Set())
  cells.get(key).add(rider.id)
  Object.assign(rider, { cell: key, location: point, lastSeen: Date.now() })
}

const isOnline = (rider) => Date.now() - rider.lastSeen < offlineAfter

function nearby(point, radiusKm) {
  const x = Math.floor(point.lat / size)
  const y = Math.floor(point.lng / size)
  const stepX = Math.ceil(radiusKm / 111 / size)
  const stepY = Math.ceil(radiusKm / (111 * Math.max(Math.cos((point.lat * Math.PI) / 180), 0.1)) / size)
  const found = []
  for (let i = -stepX; i <= stepX; i++) {
    for (let j = -stepY; j <= stepY; j++) {
      for (const id of cells.get(cellKey(x + i, y + j)) || []) {
        const rider = riders.get(id)
        const km = distanceKm(point, rider.location)
        if (isOnline(rider) && km <= radiusKm) found.push({ rider, km })
      }
    }
  }
  return found.sort((a, b) => a.km - b.km).map((item) => item.rider)
}

module.exports = { save, nearby, isOnline, distanceKm }
