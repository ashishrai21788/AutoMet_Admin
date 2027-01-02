import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { SmsSettings } from '@/lib/types'

const shared = vi.hoisted(() => ({
  calls: [] as unknown[],
}))

vi.mock('@/lib/useScope', () => ({ useScope: () => ({ user: { id: 'u1', name: 'Owner', email: 'o@x.test', role: 'client_admin', tenantId: 't1' }, tenantId: 't1', isSuper: false }) }))
vi.mock('@/components/feedback', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }))
vi.mock('@/api', async (orig) => ({
  ...(await orig<typeof import('@/api')>()),
  api: {
    ...(await orig<typeof import('@/api')>()).api,
    business: {
      ...(await orig<typeof import('@/api')>()).api.business,
      updateSmsSettings: (...args: unknown[]) => { shared.calls.push(args[0]); return Promise.resolve(args[0]) },
    },
  },
}))

import { SmsSettingsForm } from './SmsSettingsCard'

const base = (over: Partial<SmsSettings> = {}): SmsSettings => ({
  provider: 'NONE',
  dummyOtpActive: true,
  configured: false,
  source: 'none',
  msg91: { templateId: '', senderId: '', hasAuthKey: false, authKeyMask: null },
  twilio: { accountSid: '', fromNumber: '', hasAuthToken: false, authTokenMask: null },
  updatedAt: null,
  ...over,
})

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

beforeEach(() => { shared.calls.length = 0 })
afterEach(() => cleanup())

describe('SMS gateway settings', () => {
  it('shows Dummy OTP mode active when off and validates Twilio fields before saving', async () => {
    wrap(<SmsSettingsForm saved={base()} canEdit />)
    expect(screen.getByText(/Dummy OTP mode is active/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('SMS gateway provider'), { target: { value: 'TWILIO' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save SMS settings' }))
    expect(screen.getByText(/Enter a valid Twilio Account SID/)).toBeTruthy()
    expect(shared.calls).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Twilio Account SID'), { target: { value: 'AC1234567890abcdef1234567890ab' } })
    fireEvent.change(screen.getByLabelText('Twilio From Number'), { target: { value: '+15551234567' } })
    fireEvent.change(screen.getByLabelText('Twilio Auth Token'), { target: { value: 'tok_secret_1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save SMS settings' }))

    await waitFor(() => expect(shared.calls).toHaveLength(1))
    expect(shared.calls[0]).toEqual({
      provider: 'TWILIO',
      twilio: { accountSid: 'AC1234567890abcdef1234567890ab', fromNumber: '+15551234567', authToken: 'tok_secret_1' },
    })
  })
})
