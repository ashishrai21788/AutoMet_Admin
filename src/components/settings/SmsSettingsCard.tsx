import { useState, type FormEvent } from 'react'
import { api } from '@/api'
import { useBusinessMutation, useSmsSettings } from '@/api/hooks'
import { validateSmsForm } from '@/lib/sms'
import type { SmsProvider, SmsSettings, SmsSettingsInput } from '@/lib/types'
import { Alert, Badge, Button, Card, ErrorState, SelectField, Spinner, TextField } from '@/components/ui'

export function SmsSettingsForm({ saved, canEdit }: { saved: SmsSettings; canEdit: boolean }) {
  const [form, setForm] = useState({
    provider: saved.provider,
    templateId: saved.msg91.templateId,
    senderId: saved.msg91.senderId,
    authKey: '',
    accountSid: saved.twilio.accountSid,
    fromNumber: saved.twilio.fromNumber,
    authToken: '',
    clearSecrets: false,
  })
  const [touched, setTouched] = useState(false)
  const save = useBusinessMutation((input: SmsSettingsInput) => api.business.updateSmsSettings(input), {
    success: 'SMS gateway settings saved',
    onSuccess: () => setForm((prev) => ({ ...prev, authKey: '', authToken: '', clearSecrets: false })),
  })

  const check = validateSmsForm(form, saved)
  const errors = { ...(touched ? check.errors : {}), ...save.fieldErrors }
  const set = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch, clearSecrets: patch.clearSecrets ?? false }); save.reset() }

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (check.value) save.mutate(check.value)
  }

  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">OTP & SMS gateway</h2>
        <Badge kind={saved.dummyOtpActive ? 'warn' : 'ok'}>
          {saved.dummyOtpActive ? 'Dummy OTP active (123456)' : `${saved.provider} configured`}
        </Badge>
      </div>
      <p className="mb-4 mt-1 text-sm text-muted">
        Each business uses its own SMS gateway credentials for rider and driver OTP verification. Until an SMS gateway is configured here, sign-in uses dummy OTP (123456) automatically.
      </p>

      <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <fieldset disabled={!canEdit || save.isPending} className="contents">
          <SelectField
            label="SMS gateway provider"
            value={form.provider}
            error={errors.provider}
            onChange={(e) => set({ provider: e.target.value as SmsProvider })}
          >
            <option value="NONE">Off — Use Dummy OTP (123456)</option>
            <option value="MSG91">MSG91</option>
            <option value="TWILIO">Twilio</option>
          </SelectField>

          {form.provider === 'NONE' && (
            <div className="sm:col-span-2">
              <Alert kind="warn">Dummy OTP mode is active for this business: riders and drivers can sign in using OTP 123456 without sending paid SMS.</Alert>
            </div>
          )}

          {form.provider === 'MSG91' && (
            <>
              <TextField
                label="MSG91 Template ID"
                value={form.templateId}
                error={errors['msg91.templateId']}
                onChange={(e) => set({ templateId: e.target.value })}
                hint="DLT-approved OTP template ID."
              />
              <TextField
                label="MSG91 Sender ID (optional)"
                value={form.senderId}
                error={errors['msg91.senderId']}
                onChange={(e) => set({ senderId: e.target.value })}
              />
              <div className="sm:col-span-2">
                <TextField
                  label="MSG91 Auth Key"
                  type="password"
                  autoComplete="new-password"
                  placeholder={saved.msg91.hasAuthKey ? `Saved (${saved.msg91.authKeyMask ?? '••••'}) — enter to replace` : 'Enter MSG91 authkey'}
                  value={form.authKey}
                  error={errors['msg91.authKey']}
                  onChange={(e) => set({ authKey: e.target.value })}
                  hint={saved.msg91.hasAuthKey ? `Currently saved: ${saved.msg91.authKeyMask ?? '••••'}. Leave blank to keep.` : 'Encrypted at rest and never shown again.'}
                />
              </div>
            </>
          )}

          {form.provider === 'TWILIO' && (
            <>
              <TextField
                label="Twilio Account SID"
                placeholder="AC..."
                value={form.accountSid}
                error={errors['twilio.accountSid']}
                onChange={(e) => set({ accountSid: e.target.value })}
              />
              <TextField
                label="Twilio From Number"
                placeholder="+15551234567"
                value={form.fromNumber}
                error={errors['twilio.fromNumber']}
                onChange={(e) => set({ fromNumber: e.target.value })}
                hint="E.164 format with country code."
              />
              <div className="sm:col-span-2">
                <TextField
                  label="Twilio Auth Token"
                  type="password"
                  autoComplete="new-password"
                  placeholder={saved.twilio.hasAuthToken ? `Saved (${saved.twilio.authTokenMask ?? '••••'}) — enter to replace` : 'Enter Twilio Auth Token'}
                  value={form.authToken}
                  error={errors['twilio.authToken']}
                  onChange={(e) => set({ authToken: e.target.value })}
                  hint={saved.twilio.hasAuthToken ? `Currently saved: ${saved.twilio.authTokenMask ?? '••••'}. Leave blank to keep.` : 'Encrypted at rest and never shown again.'}
                />
              </div>
            </>
          )}

          {(saved.msg91.hasAuthKey || saved.twilio.hasAuthToken) && form.provider === 'NONE' && canEdit && (
            <div className="sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => set({ templateId: '', senderId: '', authKey: '', accountSid: '', fromNumber: '', authToken: '', clearSecrets: true })}>
                Clear saved SMS credentials
              </Button>
              {form.clearSecrets && <p className="mt-1 text-xs text-muted">Saved SMS keys will be deleted when you save.</p>}
            </div>
          )}
        </fieldset>

        <div className="sm:col-span-2">
          {canEdit ? <Button type="submit" loading={save.isPending}>Save SMS settings</Button> : <p className="text-sm text-muted">Your role can view these settings but not change them.</p>}
        </div>
      </form>
    </Card>
  )
}

export default function SmsSettingsCard({ canEdit }: { canEdit: boolean }) {
  const q = useSmsSettings()
  if (q.isLoading) return <Card className="mt-6 p-5"><Spinner /></Card>
  if (q.isError) return <Card className="mt-6 p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  return <SmsSettingsForm saved={q.data!} canEdit={canEdit} />
}
