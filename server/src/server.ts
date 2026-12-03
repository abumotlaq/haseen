import { markExpiredAccessRequests, createApp } from './index.js'
import { pool } from './db.js'

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.')
}

const app = createApp()
const expirationSweep = setInterval(() => {
  void markExpiredAccessRequests().catch((error: unknown) => {
    console.error('Failed to mark expired access requests:', error)
  })
}, 60_000)

void markExpiredAccessRequests().catch((error: unknown) => {
  console.error('Failed to mark expired access requests:', error)
})

const server = app.listen(port, () => {
  console.log('Haseen API is listening.')
})

server.on('error', (error: Error) => {
 console.error('Failed to start the Haseen API server:', error)
 process.exitCode = 1
 clearInterval(expirationSweep)
 void pool.end().catch((poolError: unknown) => {
   console.error('Failed to close the PostgreSQL pool after startup error:', poolError)
 })
})

let shutdownStarted = false
async function shutdown(signal: string): Promise<void> {
 if (shutdownStarted) return
 shutdownStarted = true
 console.log(`Received ${signal}; shutting down the Haseen API.`)
 clearInterval(expirationSweep)

 const forceCloseTimer = setTimeout(() => {
   server.closeAllConnections()
 }, 10_000)
 forceCloseTimer.unref()

 await new Promise<void>((resolve, reject) => {
   server.close((error) => {
     if (error) reject(error)
     else resolve()
   })
 })
 clearTimeout(forceCloseTimer)
 await pool.end()
 console.log('Haseen API shutdown completed.')
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
 process.once(signal, () => {
   void shutdown(signal).catch((error: unknown) => {
     console.error('Failed to shut down the Haseen API cleanly:', error)
     process.exitCode = 1
     server.closeAllConnections()
     void pool.end().catch((poolError: unknown) => {
       console.error('Failed to close the PostgreSQL pool:', poolError)
     })
   })
 })
}
