import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import UsersPage from './UsersPage'
import {
  AccountAccessRequestError,
  type AccountAccessLink,
} from '../api/accountAccess'
import type { User } from '../data/users'

const testUsers: User[] = [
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

describe('UsersPage', () => {
  it('exposes a labelled search control and filters users as the query changes', async () => {
    const user = userEvent.setup()

    render(
      <MemoryRouter>
        <UsersPage
          users={testUsers}
          onDeleteUser={vi.fn().mockResolvedValue(undefined)}
        />
      </MemoryRouter>,
    )

    const search = screen.getByRole('searchbox', { name: 'البحث عن مستخدم' })
    await user.type(search, 'Amina')

    expect(screen.getByText('Amina Rahman')).toBeInTheDocument()
    expect(screen.queryByText('Omar Khaled')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'بحث' })).not.toBeInTheDocument()
  })

  it('keeps the user visible and reports a failed deletion', async () => {
    const user = userEvent.setup()
    const onDeleteUser = vi
      .fn()
      .mockRejectedValue(new Error('Deletion was not permitted.'))

    render(
      <MemoryRouter>
        <UsersPage users={testUsers} onDeleteUser={onDeleteUser} />
      </MemoryRouter>,
    )

    await user.click(
      screen.getAllByRole('button', { name: 'حذف' })[0]!,
    )

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('تعذر حذف المستخدم. يرجى المحاولة مجدداً.')
    expect(screen.getByText('Amina Rahman')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'حذف' })[0]).toBeEnabled()
  })

  it('generates and displays a one-time activation link for an active profile', async () => {
    const user = userEvent.setup()
    const link: AccountAccessLink = {
      purpose: 'activation',
      link: 'http://localhost:5173/account-access?token=secret-token',
      expiresAt: '2026-10-19T13:00:00.000Z',
    }
    const onGenerateAccountAccessLink = vi.fn().mockResolvedValue(link)

    render(
      <MemoryRouter>
        <UsersPage
          users={[{ ...testUsers[0]!, hasLoginAccess: false }]}
          onDeleteUser={vi.fn().mockResolvedValue(undefined)}
          canManageLoginAccess
          onGenerateAccountAccessLink={onGenerateAccountAccessLink}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'تفعيل الدخول' }))

    expect(onGenerateAccountAccessLink).toHaveBeenCalledWith('user-1')
    expect(
      await screen.findByRole('heading', { name: 'رابط تفعيل دخول المستخدم' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('رابط آمن لمرة واحدة')).toHaveValue(link.link)
    expect(
      screen.getByText(/صالح للاستخدام مرة واحدة/),
    ).toBeInTheDocument()
  })

  it('shows the localized rate-limit response when link generation is throttled', async () => {
    const user = userEvent.setup()
    const onGenerateAccountAccessLink = vi.fn().mockRejectedValue(
      new AccountAccessRequestError(
        'تجاوزت الحد المسموح من المحاولات. يرجى الانتظار ثم المحاولة مجدداً.',
        429,
      ),
    )

    render(
      <MemoryRouter>
        <UsersPage
          users={[{ ...testUsers[0]!, hasLoginAccess: false }]}
          onDeleteUser={vi.fn().mockResolvedValue(undefined)}
          canManageLoginAccess
          onGenerateAccountAccessLink={onGenerateAccountAccessLink}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'تفعيل الدخول' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تجاوزت الحد المسموح من المحاولات. يرجى الانتظار ثم المحاولة مجدداً.',
    )
  })

  it('does not offer access setup for an inactive profile', () => {
    render(
      <MemoryRouter>
        <UsersPage
          users={[{ ...testUsers[1]!, hasLoginAccess: false }]}
          onDeleteUser={vi.fn().mockResolvedValue(undefined)}
          canManageLoginAccess
          onGenerateAccountAccessLink={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('button', { name: 'تفعيل الدخول' }),
    ).toBeDisabled()
  })
})
