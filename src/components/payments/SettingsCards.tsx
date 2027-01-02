import { useState, type FormEvent } from 'react'
import { ops } from '@/api'
import { useBusinessMutation, usePaymentSettings, useWeatherPricing } from '@/api/hooks'
import { validatePaymentSettings, validateWeather, type PaymentSettings, type StripeSettingsInput, type WeatherPricing } from '@/lib/payments'
import { Alert, Badge, Button, Card, ErrorState, SelectField, Spinner, TextField, Toggle } from '@/components/ui'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '')

/**
 * How this business takes payment. Cash is always on. Card payments (Stripe) can be configured per business with that
 * business's own Stripe publishable key, secret key, and webhook secret. UPI needs a configured UPI provider.
 * Commission recovery decides whether commission owed from cash fares is taken from a driver's later online earnings automatically.
 */
export function PaymentSettingsCard({ canEdit }: { canEdit: boolean }) {
  const q = usePaymentSettings()
  if (q.isLoading) return <Card className="mt-6 p-5"><Spinner /></Card>
  if (q.isError) return <Card className="mt-6 p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  return <PaymentSettingsForm saved={q.data!} canEdit={canEdit} />
}

export function PaymentSettingsForm({ saved, canEdit }: { saved: PaymentSettings; canEdit: boolean }) {
  const savedStripe = saved.stripe ?? null
  const [form, setForm] = useState({
    upi: saved.enabledMethods.includes('UPI'),
    card: saved.enabledMethods.includes('CARD'),
    provider: saved.provider ?? '',
    commissionRecovery: saved.commissionRecovery,
    window: String(saved.paymentWindowMinutes),
    stripePublishableKey: savedStripe?.publishableKey ?? '',
    stripeSecretKey: '',
    stripeWebhookSecret: '',
    clearStripe: false,
  })
  const [touched, setTouched] = useState(false)
  const save = useBusinessMutation(
    (v: NonNullable<ReturnType<typeof validatePaymentSettings>['value']> & { stripe?: StripeSettingsInput }) => ops.payments.updateSettings(v),
    {
      success: 'Payment settings saved',
      onSuccess: () => setForm((prev) => ({ ...prev, stripeSecretKey: '', stripeWebhookSecret: '', clearStripe: false })),
    }
  )
  const noUpiProvider = saved.availableProviders.filter((p) => p !== 'STRIPE').length === 0 && !saved.availableProviders.includes('STRIPE')
  const check = validatePaymentSettings(form, saved.availableProviders, savedStripe)
  const errors: Record<string, string | undefined> = {
    ...(touched ? check.errors : {}),
    ...save.fieldErrors,
    ...(save.fieldErrors['stripe.publishableKey'] ? { stripePublishableKey: save.fieldErrors['stripe.publishableKey'] } : {}),
    ...(save.fieldErrors['stripe.secretKey'] ? { stripeSecretKey: save.fieldErrors['stripe.secretKey'] } : {}),
    ...(save.fieldErrors['stripe.webhookSecret'] ? { stripeWebhookSecret: save.fieldErrors['stripe.webhookSecret'] } : {}),
  }
  const change = (next: Partial<typeof form>) => { setForm({ ...form, ...next, clearStripe: next.clearStripe ?? false }); save.reset() }
  const onlineOn = form.upi || form.card
  const providerChoices = [...new Set([...saved.availableProviders, ...(form.card || form.provider === 'STRIPE' ? ['STRIPE'] : [])])]
  const showStripeCreds = form.card || form.provider === 'STRIPE' || savedStripe?.source === 'tenant'
  const webhookUrl = saved.webhookPath ? `${API_BASE}${saved.webhookPath}` : ''

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (check.value) save.mutate(check.value)
  }

  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Payment methods</h2>
        {savedStripe && (
          <Badge kind={savedStripe.configured ? 'ok' : 'neutral'}>
            {savedStripe.configured ? (savedStripe.source === 'tenant' ? 'Business Stripe configured' : 'Stripe via server fallback') : 'Stripe not configured'}
          </Badge>
        )}
      </div>
      <p className="mb-4 mt-1 text-sm text-muted">Cash is always available: the driver collects it and confirms the amount in the app, and the business is owed its commission. Online (Card / UPI) payments are verified by the payment provider, never by a phone.</p>
      <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <fieldset disabled={!canEdit || save.isPending} className="contents">
          <div className="sm:col-span-2 space-y-2">
            <Toggle label="Cash" checked disabled onChange={() => {}} />
            <Toggle
              label="Card payment (Stripe)"
              checked={form.card}
              onChange={(on) => change({ card: on, ...(on && !form.provider ? { provider: 'STRIPE' } : {}) })}
            />
            <div>
              <Toggle label="Online payment (UPI)" checked={form.upi} disabled={noUpiProvider && !form.upi} onChange={(on) => change({ upi: on })} />
              {noUpiProvider && <p className="mt-1 text-xs text-muted">Not available yet: UPI needs a UPI payment provider account integrated and tested. You can enable Card payment (Stripe) with your business Stripe keys below.</p>}
            </div>
          </div>
          {onlineOn && (
            <SelectField label="Payment provider" value={form.provider} error={errors.provider ?? errors.enabledMethods} onChange={(e) => change({ provider: e.target.value })}>
              <option value="">Choose a provider</option>
              {providerChoices.map((p) => <option key={p} value={p}>{p === 'MOCK' ? 'Mock (testing only)' : p === 'STRIPE' ? 'Stripe (Cards)' : p}</option>)}
            </SelectField>
          )}
          <SelectField label="Commission from cash fares" value={form.commissionRecovery} error={errors.commissionRecovery} onChange={(e) => change({ commissionRecovery: e.target.value as PaymentSettings['commissionRecovery'] })}
            hint="Take it from the driver's later online earnings automatically, or only when you choose to. Check your driver agreement allows automatic recovery.">
            <option value="DEDUCT_FROM_PAYABLE">Recover automatically from online earnings</option>
            <option value="MANUAL_ONLY">Only when I recover it</option>
          </SelectField>
          <TextField label="Minutes a rider has to pay online" inputMode="numeric" value={form.window} error={errors.paymentWindowMinutes} onChange={(e) => change({ window: e.target.value })} hint="5 to 60." />

          {showStripeCreds && (
            <div className="sm:col-span-2 rounded-lg border border-black/10 bg-black/[0.02] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Stripe gateway credentials (for this business)</h3>
                  <p className="text-xs text-muted">Stored encrypted per business. Secret keys are never shown again once saved.</p>
                </div>
                {savedStripe?.source === 'tenant' && canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      const next = { ...form, card: false, provider: form.provider === 'STRIPE' ? '' : form.provider, stripePublishableKey: '', stripeSecretKey: '', stripeWebhookSecret: '', clearStripe: true }
                      setForm(next)
                      save.reset()
                    }}
                  >
                    Clear business Stripe keys
                  </Button>
                )}
              </div>
              {form.clearStripe && <Alert kind="warn">Saved Stripe keys will be cleared when you save settings.</Alert>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <TextField
                    label="Stripe Publishable Key"
                    placeholder="pk_live_... or pk_test_..."
                    value={form.stripePublishableKey}
                    error={errors.stripePublishableKey}
                    onChange={(e) => change({ stripePublishableKey: e.target.value })}
                    hint="Sent to this business's Rider app when card payment is enabled."
                  />
                </div>
                <TextField
                  label="Stripe Secret Key"
                  type="password"
                  autoComplete="new-password"
                  placeholder={savedStripe?.hasSecretKey ? `Saved (${savedStripe.secretKeyMask ?? '••••'}) — enter to replace` : 'sk_live_... or sk_test_...'}
                  value={form.stripeSecretKey}
                  error={errors.stripeSecretKey}
                  onChange={(e) => change({ stripeSecretKey: e.target.value })}
                  hint={savedStripe?.hasSecretKey ? `Currently saved: ${savedStripe.secretKeyMask ?? '••••'}. Leave blank to keep.` : 'Starts with sk_live_ or sk_test_.'}
                />
                <TextField
                  label="Stripe Webhook Signing Secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder={savedStripe?.hasWebhookSecret ? `Saved (${savedStripe.webhookSecretMask ?? '••••'}) — enter to replace` : 'whsec_...'}
                  value={form.stripeWebhookSecret}
                  error={errors.stripeWebhookSecret}
                  onChange={(e) => change({ stripeWebhookSecret: e.target.value })}
                  hint={savedStripe?.hasWebhookSecret ? `Currently saved: ${savedStripe.webhookSecretMask ?? '••••'}. Leave blank to keep.` : 'Starts with whsec_.'}
                />
              </div>
              {webhookUrl && (
                <div className="text-xs text-muted">
                  Stripe Webhook URL for this business: <code className="select-all rounded bg-black/5 px-1.5 py-0.5 font-mono text-ink">{webhookUrl}</code>
                </div>
              )}
            </div>
          )}
        </fieldset>
        <div className="sm:col-span-2">
          {canEdit ? <Button type="submit" loading={save.isPending}>Save payment settings</Button> : <p className="text-sm text-muted">Your role can view these settings but not change them.</p>}
        </div>
      </form>
    </Card>
  )
}

