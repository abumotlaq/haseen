import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import HomePage from './HomePage'

function renderHome(permissions: string[] = []) {
  return render(
    <MemoryRouter>
      <HomePage userName="سارة أحمد" permissions={permissions} />
    </MemoryRouter>,
  )
}

describe('HomePage', () => {
  it('shows the welcome section, primary action, and accessible module links', () => {
    renderHome([
      'users.read',
      'roles.read',
      'access-reviews.read',
      'audit-logs.read',
    ])

    expect(
      screen.getByRole('heading', { name: 'أهلاً بك في حصين' }),
    ).toBeInTheDocument()
    expect(screen.getByText('سارة أحمد')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /إنشاء طلب وصول/ }),
    ).toHaveAttribute('href', '/access-requests/create')

    const moduleNavigation = screen.getByRole('navigation', {
      name: 'وحدات حوكمة الهوية والوصول',
    })
    expect(
      within(moduleNavigation).getByRole('link', { name: /المستخدمون/ }),
    ).toHaveAttribute('href', '/users')
    expect(
      within(moduleNavigation).getByRole('link', { name: /سجل التدقيق/ }),
    ).toHaveAttribute('href', '/audit-logs')
    expect(
      within(moduleNavigation).getByRole('link', { name: /الأدوار/ }),
    ).toHaveAttribute('href', '/roles')
    expect(
      within(moduleNavigation).queryByRole('link', {
        name: /مصفوفة الصلاحيات/,
      }),
    ).not.toBeInTheDocument()
  })

  it('shows only routes available to a user without optional module permissions', () => {
    renderHome()

    const moduleNavigation = screen.getByRole('navigation', {
      name: 'وحدات حوكمة الهوية والوصول',
    })
    expect(
      within(moduleNavigation).getByRole('link', { name: /طلبات الوصول/ }),
    ).toHaveAttribute('href', '/access-requests')
    expect(
      within(moduleNavigation).getAllByRole('link'),
    ).toHaveLength(1)
    expect(
      screen.getByRole('link', { name: /إنشاء طلب وصول/ }),
    ).toBeInTheDocument()
  })

  it('uses responsive Tailwind layout and visible keyboard focus styles', () => {
    renderHome()

    const moduleNavigation = screen.getByRole('navigation', {
      name: 'وحدات حوكمة الهوية والوصول',
    })
    expect(moduleNavigation).toHaveClass(
      'grid-cols-1',
      'sm:grid-cols-2',
      'xl:grid-cols-3',
    )
    expect(
      screen.getByRole('link', { name: /إنشاء طلب وصول/ }),
    ).toHaveClass('focus-visible:outline-3')
  })
})
