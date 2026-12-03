import 'dotenv/config'
import { Pool } from 'pg'

function getRequiredEnv(name: string): string {
  const value = process.env[name]

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`)
  }

  return value
}

function getIntegerEnv(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const rawValue = process.env[name]
  if (rawValue === undefined) return fallback

  const value = Number(rawValue)
  if (
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}.`,
    )
  }
  return value
}

const sslSetting =
  process.env.DB_SSL ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false')
if (sslSetting !== 'true' && sslSetting !== 'false') {
  throw new Error('DB_SSL must be either true or false.')
}
if (process.env.NODE_ENV === 'production' && sslSetting !== 'true') {
  throw new Error('DB_SSL=true is required in production.')
}

export const pool = new Pool({
  host: process.env.DB_HOST ?? 'localhost',
  port: getIntegerEnv('DB_PORT', 5432, 1, 65535),
  database: getRequiredEnv('DB_NAME'),
  user: getRequiredEnv('DB_USER'),
  password: getRequiredEnv('DB_PASSWORD'),
  max: getIntegerEnv('DB_POOL_MAX', 20, 1, 100),
  connectionTimeoutMillis: getIntegerEnv(
    'DB_CONNECTION_TIMEOUT_MS',
    10_000,
    1,
    120_000,
  ),
  idleTimeoutMillis: getIntegerEnv('DB_IDLE_TIMEOUT_MS', 30_000, 1, 600_000),
  ...(sslSetting === 'true'
    ? { ssl: { rejectUnauthorized: true } }
    : {}),
})

pool.on('error', (error: Error) => {
  console.error('Unexpected error from an idle PostgreSQL client:', error)
})