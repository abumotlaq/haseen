import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { User } from '../data/users'
import RolesPage from './RolesPage'

const users: User[] = [
  {
    id: 'user-1',
    name: 'Amina Rahman',
    email: 'amina@example.com',
    role: 'Administrator',
    status: 'active',
  },
  {
    id: 'user-2',
    name: 'Omar Khaled',
    email: 'omar@example.com',
    role: 'Developer',
    status: 'inactive',
  },
]

function renderRoles(permissions: string[] = []) {
  return render(
    <MemoryRouter>
      <RolesPage users={users} permissions={permissions} />
    </MemoryRouter>,
  )
}

describe('RolesPage', () => {
  it('lists supported roles with user counts and working details links', () => {
    renderRoles()

    const table = screen.getByRole('table', { name: 'قائمة الأدوار' })
    expect(within(table).getByText('مدير النظام')).toBeInTheDocument()
    expect(within(table).getByText('مطور')).toBeInTheDocument()
    expect(within(table).getAllByRole('link', { name: 'عرض الدور والصلاحيات' }))
      .toHaveLength(5)
    expect(
      within(table).getAllByRole('link', { name: 'عرض الدور والصلاحيات' })[0],
    ).toHaveAttribute('href', '/roles/Administrator')
    expect(within(table).getAllByText('١')).toHaveLength(2)
    expect(within(table).getAllByText('٠')).toHaveLength(3)
  })

  it('shows the permission matrix action only when its required permission exists', () => {
    const { rerender } = renderRoles(['roles.read'])

    expect(
      screen.queryByRole('link', { name: 'مصفوفة الصلاحيات' }),
    ).not.toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <RolesPage
          users={users}
          permissions={['roles.read', 'roles.update']}
        />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('link', { name: 'مصفوفة الصلاحيات' }),
    ).toHaveAttribute('href', '/permission-matrix')
  })

  it('keeps the role list available when there are no users and uses responsive styling', () => {
    render(
      <MemoryRouter>
        <RolesPage users={[]} />
      </MemoryRouter>,
    )

    const table = screen.getByRole('table', { name: 'قائمة الأدوار' })
    expect(within(table).getAllByRole('row')).toHaveLength(6)
    expect(within(table).getAllByText('٠')).toHaveLength(5)
    expect(table).toHaveClass('min-w-[560px]')
    expect(
      screen.getAllByRole('link', { name: 'عرض الدور والصلاحيات' })[0],
    ).toHaveClass('focus-visible:outline-3')
  })
})
