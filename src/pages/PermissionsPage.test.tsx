import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { permissions } from '../data/permissions'
import PermissionsPage from './PermissionsPage'

describe('PermissionsPage', () => {
  it('renders every canonical permission with its existing Arabic details', () => {
    render(<PermissionsPage />)

    const table = screen.getByRole('table', { name: 'صلاحيات النظام' })
    const rows = within(table).getAllByRole('row')

    expect(rows).toHaveLength(permissions.length + 1)
    for (const permission of permissions) {
      const row = within(table).getByRole('row', {
        name: new RegExp(permission.name),
      })
      expect(within(row).getByText(permission.id)).toHaveAttribute('dir', 'ltr')
      expect(within(row).getByText(permission.description)).toBeInTheDocument()
    }
  })

  it('presents resource and action labels in the existing table layout', () => {
    render(<PermissionsPage />)

    const table = screen.getByRole('table', { name: 'صلاحيات النظام' })
    const userRead = within(table).getByRole('row', {
      name: /عرض المستخدمين/,
    })

    expect(within(userRead).getByText('المستخدمون')).toBeInTheDocument()
    expect(within(userRead).getByText('عرض')).toBeInTheDocument()
    expect(table).toHaveClass('min-w-[880px]')
  })
})