/**
 * Weather-based pricing. Off until switched on. It only has effect on fare rules that have surge switched on, shares the rule's maximum
 * with demand surge, shows as its own line in the estimate, and if the weather cannot be read the fare is simply not changed.
 */
export function WeatherPricingCard({ canEdit }: { canEdit: boolean }) {
  const q = useWeatherPricing()
  if (q.isLoading) return <Card className="mb-6 p-5"><Spinner /></Card>
  if (q.isError) return <Card className="mb-6 p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  return <WeatherPricingForm saved={q.data!} canEdit={canEdit} />
}

const asText = (n: number | undefined) => (n && n > 1 ? String(n) : '')

export function WeatherPricingForm({ saved, canEdit }: { saved: WeatherPricing; canEdit: boolean }) {
  const [form, setForm] = useState({ enabled: saved.enabled, multipliers: Object.fromEntries(saved.conditions.map((c) => [c.key, asText(saved.multipliers[c.key])])), maxMultiplier: String(saved.maxMultiplier) })
  const [touched, setTouched] = useState(false)
  const save = useBusinessMutation((v: NonNullable<ReturnType<typeof validateWeather>['value']>) => ops.payments.updateWeather(v), { success: 'Weather pricing saved' })
  const check = validateWeather(form)
  const errors = { ...(touched ? check.errors : {}), ...save.fieldErrors }
  const set = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch }); save.reset() }

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (check.value) save.mutate(check.value)
  }

  return (
    <Card className="mb-6 p-5">
      <h2 className="font-semibold">Weather pricing</h2>
      <p className="mb-3 mt-1 text-sm text-muted">Raise the fare a little while the weather at the pickup is bad. Leave a condition blank (or 1) to charge nothing extra for it.</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        <fieldset disabled={!canEdit || save.isPending} className="space-y-4">
          <Toggle label="Charge for bad weather" checked={form.enabled} onChange={(enabled) => set({ enabled })} />
          <div className="grid gap-3 sm:grid-cols-3">
            {saved.conditions.map((c) => (
              <TextField key={c.key} label={`${c.label} (×)`} inputMode="decimal" placeholder="1" value={form.multipliers[c.key] ?? ''} hint={c.hint} error={errors[`multipliers.${c.key}`]} onChange={(e) => set({ multipliers: { ...form.multipliers, [c.key]: e.target.value } })} />
            ))}
            <TextField label="Most weather can add (×)" inputMode="decimal" value={form.maxMultiplier} error={errors.maxMultiplier} hint="No condition is ever charged above this." onChange={(e) => set({ maxMultiplier: e.target.value })} />
          </div>
        </fieldset>
        <Alert kind="info"><ul className="list-disc space-y-1 pl-5">{saved.notes.map((n) => <li key={n}>{n}</li>)}</ul></Alert>
        {canEdit ? <Button type="submit" loading={save.isPending}>Save weather pricing</Button> : <p className="text-sm text-muted">Your role can view this setting but not change it.</p>}
      </form>
    </Card>
  )
}
