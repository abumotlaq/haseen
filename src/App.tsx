import { useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import {
  cancelAccessRequestApi,
  createAccessRequestApi,
  reviewAccessRequestApi,
} from "./api/accessRequests";
import type { AuthenticatedUser } from "./api/auth";
import { deleteUser } from "./api/users";
import { generateAccountAccessLink as createAccountAccessLink } from "./api/accountAccess";
import { updateRolePermissions } from "./api/rolePermissions";
import ApiHealthStatus from "./components/ApiHealthStatus";

import AppLayout from "./components/layout/AppLayout";
import RequirePermission from "./components/RequirePermission";
import type { PermissionId } from "./data/permissions";
import type { AssignableUserRole, User } from "./data/users";
import { useApplicationData } from "./hooks/useApplicationData";
import AccessRequestsPage from "./pages/AccessRequestsPage";
import AccountAccessPage from "./pages/AccountAccessPage";
import AuditLogPage from "./pages/AuditLogPage";
import AccessReviewsPage from "./pages/AccessReviewsPage";
import AccessReviewCampaignPage from "./pages/AccessReviewCampaignPage";
import CreateAccessRequestPage from "./pages/CreateAccessRequestPage";
import CreateUserPage from "./pages/CreateUserPage";
import DashboardPage from "./pages/DashboardPage";
import EditUserPage from "./pages/EditUserPage";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import PermissionMatrixPage from "./pages/PermissionMatrixPage";
import PermissionsPage from "./pages/PermissionsPage";
import RoleDetailsPage from "./pages/RoleDetailsPage";
import RolesPage from "./pages/RolesPage";
import UserDetailsPage from "./pages/UserDetailsPage";
import UsersPage from "./pages/UsersPage";
import { useAuth } from "./contexts/useAuth";
import type { AccessRequestFormValues } from "./schemas/accessRequestSchema";
import type { AccessRequestDecision } from "./utils/accessRequests";

function App() {
  const { user, isLoading, error, refreshSession } = useAuth();
  const location = useLocation();

  useEffect(() => {
    document.documentElement.lang = "ar";
    document.documentElement.dir = "rtl";
  }, []);

  if (location.pathname === "/account-access") {
    return <AccountAccessPage />;
  }

  if (isLoading) {
    return <p role="status">جارٍ التحقق من الجلسة...</p>;
  }

  if (error && !user) {
    return (
      <main>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => void refreshSession()}>
          إعادة المحاولة
        </button>
      </main>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="*"
          element={<Navigate to="/login" replace state={{ from: location }} />}
        />
      </Routes>
    );
  }

  return <AuthenticatedApp user={user} />;
}

function getLoginRedirectPath(state: unknown): string {
  if (
    typeof state !== "object" ||
    state === null ||
    !("from" in state) ||
    typeof state.from !== "object" ||
    state.from === null ||
    !("pathname" in state.from) ||
    typeof state.from.pathname !== "string"
  ) {
    return "/dashboard";
  }

  const pathname = state.from.pathname;
  return pathname.startsWith("/") &&
    !pathname.startsWith("//") &&
    pathname !== "/login"
    ? pathname
    : "/dashboard";
}

