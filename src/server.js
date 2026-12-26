const app = require('./app')
const { runWorker } = require('./dispatch')

setInterval(runWorker, 500)

const port = process.env.PORT || 3000
app.listen(port, () => console.log('running on port ' + port))
