import type { SmsProvider, SmsSettings, SmsSettingsInput } from './types'

const E164_RE = /^\+[1-9]\d{6,14}$/
const SID_RE = /^AC[a-f0-9]{16,}$/i

export function validateSmsForm(
  form: {
    provider: SmsProvider
    templateId: string
    senderId: string
    authKey: string
    accountSid: string
    fromNumber: string
    authToken: string
    clearSecrets: boolean
  },
  saved: SmsSettings
): { value: SmsSettingsInput | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  const provider = form.provider

  if (provider === 'MSG91') {
    if (!form.templateId.trim()) errors['msg91.templateId'] = 'Enter your MSG91 Template ID'
    if (!form.authKey.trim() && (form.clearSecrets || !saved.msg91.hasAuthKey)) errors['msg91.authKey'] = 'Enter your MSG91 Auth Key'
  }
  if (provider === 'TWILIO') {
    if (!SID_RE.test(form.accountSid.trim())) errors['twilio.accountSid'] = 'Enter a valid Twilio Account SID (starts with AC)'
    if (!E164_RE.test(form.fromNumber.trim())) errors['twilio.fromNumber'] = 'Enter the sender number in E.164 format (e.g. +15551234567)'
    if (!form.authToken.trim() && (form.clearSecrets || !saved.twilio.hasAuthToken)) errors['twilio.authToken'] = 'Enter your Twilio Auth Token'
  }

  if (Object.keys(errors).length) return { value: null, errors }

  return {
    value: {
      provider,
      ...(provider === 'MSG91'
        ? { msg91: { templateId: form.templateId.trim(), senderId: form.senderId.trim(), ...(form.authKey.trim() ? { authKey: form.authKey.trim() } : {}) } }
        : {}),
      ...(provider === 'TWILIO'
        ? { twilio: { accountSid: form.accountSid.trim(), fromNumber: form.fromNumber.trim(), ...(form.authToken.trim() ? { authToken: form.authToken.trim() } : {}) } }
        : {}),
      ...(form.clearSecrets ? { clearSecrets: true } : {}),
    },
    errors: {},
  }
}
