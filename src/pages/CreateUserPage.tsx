import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import type { User } from '../data/users'
import { createUser } from '../api/users'

interface CreateUserPageProps {
  onAddUser: (user: User) => void
}

function CreateUserPage({ onAddUser }: CreateUserPageProps) {
  const navigate = useNavigate()

  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleCreateUser(formData: FormData) {
    setError(null)

    const nameValue = formData.get('name')
    const emailValue = formData.get('email')

    if (
      typeof nameValue !== 'string' ||
      typeof emailValue !== 'string'
    ) {
      setError('يرجى إدخال اسم وبريد إلكتروني صحيحين.')
      return
    }

    const name = nameValue.trim()
    const email = emailValue.trim()

    if (!name || !email) {
      setError('الاسم والبريد الإلكتروني مطلوبان.')
      return
    }

    setIsSubmitting(true)

    try {
      const newUser = await createUser({
        name,
        email,
        role: 'Viewer',
        status: 'active',
      })

      onAddUser(newUser)
      navigate('/users')
    } catch {
      setError('تعذر إنشاء المستخدم. يرجى التحقق من البيانات والمحاولة مجدداً.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <h1>إضافة مستخدم</h1>

      <form action={handleCreateUser}>
        <div>
          <label htmlFor="name">الاسم</label>
          <input
            id="name"
            name="name"
            type="text"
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
            dir="ltr"
            required
          />
        </div>

        {error && <p role="alert">{error}</p>}

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'جارٍ إنشاء المستخدم...' : 'إنشاء المستخدم'}
        </button>
      </form>
    </>
  )
}

export default CreateUserPage