function AuthenticatedApp({ user }: { user: AuthenticatedUser }) {
  const location = useLocation();
  const {
    users,
    usersLoading,
    usersError,
    retryUsers,
    addUser,
    removeUser,
    replaceUser,
    rolePermissions,
    rolePermissionsLoading,
    rolePermissionsError,
    retryRolePermissions,
    setRolePermissionsForRole,
    accessRequests,
    accessRequestsLoading,
    accessRequestsError,
    retryAccessRequests,
    addAccessRequest,
    replaceAccessRequest,
  } = useApplicationData(user.id, user.permissions);
  const [permissionUpdateError, setPermissionUpdateError] = useState<
    string | null
  >(null);
  const [accessRequestActionError, setAccessRequestActionError] = useState<
    string | null
  >(null);
  const [pendingRole, setPendingRole] = useState<AssignableUserRole | null>(null);
  const pendingRoleLock = useRef<AssignableUserRole | null>(null);

  function handleAddUser(user: User) {
    addUser(user);
  }

  async function handleDeleteUser(userId: string) {
    if (!window.confirm("هل أنت متأكد من حذف هذا المستخدم؟")) return;
    await deleteUser(userId);
    removeUser(userId);
  }

  async function handleGenerateAccountAccessLink(userId: string) {
    return createAccountAccessLink(userId);
  }

  function handleUpdateUser(updatedUser: User) {
    replaceUser(updatedUser);
  }

  async function handleToggleRolePermission(
    role: AssignableUserRole,
    permissionId: PermissionId,
  ) {
    if (pendingRoleLock.current !== null) {
      return;
    }

    pendingRoleLock.current = role;
    setPendingRole(role);
    setPermissionUpdateError(null);

    const currentPermissions = rolePermissions[role];
    const updatedPermissions = currentPermissions.includes(permissionId)
      ? currentPermissions.filter((id) => id !== permissionId)
      : [...currentPermissions, permissionId];

    try {
      await updateRolePermissions(role, updatedPermissions);
      setRolePermissionsForRole(role, updatedPermissions);
    } catch {
      setPermissionUpdateError(
        "تعذر تحديث صلاحيات الدور. يرجى المحاولة مجدداً.",
      );
    } finally {
      pendingRoleLock.current = null;
      setPendingRole(null);
    }
  }

  async function handleCreateAccessRequest(
    values: AccessRequestFormValues,
  ): Promise<void> {
    const newRequest = await createAccessRequestApi(values);
    addAccessRequest(newRequest);
  }

  async function handleReviewAccessRequest(
    requestId: string,
    decision: AccessRequestDecision,
  ): Promise<void> {
    const request = accessRequests.find((item) => item.id === requestId);
    if (!request) return;

    setAccessRequestActionError(null);
    try {
      const reviewedRequest = await reviewAccessRequestApi(requestId, decision);
      replaceAccessRequest(reviewedRequest);
    } catch {
      setAccessRequestActionError(
        "تعذر معالجة طلب الوصول. يرجى المحاولة مجدداً.",
      );
    }
  }

  async function handleCancelAccessRequest(requestId: string): Promise<void> {
    const request = accessRequests.find((item) => item.id === requestId);
    if (!request || !window.confirm("هل أنت متأكد من إلغاء طلب الوصول؟")) {
      return;
    }

    setAccessRequestActionError(null);
    try {
      const cancelledRequest = await cancelAccessRequestApi(requestId);
      replaceAccessRequest(cancelledRequest);
    } catch {
      setAccessRequestActionError(
        "تعذر إلغاء طلب الوصول. يرجى المحاولة مجدداً.",
      );
    }
  }

  const canUpdatePermissions = user.permissions.includes("roles.update");
  const canReviewRequests = user.permissions.includes(
    "access-requests.approve",
  );

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route
          path="/"
          element={
            <>
              <HomePage userName={user.name} permissions={user.permissions} />
              <ApiHealthStatus />
            </>
          }
        />
        <Route
          path="/login"
          element={
            <Navigate to={getLoginRedirectPath(location.state)} replace />
          }
        />
        <Route
          path="/dashboard"
          element={
            <DashboardPage
              users={users}
              usersLoading={usersLoading}
              usersError={usersError}
              retryUsers={retryUsers}
              canReadUsers={user.permissions.includes("users.read")}
              requests={accessRequests}
              requestsLoading={accessRequestsLoading}
              requestsError={accessRequestsError}
              retryRequests={retryAccessRequests}
              permissions={user.permissions}
            />
          }
        />
        <Route
          path="/users"
          element={
            <RequirePermission permissions={["users.read"]}>
              {usersLoading ? (
                <section className="rounded-haseen-card border border-haseen-line bg-haseen-surface p-6 text-sm text-haseen-muted shadow-haseen-card">
                  <p className="m-0" role="status">
                    جارٍ تحميل المستخدمين...
                  </p>
                </section>
              ) : usersError ? (
                <section className="grid justify-items-start gap-3 rounded-haseen-card border border-haseen-red/30 bg-haseen-surface p-6 shadow-haseen-card">
                  <p
                    className="m-0 text-sm font-bold text-haseen-red-dark"
                    role="alert"
                  >
                    {usersError}
                  </p>
                  <button
                    className="min-h-10 rounded-control border border-haseen-primary bg-haseen-primary px-4 py-2 font-bold text-white hover:border-haseen-primary-hover hover:bg-haseen-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
                    type="button"
                    onClick={retryUsers}
                  >
                    إعادة تحميل المستخدمين
                  </button>
                </section>
              ) : (
                <UsersPage
                  users={users}
                  onDeleteUser={handleDeleteUser}
                  canManageLoginAccess={user.permissions.includes(
                    "users.update",
                  )}
                  onGenerateAccountAccessLink={handleGenerateAccountAccessLink}
                />
              )}
            </RequirePermission>
          }
        />
        <Route
          path="/users/create"
          element={
            <RequirePermission permissions={["users.create"]}>
              <CreateUserPage onAddUser={handleAddUser} />
            </RequirePermission>
          }
        />
        <Route
          path="/users/:userId/edit"
          element={
            <RequirePermission permissions={["users.read", "users.update"]}>
              <EditUserPage users={users} onUpdateUser={handleUpdateUser} />
            </RequirePermission>
          }
        />
        <Route
          path="/users/:userId"
          element={
            <RequirePermission permissions={["users.read"]}>
              <UserDetailsPage
                users={users}
                canManageDirectPermissions={user.permissions.includes("users.update")}
              />
            </RequirePermission>
          }
        />
        <Route
          path="/roles"
          element={
            <RequirePermission permissions={["roles.read", "users.read"]}>
              <RolesPage users={users} permissions={user.permissions} />
            </RequirePermission>
          }
        />
        <Route
          path="/roles/:roleName"
          element={
            <RequirePermission permissions={["roles.read", "users.read"]}>
              {rolePermissionsLoading ? (
                <p role="status">جارٍ تحميل صلاحيات الأدوار...</p>
              ) : rolePermissionsError ? (
                <>
                  <p role="alert">{rolePermissionsError}</p>
                  <button type="button" onClick={retryRolePermissions}>
                    إعادة تحميل صلاحيات الأدوار
                  </button>
                </>
              ) : (
                <RoleDetailsPage
                  users={users}
                  rolePermissions={rolePermissions}
                  onTogglePermission={handleToggleRolePermission}
                  canUpdatePermissions={canUpdatePermissions}
                  pendingRole={pendingRole}
                  updateError={permissionUpdateError}
                />
              )}
            </RequirePermission>
          }
        />
        <Route
          path="/permissions"
          element={
            <RequirePermission permissions={["roles.read"]}>
              <PermissionsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/permission-matrix"
          element={
            <RequirePermission permissions={["roles.read", "roles.update"]}>
              {rolePermissionsLoading ? (
                <section className="rounded-haseen-card border border-haseen-line bg-haseen-surface p-6 text-sm text-haseen-muted shadow-haseen-card">
                  <p className="m-0" role="status">
                    جارٍ تحميل صلاحيات الأدوار...
                  </p>
                </section>
              ) : rolePermissionsError ? (
                <section className="grid justify-items-start gap-3 rounded-haseen-card border border-haseen-red/30 bg-haseen-surface p-6 shadow-haseen-card">
                  <p
                    className="m-0 text-sm font-bold text-haseen-red-dark"
                    role="alert"
                  >
                    {rolePermissionsError}
                  </p>
                  <button
                    className="min-h-10 rounded-control border border-haseen-primary bg-haseen-primary px-4 py-2 font-bold text-white hover:border-haseen-primary-hover hover:bg-haseen-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
                    type="button"
                    onClick={retryRolePermissions}
                  >
                    إعادة تحميل صلاحيات الأدوار
                  </button>
                </section>
              ) : (
                <PermissionMatrixPage
                  rolePermissions={rolePermissions}
                  onTogglePermission={handleToggleRolePermission}
                  pendingRole={pendingRole}
                  updateError={permissionUpdateError}
                />
              )}
            </RequirePermission>
          }
        />
        <Route
          path="/access-requests"
          element={
            accessRequestsLoading ? (
              <p role="status">جارٍ تحميل طلبات الوصول...</p>
            ) : accessRequestsError ? (
              <>
                <p role="alert">{accessRequestsError}</p>
                <button type="button" onClick={retryAccessRequests}>
                  إعادة تحميل طلبات الوصول
                </button>
              </>
            ) : (
              <AccessRequestsPage
                users={users}
                requests={accessRequests}
                onReviewRequest={handleReviewAccessRequest}
                onCancelRequest={handleCancelAccessRequest}
                currentRequesterId={user.id}
                canReviewRequests={canReviewRequests}
                actionError={accessRequestActionError}
              />
            )
          }
        />
        <Route
          path="/audit-logs"
          element={
            <RequirePermission permissions={["audit-logs.read"]}>
              <AuditLogPage />
            </RequirePermission>
          }
        />
        <Route
          path="/access-reviews"
          element={
            <RequirePermission permissions={["access-reviews.read"]}>
              <AccessReviewsPage
                canCreateCampaign={user.permissions.includes(
                  "access-reviews.create",
                )}
              />
            </RequirePermission>
          }
        />
        <Route
          path="/access-reviews/:campaignId"
          element={
            <RequirePermission permissions={["access-reviews.read"]}>
              <AccessReviewCampaignPage
                canDecide={user.permissions.includes("access-reviews.approve")}
                canManageRoles={user.permissions.includes("roles.update")}
              />
            </RequirePermission>
          }
        />
        <Route
          path="/access-requests/create"
          element={
            <CreateAccessRequestPage
              onSubmitRequest={handleCreateAccessRequest}
            />
          }
        />
        <Route path="*" element={<h1>الصفحة غير موجودة</h1>} />
      </Route>
    </Routes>
  );
}

export default App;
