import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountAccessPage from './AccountAccessPage'
import { completeAccountAccess } from '../api/accountAccess'

vi.mock('../api/accountAccess', () => ({
  completeAccountAccess: vi.fn(),
}))

const mockCompleteAccountAccess = vi.mocked(completeAccountAccess)
const validToken = 'a'.repeat(43)

beforeEach(() => {
  mockCompleteAccountAccess.mockReset()
})

describe('AccountAccessPage', () => {
  it('sets a confirmed password and shows the Arabic success state', async () => {
    const user = userEvent.setup()
    mockCompleteAccountAccess.mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={[`/account-access?token=${validToken}`]}>
        <AccountAccessPage />
      </MemoryRouter>,
    )

    await user.type(
      screen.getByLabelText('كلمة المرور الجديدة'),
      'A secure password 123',
    )
    await user.type(
      screen.getByLabelText('تأكيد كلمة المرور'),
      'A secure password 123',
    )
    await user.click(screen.getByRole('button', { name: 'حفظ كلمة المرور' }))

    expect(mockCompleteAccountAccess).toHaveBeenCalledWith(
      validToken,
      'A secure password 123',
      'A secure password 123',
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      'تم تعيين كلمة المرور بنجاح.',
    )
  })

  it('shows a distinct expired-link message', async () => {
    const user = userEvent.setup()
    mockCompleteAccountAccess.mockRejectedValue(
      new Error('انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من مسؤول النظام.'),
    )
    render(
      <MemoryRouter initialEntries={[`/account-access?token=${validToken}`]}>
        <AccountAccessPage />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText('كلمة المرور الجديدة'), 'A secure password 123')
    await user.type(screen.getByLabelText('تأكيد كلمة المرور'), 'A secure password 123')
    await user.click(screen.getByRole('button', { name: 'حفظ كلمة المرور' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'انتهت صلاحية هذا الرابط.',
    )
  })

  it('does not show a password form without a valid token', () => {
    render(
      <MemoryRouter initialEntries={['/account-access']}>
        <AccountAccessPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'الرابط غير صالح أو سبق استخدامه.',
    )
    expect(screen.queryByLabelText('كلمة المرور الجديدة')).not.toBeInTheDocument()
  })
})
