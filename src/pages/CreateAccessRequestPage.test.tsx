import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

import CreateAccessRequestPage from './CreateAccessRequestPage'

describe('CreateAccessRequestPage', () => {
  it('shows validation errors when required fields are missing', async () => {
    const user = userEvent.setup()
    const onSubmitRequest = vi.fn()

    render(
      <MemoryRouter>
        <CreateAccessRequestPage
          onSubmitRequest={onSubmitRequest}
        />
      </MemoryRouter>,
    )

    await user.click(
      screen.getByRole('button', {
        name: 'إرسال طلب الوصول',
      }),
    )

    expect(
      screen.getByText('يرجى اختيار الصلاحية المطلوبة.'),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        'يجب ألا يقل السبب عن ١٠ أحرف.',
      ),
    ).toBeInTheDocument()

    expect(onSubmitRequest).not.toHaveBeenCalled()

  })
  
it('submits valid form data', async () => {
  const user = userEvent.setup()
  const onSubmitRequest = vi.fn().mockResolvedValue(undefined)

  render(
    <MemoryRouter>
      <CreateAccessRequestPage
        onSubmitRequest={onSubmitRequest}
      />
    </MemoryRouter>,
  )

  const entitlementSelect = screen.getByRole('combobox', {
    name: 'الصلاحية المطلوبة',
  })
  expect(
    screen.getByRole('option', {
      name: 'إدارة التطبيقات — منصة التطبيقات',
    }),
  ).toBeInTheDocument()
const options = screen.getAllByRole('option')
const firstAvailableOption = options[1]?.getAttribute('value')
  if (!firstAvailableOption) {
    throw new Error('Expected an available entitlement option.')
  }

  await user.selectOptions(
    entitlementSelect,
    firstAvailableOption,
  )

  await user.type(
    screen.getByRole('textbox', {
      name: 'سبب طلب الوصول',
    }),
    'Need temporary access for project testing.',
  )

  await user.click(
    screen.getByRole('button', {
      name: 'إرسال طلب الوصول',
    }),
  )

  expect(onSubmitRequest).toHaveBeenCalledWith({
    entitlementId: firstAvailableOption,
    reason: 'Need temporary access for project testing.',
    requestedDurationHours: 24,
  })
})

it('shows an error when request submission fails', async () => {
  const user = userEvent.setup()
  const onSubmitRequest = vi
    .fn()
    .mockRejectedValue(new Error('Network error'))

  render(
    <MemoryRouter>
      <CreateAccessRequestPage
        onSubmitRequest={onSubmitRequest}
      />
    </MemoryRouter>,
  )

  const options = screen.getAllByRole('option')
  const entitlementId = options[1]?.getAttribute('value')

  if (!entitlementId) {
    throw new Error('Expected an available entitlement option.')
  }

  await user.selectOptions(
    screen.getByRole('combobox', {
      name: 'الصلاحية المطلوبة',
    }),
    entitlementId,
  )

  await user.type(
    screen.getByRole('textbox', {
      name: 'سبب طلب الوصول',
    }),
    'Need temporary access for testing.',
  )

  await user.click(
    screen.getByRole('button', {
      name: 'إرسال طلب الوصول',
    }),
  )

  expect(
    await screen.findByRole('alert'),
  ).toHaveTextContent(
    'تعذر إرسال الطلب. يرجى المحاولة مجدداً.',
  )

  expect(
    screen.getByRole('button', {
      name: 'إرسال طلب الوصول',
    }),
  ).toBeEnabled()
})

  
})
