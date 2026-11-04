import { Link, useParams } from "react-router-dom";
import type{ User } from "../data/users";
import {
  getRoleLabel,
  getUserStatusLabel,
} from '../utils/arabicPresentation'

function UserDetailsPage({users}: {users: User[]}) {
  const { userId } = useParams();

  const user = users.find((user) => user.id === userId);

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
    <Link to={`/users/${user.id}/edit`}>تعديل المستخدم</Link>
    <Link to="/users">العودة إلى المستخدمين</Link>
  </>
)
}

export default UserDetailsPage;
