import { isIP } from 'node:net'
import type { Pool } from 'pg'
import type { PoolClient } from 'pg'

function parsePostgresInetAddress(
  address: string,
): { address: string; family: 4 | 6; prefix: number | null } | null {
  const parts = address.split('/')
  if (parts.length > 2) {
    return null
  }

  const [ipAddress, prefix] = parts
  const family = isIP(ipAddress)
  if (family !== 4 && family !== 6) {
    return null
  }

  let prefixLength: number | null = null
  if (prefix !== undefined) {
    if (
      !/^\d+$/.test(prefix) ||
      Number(prefix) > (family === 4 ? 32 : 128)
    ) {
      return null
    }
    prefixLength = Number(prefix)
  }

  return { address: ipAddress, family, prefix: prefixLength }
}

function parseIpv6Bytes(address: string): number[] | null {
  const halves = address.toLowerCase().split('::')
  if (halves.length > 2) {
    return null
  }

  const parseHalf = (half: string): number[] | null => {
    if (!half) {
      return []
    }

    const groups = half.split(':')
    const values: number[] = []
    for (let index = 0; index < groups.length; index += 1) {
      const group = groups[index]
      if (group.includes('.')) {
        if (index !== groups.length - 1 || isIP(group) !== 4) {
          return null
        }
        const ipv4Bytes = group.split('.').map(Number)
        values.push(
          (ipv4Bytes[0] << 8) | ipv4Bytes[1],
          (ipv4Bytes[2] << 8) | ipv4Bytes[3],
        )
      } else {
        values.push(Number.parseInt(group, 16))
      }
    }
    return values
  }

  const left = parseHalf(halves[0])
  const right = parseHalf(halves[1] ?? '')
  if (!left || !right) {
    return null
  }

  const missingGroups = 8 - left.length - right.length
  if (
    (halves.length === 1 && missingGroups !== 0) ||
    (halves.length === 2 && missingGroups < 1)
  ) {
    return null
  }

  return [...left, ...Array(missingGroups).fill(0), ...right].flatMap(
    (group) => [group >> 8, group & 0xff],
  )
}

function isIpv4Loopback(address: string): boolean {
  return isIP(address) === 4 && Number(address.split('.')[0]) === 127
}

function isIpv4MappedLoopback(address: string): boolean {
  const bytes = parseIpv6Bytes(address)
  return Boolean(
    bytes &&
      bytes.length === 16 &&
      bytes.slice(0, 10).every((byte) => byte === 0) &&
      bytes[10] === 0xff &&
      bytes[11] === 0xff &&
      bytes[12] === 127,
  )
}

export function isLoopbackPostgresAddress(
  address: string | null | undefined,
): boolean {
  if (!address) {
    return false
  }

  const parsed = parsePostgresInetAddress(address)
  if (!parsed) {
    return false
  }

  if (parsed.family === 4) {
    return (
      isIpv4Loopback(parsed.address) &&
      (parsed.prefix === null || parsed.prefix >= 8)
    )
  }

  return (
    (parsed.address.toLowerCase() === '::1' &&
      (parsed.prefix === null || parsed.prefix === 128)) ||
    (isIpv4MappedLoopback(parsed.address) &&
      (parsed.prefix === null || parsed.prefix >= 104))
  )
}

export async function assertLoopbackPostgresTarget(pool: Pool): Promise<void> {
  const result = await pool.query<{ server_address: string | null }>(
    'SELECT inet_server_addr()::text AS server_address',
  )

  if (!isLoopbackPostgresAddress(result.rows[0]?.server_address)) {
    throw new Error(
      'The connected PostgreSQL server is not on a loopback interface; refusing the operation.',
    )
  }
}

export async function assertDisposableMigrationTarget(
  pool: Pool | PoolClient,
): Promise<{ databaseName: string; serverAddress: string }> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'The local migration CLI refuses production execution.',
    )
  }
  if (process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION !== '1') {
    throw new Error(
      'Set ALLOW_DISPOSABLE_DATABASE_MIGRATION=1 only for an explicitly disposable local database.',
    )
  }
  if (process.env.DISPOSABLE_MIGRATION_DB_NAME?.trim()) {
    // Exact database-name opt-in is verified below.
  } else {
    throw new Error(
      'DISPOSABLE_MIGRATION_DB_NAME must name the explicitly disposable database.',
    )
  }

  const result = await pool.query<{
    database_name: string
    server_address: string | null
  }>(
    `SELECT current_database() AS database_name,
            inet_server_addr()::text AS server_address`,
  )
  const databaseName = result.rows[0]?.database_name
  const serverAddress = result.rows[0]?.server_address
  if (!databaseName || !serverAddress) {
    throw new Error(
      'Could not verify the actual database name and server address.',
    )
  }
  if (
    databaseName !== process.env.DISPOSABLE_MIGRATION_DB_NAME
  ) {
    throw new Error(
      'The connected database does not match DISPOSABLE_MIGRATION_DB_NAME.',
    )
  }
  if (!isLoopbackPostgresAddress(serverAddress)) {
    throw new Error(
      'The connected PostgreSQL server is not a verified loopback target.',
    )
  }
  return { databaseName, serverAddress }
}
