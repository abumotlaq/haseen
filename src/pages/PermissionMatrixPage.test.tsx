import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { rolePermissions } from '../data/rolePermissions'
import PermissionMatrixPage from './PermissionMatrixPage'

describe('PermissionMatrixPage', () => {
  it('disables matrix changes while a role update is pending', () => {
    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={vi.fn()}
        pendingRole="Administrator"
        updateError={null}
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'جارٍ حفظ تغييرات صلاحيات دور مدير النظام...',
    )
    expect(
      screen.getByRole('checkbox', { name: 'مدير النظام: عرض المستخدمين' }),
    ).toBeDisabled()
  })

  it('sends the selected permission change to its role', async () => {
    const user = userEvent.setup()
    const onTogglePermission = vi.fn()

    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={onTogglePermission}
        pendingRole={null}
        updateError={null}
      />,
    )

    await user.click(
      screen.getByRole('checkbox', { name: 'مدير: تعديل المستخدمين' }),
    )

    expect(onTogglePermission).toHaveBeenCalledWith(
      'Manager',
      'users.update',
    )
  })

  it('shows current assignments and groups matrix columns by resource', () => {
    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={vi.fn()}
        pendingRole={null}
        updateError={null}
      />,
    )

    expect(
      screen.getByRole('checkbox', { name: 'مدير النظام: عرض المستخدمين' }),
    ).toBeChecked()
    expect(
      screen.getByRole('checkbox', { name: 'مستعرض: عرض المستخدمين' }),
    ).toBeChecked()
    expect(
      screen.getByRole('checkbox', { name: 'مدير: تعديل المستخدمين' }),
    ).not.toBeChecked()
    expect(screen.getByRole('columnheader', { name: 'المستخدمون' }))
      .toHaveAttribute('colspan', '4')
    expect(screen.getByRole('columnheader', { name: 'الأدوار' }))
      .toHaveAttribute('colspan', '2')
  })

  it('filters permissions without changing the canonical ID or role assignment behavior', async () => {
    const user = userEvent.setup()
    const onTogglePermission = vi.fn()
    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={onTogglePermission}
        pendingRole={null}
        updateError={null}
      />,
    )

    await user.type(
      screen.getByRole('searchbox', { name: /ابحث بالاسم أو المعرّف أو الوصف/ }),
      'users.update',
    )

    expect(screen.getByText('users.update')).toBeInTheDocument()
    expect(screen.queryByText('audit-logs.read')).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('checkbox', { name: 'مدير: تعديل المستخدمين' }),
    )
    expect(onTogglePermission).toHaveBeenCalledWith('Manager', 'users.update')
  })

  it('displays update failures with an accessible alert', () => {
    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={vi.fn()}
        pendingRole={null}
        updateError="تعذر تحديث صلاحيات الدور. يرجى المحاولة مجدداً."
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'تعذر تحديث صلاحيات الدور. يرجى المحاولة مجدداً.',
    )
  })

  it('keeps role row labels visible within the horizontally scrollable matrix', () => {
    render(
      <PermissionMatrixPage
        rolePermissions={rolePermissions}
        onTogglePermission={vi.fn()}
        pendingRole={null}
        updateError={null}
      />,
    )

    const scrollRegion = screen.getByLabelText(
      'مصفوفة الصلاحيات، يمكن تمرير الجدول أفقياً ورأسياً',
    )
    expect(scrollRegion).toHaveClass('overflow-auto')
    expect(
      within(screen.getByRole('table')).getByRole('rowheader', {
        name: 'مدير النظام',
      }),
    ).toHaveClass('sticky', 'right-0')
  })
})
