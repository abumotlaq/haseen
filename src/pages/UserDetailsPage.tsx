import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type{ User } from "../data/users";
import { permissions as permissionCatalogue } from "../data/permissions";
import {
  getDirectPermissionAssignments,
  grantDirectPermission,
  revokeDirectPermission,
  type DirectPermissionAssignment,
} from "../api/users";
import {
  getRoleLabel,
  getUserStatusLabel,
} from '../utils/arabicPresentation'

function UserDetailsPage({
  users,
  canManageDirectPermissions,
}: {
  users: User[];
  canManageDirectPermissions: boolean;
}) {
  const { userId } = useParams();
  const [assignments, setAssignments] = useState<DirectPermissionAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permissionId, setPermissionId] = useState<string>(
    permissionCatalogue[0]?.id ?? "",
  );
  const [grantType, setGrantType] = useState<"permanent" | "temporary">("permanent");
  const [expiresAt, setExpiresAt] = useState("");

  const user = users.find((user) => user.id === userId);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void getDirectPermissionAssignments(userId)
      .then((items) => {
        if (active) setAssignments(items);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل الصلاحيات.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

if (!user) {
  return (
    <>
      <h1>المستخدم غير موجود</h1>
      <p>المستخدم المطلوب غير موجود.</p>
    </>
  )
}

return (
  <>
    <h1>تفاصيل المستخدم</h1>

    <p>الاسم: <bdi dir="auto">{user.name}</bdi></p>
    <p>البريد الإلكتروني: <bdi dir="ltr">{user.email}</bdi></p>
    <p>الدور: {getRoleLabel(user.role)}</p>
    <p>الحالة: {getUserStatusLabel(user.status)}</p>
    <p>
      دخول النظام:{' '}
      {user.hasLoginAccess === undefined
        ? 'غير محدد'
        : user.hasLoginAccess
          ? user.status === 'active'
            ? 'مفعّل'
            : 'موجود لكن ملف المستخدم غير نشط'
          : 'غير مفعّل'}
    </p>
    <section aria-labelledby="direct-permissions-heading">
      <h2 id="direct-permissions-heading">الصلاحيات المباشرة</h2>
      {loading ? (
        <p role="status">جارٍ تحميل الصلاحيات المباشرة...</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : assignments.length === 0 ? (
        <p>لا توجد صلاحيات مباشرة مسندة لهذا المستخدم.</p>
      ) : (
        <ul>
          {assignments.map((assignment) => {
            const catalogued = permissionCatalogue.find(
              (permission) => permission.id === assignment.permissionId,
            );
            return (
              <li key={assignment.id}>
                {catalogued?.name ?? assignment.permissionId}
                {" — "}
                {assignment.revokedAt
                  ? "ملغاة"
                  : assignment.expiresAt
                    ? `مؤقتة حتى ${new Date(assignment.expiresAt).toLocaleString("ar")}`
                    : "دائمة"}
                {canManageDirectPermissions && !assignment.revokedAt ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await revokeDirectPermission(user.id, assignment.id);
                      setAssignments(await getDirectPermissionAssignments(user.id));
                    }}
                  >
                    إلغاء
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {canManageDirectPermissions ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await grantDirectPermission(
                user.id,
                permissionId,
                grantType,
                grantType === "temporary" ? new Date(expiresAt).toISOString() : null,
              );
              setAssignments(await getDirectPermissionAssignments(user.id));
              setError(null);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "تعذر منح الصلاحية.");
            }
          }}
        >
          <label>
            الصلاحية
            <select value={permissionId} onChange={(event) => setPermissionId(event.target.value)}>
              {permissionCatalogue.map((permission) => (
                <option key={permission.id} value={permission.id}>
                  {permission.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            نوع الإسناد
            <select
              value={grantType}
              onChange={(event) => setGrantType(event.target.value as "permanent" | "temporary")}
            >
              <option value="permanent">دائم</option>
              <option value="temporary">مؤقت</option>
            </select>
          </label>
          {grantType === "temporary" ? (
            <label>
              تنتهي في
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
                required
              />
            </label>
          ) : null}
          <button type="submit">منح الصلاحية</button>
        </form>
      ) : null}
    </section>
    <Link to={`/users/${user.id}/edit`}>تعديل المستخدم</Link>
    <Link to="/users">العودة إلى المستخدمين</Link>
  </>
)
}

export default UserDetailsPage;
