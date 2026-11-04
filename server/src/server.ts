import { markExpiredAccessRequests, createApp } from './index.js'

const app = createApp()

void markExpiredAccessRequests().catch((error: unknown) => {
  console.error('Failed to mark expired access requests:', error)
})
setInterval(() => {
  void markExpiredAccessRequests().catch((error: unknown) => {
    console.error('Failed to mark expired access requests:', error)
  })
}, 60_000)

app.listen(Number(process.env.PORT) || 3000, () => {
  console.log('Haseen API is listening.')
})
