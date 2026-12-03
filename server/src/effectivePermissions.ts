export interface PermissionQueryExecutor {
  query(
    queryText: string,
    values?: unknown[],
  ): Promise<{ rows: Array<{ permission_id: string }> }>
}

export async function loadEffectivePermissions(
  database: PermissionQueryExecutor,
  userId: string,
  roleName: string,
): Promise<string[]> {
  const result = await database.query(
    `SELECT permission_id
     FROM role_permissions
     WHERE role_name = $1
     UNION
     SELECT permission_id
     FROM user_permission_assignments
     WHERE user_id = $2
       AND revoked_at IS NULL
       AND starts_at <= NOW()
       AND (expires_at IS NULL OR expires_at > NOW())`,
    [roleName, userId],
  )
  return result.rows.map((row) => row.permission_id)
}
