
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import type { User, UserRole } from '../data/users'
import { updateUser } from '../api/users'
import {
  getRoleLabel,
  getUserStatusLabel,
} from '../utils/arabicPresentation'

interface EditUserPageProps {
  users: User[]
  onUpdateUser: (updatedUser: User) => void
}

const userRoles: UserRole[] = [
  'Administrator',
  'Manager',
  'Developer',
  'Analyst',
  'Viewer',
]

function EditUserPage({ users, onUpdateUser }: EditUserPageProps) {
  const { userId } = useParams()
  const navigate = useNavigate()

  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const user = users.find((user) => user.id === userId)

  if (!user) {
    return (
      <>
        <h1>المستخدم غير موجود</h1>
        <p>المستخدم المطلوب غير موجود.</p>
        <Link to="/users">العودة إلى المستخدمين</Link>
      </>
    )
  }

  const currentUser: User = user

  async function handleEditUser(formData: FormData) {
    setError(null)

    const name = formData.get('name')
    const email = formData.get('email')
    const role = formData.get('role')
    const status = formData.get('status')

    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof role !== 'string' ||
      !name.trim() ||
      !email.trim()
    ) {
      setError('يرجى إدخال اسم وبريد إلكتروني صحيحين.')
      return
    }

    const selectedRole = userRoles.find(
      (userRole) => userRole === role,
    )

    if (
      !selectedRole ||
      (status !== 'active' && status !== 'inactive')
    ) {
      setError('يرجى اختيار دور وحالة صحيحين.')
      return
    }

    setIsSubmitting(true)

    try {
      const updatedUser = await updateUser(currentUser.id, {
        name: name.trim(),
        email: email.trim(),
        role: selectedRole,
        status,
      })

      onUpdateUser(updatedUser)
      navigate(`/users/${updatedUser.id}`)
    } catch {
      setError('تعذر حفظ التغييرات. يرجى التحقق من البيانات والمحاولة مجدداً.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <h1>تعديل المستخدم</h1>

      <form action={handleEditUser}>
        <div>
          <label htmlFor="name">الاسم</label>
          <input
            id="name"
            name="name"
            type="text"
            defaultValue={currentUser.name}
            dir="auto"
            required
          />
        </div>

        <div>
          <label htmlFor="email">البريد الإلكتروني</label>
          <input
            id="email"
            name="email"
            type="email"
            defaultValue={currentUser.email}
            dir="ltr"
            required
          />
        </div>

        <div>
          <label htmlFor="role">الدور</label>
          <select
            id="role"
            name="role"
            defaultValue={currentUser.role}
            required
          >
            {userRoles.map((role) => (
              <option key={role} value={role}>
                {getRoleLabel(role)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="status">الحالة</label>
          <select
            id="status"
            name="status"
            defaultValue={currentUser.status}
            required
          >
            <option value="active">{getUserStatusLabel('active')}</option>
            <option value="inactive">{getUserStatusLabel('inactive')}</option>
          </select>
        </div>

        {error && <p role="alert">{error}</p>}

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'جارٍ حفظ التغييرات...' : 'حفظ التغييرات'}
        </button>
      </form>

      <p>
        <Link to={`/users/${currentUser.id}`}>إلغاء</Link>
      </p>
    </>
  )
}

export default EditUserPage
