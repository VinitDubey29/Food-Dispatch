class AppError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const fail = (status, code, message) => {
  throw new AppError(status, code, message)
}

const checkPoint = (point) => {
  const valid = point && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180
  if (!valid) fail(400, 'VALIDATION_ERROR', 'lat and lng must be valid numbers')
  return { lat: point.lat, lng: point.lng }
}

module.exports = { AppError, fail, checkPoint }
