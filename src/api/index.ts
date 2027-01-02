import type {
  SetupDraftSaved, SetupDraftData, SosItem, SosList, SmsSettings, SmsSettingsInput,
  AdminUser, Business, CancellationPolicy, Category, CategoryInput, CreatedBusiness, CreatedUser, FarePreview,
  FareRule, FareRuleFields, LocateResult, Market, NewBusinessInput, NewUserInput, Overview, PolicyFields, Region, Session, SetupStatus,
} from '@/lib/types'
import type {
  AssignSubscriptionInput, BillingDetails, BillingRunResult, PlatformSettingsInput, TwoFactorChallenge, TwoFactorSetup, BusinessBilling, Invoice, InvoiceType, PaymentMethod, Plan, PlanInput, PlatformSettings, RevenueSummary, Subscription, AlertsPayload, AuditPage, PlatformAuditPage, IssueDetail, IssuePage, IssueStatus, LostItemPage, LostItemReport, LostItemStatus, PayoutDetail, PayoutItem, PayoutPage, PayoutSettings, AppVersions, TollSettings, ConfigHistoryPage, ConfigVersionDetail, SurgeStatus, PolicyChange, ChatMessageItem, ChatSettings, PricingDraft, PricingVersionPage, PricingVersionDetail, PricingSchedules, IncentiveItem, IncentiveInput, AdjustmentItem, CouponItem, CouponInput, CouponUse, LegalDoc, LegalOverviewItem, LegalAcceptanceCount, LiveMapData, ReportData, OpsStats, PlatformOverview, RiderDetail, RiderItem, TripDetail, TripItem, Availability, DocumentsPayload, DriverDetail, DriverInput, DriverListItem, HistoryEntry, Paged, RequirementDef, VehicleDetail, VehicleInput, RideSettings, VehicleListItem, VerificationStatus,
} from '@/lib/types'
import type { CommissionReport, Finding, PaymentDetail, PaymentPage, PaymentSettings, StripeSettingsInput, ReconcileRun, WeatherPricing, AdminPayment, PaymentRefundRow } from '@/lib/payments'
import { useAuth } from '@/store/auth'

const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '')

/** False when the build was made without VITE_API_BASE_URL; every request would then go to the wrong server. */
export const API_CONFIGURED = BASE !== ''
export const NOT_CONFIGURED_MESSAGE =
  'This dashboard is not connected to a server: the API address (VITE_API_BASE_URL) was not set when it was built. Set it in the hosting settings and redeploy.'

/** An API failure with the server's message and, for validation errors, a message per field. */
export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string>
  constructor(message: string, status: number, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

/** Which business a request is for. The server checks it against the signed-in account; this is only a request. */
function currentAppId(): string | null {
  const { session, activeTenantId } = useAuth.getState()
  if (!session) return null
  return session.user.role === 'super_admin' ? activeTenantId : session.user.tenantId
}

async function request<T>(path: string, init: RequestInit & { business?: boolean } = {}): Promise<T> {
  if (!API_CONFIGURED) throw new ApiError(NOT_CONFIGURED_MESSAGE, 0)
  const { business, ...fetchInit } = init
  // An action with no data (such as confirming setup) still sends a JSON body, so every server accepts it.
  if (fetchInit.body === undefined && ['POST', 'PUT', 'PATCH'].includes(fetchInit.method ?? '')) fetchInit.body = '{}'
  const token = useAuth.getState().session?.token
  const appId = business ? currentAppId() : null
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...fetchInit,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(appId ? { 'X-App-Id': appId } : {}),
        ...fetchInit.headers,
      },
    })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }
  const body = await res.json().catch(() => ({}))
  // A 401 on a signed-in request means the session ended; a failed sign-in is also a 401 but has no token yet.
  // (changing the password can also answer 401 from an older server when the current password is wrong; that is a form error)
  if (res.status === 401 && token && !path.endsWith('/auth/change-password')) useAuth.getState().logout()
  if (!res.ok) throw new ApiError(body?.message ?? `Request failed (${res.status})`, res.status, body?.errors ?? {})
  return (body?.data ?? body) as T
}

/**
 * Downloads a CSV the server builds. The file is fetched with the same sign-in and business headers as every other request
 * (a plain link could not send them) and then handed to the browser as a download.
 */
export async function downloadFile(path: string, fallbackName: string): Promise<{ rows: number | null; truncated: boolean }> {
  if (!API_CONFIGURED) throw new ApiError(NOT_CONFIGURED_MESSAGE, 0)
  const token = useAuth.getState().session?.token
  const appId = currentAppId()
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(appId ? { 'X-App-Id': appId } : {}) } })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }
  if (res.status === 401 && token) useAuth.getState().logout()
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(body?.message ?? `Download failed (${res.status})`, res.status, body?.errors ?? {})
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  const header = res.headers.get('x-row-count')
  const rows = header === null ? NaN : Number(header)
  return { rows: Number.isFinite(rows) ? rows : null, truncated: res.headers.get('x-truncated') === 'true' }
}

/** Sends one file as multipart form data with the same sign-in and business headers as every other request. */
export async function uploadFile<T>(path: string, file: File, field = 'file'): Promise<T> {
  if (!API_CONFIGURED) throw new ApiError(NOT_CONFIGURED_MESSAGE, 0)
  const token = useAuth.getState().session?.token
  const appId = currentAppId()
  const form = new FormData()
  form.append(field, file)
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', body: form, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(appId ? { 'X-App-Id': appId } : {}) } })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }
  const body = await res.json().catch(() => ({}))
  if (res.status === 401 && token) useAuth.getState().logout()
  if (!res.ok) throw new ApiError(body?.message ?? `Upload failed (${res.status})`, res.status, body?.errors ?? {})
  return (body?.data ?? body) as T
}

const qsOf = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

const json = (body: unknown) => JSON.stringify(body)
const q = (appId: string | null) => (appId ? `?tenantId=${encodeURIComponent(appId)}` : '')

export const api = {
  login: (email: string, password: string) =>
    request<Session | TwoFactorChallenge>('/api/admin/auth/login', { method: 'POST', body: json({ email, password }) }),
  verifyTwoFactor: (challenge: string, input: { code: string } | { recoveryCode: string }) =>
    request<Session>('/api/admin/auth/2fa/verify', { method: 'POST', body: json({ challenge, ...input }) }),
  twoFactor: {
    setup: () => request<TwoFactorSetup>('/api/admin/auth/2fa/setup', { method: 'POST' }),
    enable: (code: string) => request<Session & { recoveryCodes: string[] }>('/api/admin/auth/2fa/enable', { method: 'POST', body: json({ code }) }),
    disable: (password: string, code: string) => request<Session>('/api/admin/auth/2fa/disable', { method: 'POST', body: json({ password, code }) }),
  },
  forgotPassword: (email: string) => request<{ message: string }>('/api/admin/auth/forgot-password', { method: 'POST', body: json({ email }) }),
  resetPassword: (token: string, password: string) => request<{ role: 'super_admin' | 'client_admin' | 'operations' | 'support' | 'finance' }>('/api/admin/auth/reset-password', { method: 'POST', body: json({ token, password }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<Session>('/api/admin/auth/change-password', { method: 'POST', body: json({ currentPassword, newPassword }) }),

  // platform (businesses and team)
  businesses: {
    list: () => request<Business[]>('/api/admin/tenants'),
    update: (appId: string, input: { name?: string; appName?: string; city?: string; plan?: Business['plan'] }) =>
      request<Business>(`/api/admin/tenants/${appId}`, { method: 'PATCH', body: json(input) }),
    create: (input: NewBusinessInput) => request<CreatedBusiness>('/api/admin/tenants', { method: 'POST', body: json(input) }),
    remove: (appId: string) => request<{ deleted: string }>(`/api/admin/tenants/${appId}`, { method: 'DELETE', body: json({ confirm: appId }) }),
    setStatus: (appId: string, status: Business['status']) =>
      request<Business>(`/api/admin/tenants/${appId}/status`, { method: 'PATCH', body: json({ status }) }),
  },
  users: {
    list: (appId: string | null) => request<AdminUser[]>(`/api/admin/users${q(appId)}`),
    create: (input: NewUserInput) => request<CreatedUser>('/api/admin/users', { method: 'POST', body: json(input) }),
    setActive: (userId: string, active: boolean) =>
      request<AdminUser>(`/api/admin/users/${userId}/active`, { method: 'PATCH', body: json({ active }) }),
    update: (userId: string, input: { name?: string; role?: NewUserInput['role'] }) =>
      request<AdminUser>(`/api/admin/users/${userId}`, { method: 'PATCH', body: json(input) }),
    resetPassword: (userId: string) => request<CreatedUser>(`/api/admin/users/${userId}/reset-password`, { method: 'POST' }),
    resetTwoFactor: (userId: string) => request<AdminUser>(`/api/admin/users/${userId}/reset-2fa`, { method: 'POST' }),
  },

  // one business's configuration (the X-App-Id header names the business)
  business: {
    overview: () => request<Overview>('/api/admin/business/overview', { business: true }),
    updateSettings: (input: Partial<Pick<Business, 'name' | 'appName' | 'brandColor' | 'logoUrl' | 'supportEmail' | 'supportPhone'>>) =>
      request<Business>('/api/admin/business/settings', { method: 'PUT', body: json(input), business: true }),
    smsSettings: () => request<SmsSettings>('/api/admin/business/sms-settings', { business: true }),
    updateSmsSettings: (input: SmsSettingsInput) => request<SmsSettings>('/api/admin/business/sms-settings', { method: 'PUT', body: json(input), business: true }),
    chatSettings: () => request<ChatSettings>('/api/admin/business/chat-settings', { business: true }),
    updateChatSettings: (enabled: boolean) => request<ChatSettings>('/api/admin/business/chat-settings', { method: 'PUT', body: json({ enabled }), business: true }),
    tollSettings: () => request<TollSettings>('/api/admin/business/toll-settings', { business: true }),
    updateTollSettings: (input: { enabled: boolean; maxToll: number }) => request<TollSettings>('/api/admin/business/toll-settings', { method: 'PUT', body: json(input), business: true }),
    appVersions: () => request<AppVersions>('/api/admin/business/app-versions', { business: true }),
    updateAppVersions: (input: AppVersions) => request<AppVersions>('/api/admin/business/app-versions', { method: 'PUT', body: json({ rider: input.rider, driver: input.driver }), business: true }),
    uploadLogo: (file: File) => uploadFile<{ logoUrl: string }>('/api/admin/business/logo', file),
    removeLogo: () => request<{ logoUrl: string }>('/api/admin/business/logo', { method: 'DELETE', business: true }),
    setMarket: (market: Market) => request<Business>('/api/admin/business/market', { method: 'PUT', body: json(market), business: true }),
    completeSetup: () => request<SetupStatus>('/api/admin/business/setup/complete', { method: 'POST', business: true }),

    regions: () => request<Region[]>('/api/admin/business/regions', { business: true }),
    sos: (status: 'open' | 'resolved' | 'all') => request<SosList>(`/api/admin/business/sos?status=${status}`, { business: true }),
    acknowledgeSos: (id: string) => request<SosItem>(`/api/admin/business/sos/${encodeURIComponent(id)}/acknowledge`, { method: 'POST', business: true }),
    resolveSos: (id: string, note: string) => request<SosItem>(`/api/admin/business/sos/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: json({ note }), business: true }),
    setupDraft: () => request<SetupDraftData>('/api/admin/business/setup/draft', { business: true }),
    discardSetupDraft: (id?: string) => request<{ discarded: number }>(`/api/admin/business/setup/draft${id ? `/${encodeURIComponent(id)}` : ''}`, { method: 'DELETE', business: true }),
    publishSetup: (note: string) => request<{ published: { added: number; changed: number } }>('/api/admin/business/setup/publish', { method: 'POST', body: json({ note }), business: true }),
    setSetupWorkflow: (mode: 'direct' | 'draft') => request<{ mode: string }>('/api/admin/business/setup/workflow', { method: 'PUT', body: json({ mode }), business: true }),
    addRegions: (input: { state: string; cities: (string | { name: string; lat: number; lng: number })[]; zoneName: string; radiusKm: number | string }) =>
      request<{ created: Region[]; skipped: string[] } | SetupDraftSaved>('/api/admin/business/regions', { method: 'POST', body: json(input), business: true }),
    updateRegion: (id: string, input: { zoneName?: string; active?: boolean; center?: { lat: number | string; lng: number | string } | null; radiusKm?: number | string }) =>
      request<Region | SetupDraftSaved>(`/api/admin/business/regions/${id}`, { method: 'PATCH', body: json(input), business: true }),

    locate: (point: { lat: number | string; lng: number | string }) =>
      request<LocateResult>('/api/admin/business/regions/locate', { method: 'POST', body: json(point), business: true }),

    categories: () => request<Category[]>('/api/admin/business/categories', { business: true }),
    createCategory: (input: CategoryInput) =>
      request<Category | SetupDraftSaved>('/api/admin/business/categories', { method: 'POST', body: json(input), business: true }),
    updateCategory: (id: string, input: Partial<CategoryInput> & { active?: boolean }) =>
      request<Category | SetupDraftSaved>(`/api/admin/business/categories/${id}`, { method: 'PATCH', body: json(input), business: true }),

    fareRules: () => request<FareRule[]>('/api/admin/business/fare-rules', { business: true }),
    saveFareRule: (input: FareRuleFields & { categoryId: string; regionId: string | null }) =>
      request<FareRule>('/api/admin/business/fare-rules', { method: 'PUT', body: json(input), business: true }),
    deleteFareRule: (id: string) => request<{ id: string }>(`/api/admin/business/fare-rules/${id}`, { method: 'DELETE', business: true }),
    surge: () => request<SurgeStatus>('/api/admin/business/surge', { business: true }),
    setSurgePaused: (paused: boolean) => request<{ paused: boolean }>('/api/admin/business/surge-settings', { method: 'PUT', body: json({ paused }), business: true }),
    pricingDraft: () => request<PricingDraft>('/api/admin/business/pricing/draft', { business: true }),
    discardPricingDraft: (key?: string) => request<{ discarded: number }>(`/api/admin/business/pricing/draft${key ? `/${encodeURIComponent(key)}` : ''}`, { method: 'DELETE', business: true }),
    publishPricing: (note: string, effectiveAt?: string) => request<{ published?: number; scheduled?: boolean; scheduleId?: string; version: number | null }>('/api/admin/business/pricing/publish', { method: 'POST', body: json({ note, ...(effectiveAt ? { effectiveAt } : {}) }), business: true }),
    pricingSchedules: () => request<PricingSchedules>('/api/admin/business/pricing/schedules', { business: true }),
    cancelPricingSchedule: (id: string) => request<{ cancelled: string; restoredAsDrafts: number }>(`/api/admin/business/pricing/schedules/${id}/cancel`, { method: 'POST', body: json({}), business: true }),
    setPricingWorkflow: (mode: 'direct' | 'draft') => request<{ mode: string }>('/api/admin/business/pricing/workflow', { method: 'PUT', body: json({ mode }), business: true }),
    pricingVersions: (page: number) => request<PricingVersionPage>(`/api/admin/business/pricing/versions?page=${page}`, { business: true }),
    pricingVersion: (version: number) => request<PricingVersionDetail>(`/api/admin/business/pricing/versions/${version}`, { business: true }),
    rollbackPricing: (version: number) => request<{ restoredFrom: number; version: number | null }>(`/api/admin/business/pricing/versions/${version}/rollback`, { method: 'POST', body: json({}), business: true }),
    previewFare: (rule: FareRuleFields, trip: Record<string, number | string>) =>
      request<FarePreview>('/api/admin/business/fare-preview', { method: 'POST', body: json({ rule, trip }), business: true }),

    policies: () => request<CancellationPolicy[]>('/api/admin/business/cancellation-policies', { business: true }),
    savePolicy: (input: PolicyFields & { categoryId: string; regionId: string | null }) =>
      request<CancellationPolicy>('/api/admin/business/cancellation-policies', { method: 'PUT', body: json(input), business: true }),
    policyHistory: () => request<{ items: PolicyChange[] }>('/api/admin/business/cancellation-policies/history', { business: true }),
    restorePolicy: (id: string, force: boolean) =>
      request<{ restored?: string; unchanged?: boolean }>(`/api/admin/business/cancellation-policies/history/${id}/restore`, { method: 'POST', body: json({ force }), business: true }),
    deletePolicy: (id: string) =>
      request<{ id: string }>(`/api/admin/business/cancellation-policies/${id}`, { method: 'DELETE', business: true }),
  },
}

// ---- drivers, vehicles, documents and verification ----


const qs = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}
const biz = (path: string, init: RequestInit = {}) => request<never>(`/api/admin/business${path}`, { ...init, business: true }) as Promise<unknown>
const get = <T>(path: string) => biz(path) as Promise<T>
const send = <T>(method: string, path: string, body?: unknown) => biz(path, { method, body: body === undefined ? undefined : json(body) }) as Promise<T>

export type DocumentKind = 'drivers' | 'vehicles'

/**
 * Uploads one document (multipart) and reports progress. fetch cannot report upload progress, so this uses XMLHttpRequest;
 * it sends the same sign-in token and business header as every other request.
 */
export function uploadDocument(
  kind: DocumentKind,
  id: string,
  fields: { type: string; number?: string; expiryDate?: string },
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<{ document: unknown; verificationStatus: VerificationStatus }> {
  if (!API_CONFIGURED) return Promise.reject(new ApiError(NOT_CONFIGURED_MESSAGE, 0))
  const token = useAuth.getState().session?.token
  const appId = currentAppId()
  const form = new FormData()
  form.append('type', fields.type)
  if (fields.number) form.append('number', fields.number)
  if (fields.expiryDate) form.append('expiryDate', fields.expiryDate)
  form.append('file', file)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${BASE}/api/admin/business/${kind}/${id}/documents`)
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    if (appId) xhr.setRequestHeader('X-App-Id', appId)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total) }
    xhr.onerror = () => reject(new ApiError('Cannot reach the server. Check your connection and try again.', 0))
    xhr.onload = () => {
      let body: { data?: never; message?: string; errors?: Record<string, string> } = {}
      try { body = JSON.parse(xhr.responseText) } catch { /* not JSON */ }
      if (xhr.status === 401 && token) useAuth.getState().logout()
      if (xhr.status >= 200 && xhr.status < 300) resolve(body.data as never)
      else reject(new ApiError(body.message ?? `Upload failed (${xhr.status})`, xhr.status, body.errors ?? {}))
    }
    xhr.send(form)
  })
}

export const platform = {
  overview: () => request<PlatformOverview>('/api/admin/platform/overview'),
  revenue: (params: Record<string, string | undefined> = {}) => request<RevenueSummary>(`/api/admin/platform/revenue/summary${qsOf(params)}`),
  invoices: (params: Record<string, string | number | undefined>) => request<Paged<Invoice>>(`/api/admin/platform/invoices${qsOf(params)}`),
  plans: () => request<Plan[]>('/api/admin/platform/plans'),
  createPlan: (input: PlanInput) => request<Plan>('/api/admin/platform/plans', { method: 'POST', body: json(input) }),
  updatePlan: (id: string, input: Partial<PlanInput>) => request<Plan>(`/api/admin/platform/plans/${id}`, { method: 'PATCH', body: json(input) }),
  settings: () => request<PlatformSettings>('/api/admin/platform/settings'),
  saveSettings: (input: PlatformSettingsInput) => request<PlatformSettings>('/api/admin/platform/settings', { method: 'PUT', body: json(input) }),
  runBilling: () => request<BillingRunResult>('/api/admin/platform/billing/run', { method: 'POST' }),
  saveBillingDetails: (appId: string, input: Partial<BillingDetails>) => request<{ details: BillingDetails }>(`/api/admin/tenants/${appId}/billing-details`, { method: 'PUT', body: json(input) }),
  emailInvoice: (id: string, to?: string) => request<Invoice>(`/api/admin/invoices/${id}/send`, { method: 'POST', body: json(to ? { to } : {}) }),
  billing: (appId: string) => request<BusinessBilling>(`/api/admin/tenants/${appId}/billing`),
  assignSubscription: (appId: string, input: AssignSubscriptionInput) =>
    request<{ subscription: Subscription; setupInvoice: Invoice | null }>(`/api/admin/tenants/${appId}/subscription`, { method: 'PUT', body: json(input) }),
  renewSubscription: (appId: string, invoice: boolean) =>
    request<{ subscription: Subscription; invoice: Invoice | null }>(`/api/admin/tenants/${appId}/subscription/renew`, { method: 'POST', body: json({ invoice }) }),
  cancelSubscription: (appId: string, reason: string) =>
    request<{ subscription: Subscription }>(`/api/admin/tenants/${appId}/subscription/cancel`, { method: 'POST', body: json({ reason }) }),
  issueInvoice: (appId: string, input: { type?: InvoiceType; amount?: number | string; periodStart?: string; periodEnd?: string; dueDate?: string; description?: string }) =>
    request<Invoice>(`/api/admin/tenants/${appId}/invoices`, { method: 'POST', body: json(input) }),
  payInvoice: (id: string, input: { paymentMethod: PaymentMethod; reference?: string; paidAt?: string }) =>
    request<Invoice>(`/api/admin/invoices/${id}/pay`, { method: 'POST', body: json(input) }),
  voidInvoice: (id: string, reason: string) => request<Invoice>(`/api/admin/invoices/${id}/void`, { method: 'POST', body: json({ reason }) }),
  refundInvoice: (id: string, input: { amount: number | string; reason: string }) => request<Invoice>(`/api/admin/invoices/${id}/refund`, { method: 'POST', body: json(input) }),
  team: {
    list: () => request<AdminUser[]>('/api/admin/platform/team'),
    create: (input: { name: string; email: string }) => request<CreatedUser>('/api/admin/platform/team', { method: 'POST', body: json(input) }),
    rename: (id: string, name: string) => request<AdminUser>(`/api/admin/platform/team/${id}`, { method: 'PATCH', body: json({ name }) }),
    setActive: (id: string, active: boolean) => request<AdminUser>(`/api/admin/platform/team/${id}/active`, { method: 'PATCH', body: json({ active }) }),
    resetPassword: (id: string) => request<CreatedUser>(`/api/admin/platform/team/${id}/reset-password`, { method: 'POST' }),
    resetTwoFactor: (id: string) => request<AdminUser>(`/api/admin/platform/team/${id}/reset-2fa`, { method: 'POST' }),
  },
  audit: (params: Record<string, string | number | undefined>) => request<PlatformAuditPage>(`/api/admin/platform/audit${qs(params)}`),
}

export const ops = {
  audit: (params: Record<string, string | number | undefined>) => get<AuditPage>(`/audit${qs(params)}`),
  alerts: () => get<AlertsPayload>('/alerts'),
  liveMap: () => get<LiveMapData>('/live-map'),
  support: {
    list: (params: Record<string, string | number | undefined>) => get<IssuePage>(`/support/issues${qs(params)}`),
    get: (id: string) => get<IssueDetail>(`/support/issues/${id}`),
    update: (id: string, input: { status?: IssueStatus; note?: string }) => send<{ id: string; status: IssueStatus }>('POST', `/support/issues/${id}`, input),
  },
  lostItems: {
    list: (params: Record<string, string | number | undefined>) => get<LostItemPage>(`/support/lost-items${qs(params)}`),
    update: (reportId: string, input: { status?: LostItemStatus; adminNotes?: string }) => send<LostItemReport>('PATCH', `/support/lost-items/${reportId}`, input),
    addMessage: (reportId: string, text: string) => send<LostItemReport>('POST', `/support/lost-items/${reportId}/messages`, { text }),
  },
  payouts: {
    list: (params: Record<string, string | number | undefined>) => get<PayoutPage>(`/payouts${qs(params)}`),
    get: (id: string) => get<PayoutDetail>(`/payouts/${id}`),
    start: (id: string) => send<PayoutItem>('POST', `/payouts/${id}/start`, {}),
    pay: (id: string, reference: string) => send<PayoutItem>('POST', `/payouts/${id}/pay`, { reference }),
    fail: (id: string, reason: string) => send<PayoutItem>('POST', `/payouts/${id}/fail`, { reason }),
    settings: () => get<PayoutSettings>('/payout-settings'),
    updateSettings: (input: { commissionPercent: number; minWithdrawal: number; cashWithdrawable: boolean; processingNote: string }) => send<PayoutSettings>('PUT', '/payout-settings', input),
  },
  /** Commission and Collections: payments, refunds, cash decisions, commission owed by drivers, reconciliation, and the payment and weather settings. */
  payments: {
    list: (params: Record<string, string | number | undefined>) => get<PaymentPage>(`/payments${qs(params)}`),
    get: (id: string) => get<PaymentDetail>(`/payments/${encodeURIComponent(id)}`),
    refund: (id: string, input: { amountMinor: number; reason: string; idempotencyKey: string }) =>
      send<{ refund: PaymentRefundRow; duplicate: boolean }>('POST', `/payments/${encodeURIComponent(id)}/refund`, { amount_minor: input.amountMinor, reason: input.reason, idempotency_key: input.idempotencyKey }),
    resolveCash: (id: string, input: { action: 'CONFIRM' | 'ADJUST'; adjustedFareMinor?: number | null; reason: string }) =>
      send<{ payment: AdminPayment }>('POST', `/payments/${encodeURIComponent(id)}/cash/resolve`, { action: input.action, adjusted_fare_minor: input.adjustedFareMinor ?? undefined, reason: input.reason }),
    commission: () => get<CommissionReport>('/commission'),
    recover: (driverId: string) => send<{ recovered_minor: number; duplicate: boolean }>('POST', `/commission/drivers/${encodeURIComponent(driverId)}/recover`, {}),
    reconciliation: (status: 'open' | 'resolved' | '') => get<{ items: Finding[] }>(`/reconciliation${qs({ status })}`),
    reconcile: () => send<ReconcileRun>('POST', '/reconciliation/run', {}),
    resolveFinding: (id: string, note: string) => send<{ finding: Finding }>('POST', `/reconciliation/${encodeURIComponent(id)}/resolve`, { note }),
    settings: () => get<PaymentSettings>('/payment-settings'),
    updateSettings: (input: { enabledMethods: string[]; provider: string | null; commissionRecovery: string; paymentWindowMinutes: number; stripe?: StripeSettingsInput }) => send<PaymentSettings>('PUT', '/payment-settings', input),
    weather: () => get<WeatherPricing>('/weather-pricing'),
    updateWeather: (input: { enabled: boolean; multipliers: Record<string, number>; maxMultiplier: number }) => send<WeatherPricing>('PUT', '/weather-pricing', input),
  },
  legal: {
    overview: () => get<{ items: LegalOverviewItem[] }>('/legal'),
    versions: (type: string, params: Record<string, string | number | undefined>) => get<Paged<LegalDoc>>(`/legal/${type}/versions${qs(params)}`),
    acceptances: () => get<{ items: LegalAcceptanceCount[] }>('/legal/acceptances'),
    createDraft: (type: string, input: { title?: string; content?: string }) => send<LegalDoc>('POST', `/legal/${type}`, input),
    update: (id: string, input: Partial<Pick<LegalDoc, 'title' | 'content' | 'consentRequired' | 'changeNote'>>) => send<LegalDoc>('PUT', `/legal/doc/${id}`, input),
    publish: (id: string, effectiveAt?: string) => send<LegalDoc>('POST', `/legal/doc/${id}/publish`, effectiveAt ? { effectiveAt } : {}),
    remove: (id: string) => send<{ id: string }>('DELETE', `/legal/doc/${id}`),
  },
  configHistory: {
    list: (page: number) => get<ConfigHistoryPage>(`/config-history?page=${page}`),
    get: (version: number) => get<ConfigVersionDetail>(`/config-history/${version}`),
    rollback: (version: number) => send<{ restoredFrom: number; version: number | null; fields: string[] }>('POST', `/config-history/${version}/rollback`, {}),
  },
  coupons: {
    list: (params: Record<string, string | number | undefined>) => get<Paged<CouponItem> & { currency: string }>(`/coupons${qs(params)}`),
    create: (input: CouponInput) => send<CouponItem>('POST', '/coupons', input),
    update: (id: string, input: Partial<CouponInput>) => send<CouponItem>('PUT', `/coupons/${id}`, input),
    uses: (id: string, params: Record<string, string | number | undefined>) => get<Paged<CouponUse> & { currency: string }>(`/coupons/${id}/redemptions${qs(params)}`),
  },
  incentives: {
    list: () => get<{ items: IncentiveItem[]; currency: string }>('/incentives'),
    create: (input: IncentiveInput) => send<IncentiveItem>('POST', '/incentives', input),
    update: (id: string, input: Partial<IncentiveInput>) => send<IncentiveItem>('PUT', `/incentives/${id}`, input),
  },
  adjustments: {
    list: (params: Record<string, string | number | undefined>) => get<{ items: AdjustmentItem[]; currency: string }>(`/adjustments${qs(params)}`),
    add: (input: { driverId: string; amount: number; reason: string }) => send<{ id: string }>('POST', '/adjustments', input),
  },
  report: (params: Record<string, string | number | undefined>) => get<ReportData>(`/reports/summary${qs(params)}`),
  stats: () => get<OpsStats>('/stats'),
  riders: {
    list: (params: Record<string, string | number | undefined>) => get<Paged<RiderItem>>(`/riders${qs(params)}`),
    get: (id: string) => get<RiderDetail>(`/riders/${id}`),
    setStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', reason: string) => send<{ id: string; accountStatus: string }>('POST', `/riders/${id}/status`, { status, reason }),
  },
  trips: {
    list: (params: Record<string, string | number | undefined>) => get<Paged<TripItem>>(`/trips${qs(params)}`),
    get: (id: string) => get<TripDetail>(`/trips/${id}`),
    cancel: (id: string, reason: string) => send<{ id: string; status: string }>('POST', `/trips/${id}/cancel`, { reason }),
    chat: (id: string) => get<{ messages: ChatMessageItem[]; total: number }>(`/trips/${id}/chat`),
    waiveDriverPenalty: (id: string, reason: string) => send<{ waived: boolean }>('POST', `/trips/${id}/waive-driver-penalty`, { reason }),
  },
}

export const fleet = {
  rideSettings: {
    get: () => get<RideSettings>('/ride-settings'),
    update: (input: Partial<RideSettings>) => send<RideSettings>('PUT', '/ride-settings', input),
  },
  availability: () => get<Availability>('/availability'),
  requirements: {
    get: () => get<{ driver: RequirementDef[]; vehicle: RequirementDef[] }>('/requirements'),
    update: (input: { driver?: Record<string, boolean>; vehicle?: Record<string, boolean> }) =>
      send<{ driver: RequirementDef[]; vehicle: RequirementDef[] }>('PUT', '/requirements', input),
  },
  drivers: {
    list: (params: Record<string, string | number | undefined>) => get<Paged<DriverListItem>>(`/drivers${qs(params)}`),
    get: (id: string) => get<DriverDetail>(`/drivers/${id}`),
    create: (input: DriverInput) => send<{ id: string }>('POST', '/drivers', input),
    update: (id: string, input: Partial<DriverInput>) => send<{ id: string }>('PATCH', `/drivers/${id}`, input),
    setStatus: (id: string, status: string, reason: string) => send<{ id: string }>('POST', `/drivers/${id}/status`, { status, reason }),
    history: (id: string) => get<HistoryEntry[]>(`/drivers/${id}/history`),
    documents: (id: string) => get<DocumentsPayload>(`/drivers/${id}/documents`),
    assignVehicle: (id: string, vehicleId: string, reassign: boolean) => send<{ assignmentId: string }>('POST', `/drivers/${id}/assign-vehicle`, { vehicleId, reassign }),
    unassignVehicle: (id: string, reason: string) => send<{ ok: boolean }>('POST', `/drivers/${id}/unassign-vehicle`, { reason }),
  },
  vehicles: {
    list: (params: Record<string, string | number | undefined>) => get<Paged<VehicleListItem>>(`/vehicles${qs(params)}`),
    get: (id: string) => get<VehicleDetail>(`/vehicles/${id}`),
    create: (input: VehicleInput) => send<{ id: string }>('POST', '/vehicles', input),
    update: (id: string, input: Partial<VehicleInput>) => send<{ id: string }>('PATCH', `/vehicles/${id}`, input),
    setStatus: (id: string, status: string, reason: string) => send<{ id: string }>('POST', `/vehicles/${id}/status`, { status, reason }),
    history: (id: string) => get<HistoryEntry[]>(`/vehicles/${id}/history`),
    documents: (id: string) => get<DocumentsPayload>(`/vehicles/${id}/documents`),
    assignDriver: (id: string, driverId: string, reassign: boolean) => send<{ assignmentId: string }>('POST', `/vehicles/${id}/assign-driver`, { driverId, reassign }),
    unassignDriver: (id: string, reason: string) => send<{ ok: boolean }>('POST', `/vehicles/${id}/unassign-driver`, { reason }),
  },
  documents: {
    link: (kind: DocumentKind, docId: string) =>
      get<{ url: string; expiresInSeconds: number; mime: string; fileName: string }>(`/${kind === 'drivers' ? 'driver' : 'vehicle'}-documents/${docId}/url`),
    review: (kind: DocumentKind, docId: string, decision: 'APPROVE' | 'REJECT', reason: string) =>
      send<{ documentStatus: string; verificationStatus: VerificationStatus }>('POST', `/${kind === 'drivers' ? 'driver' : 'vehicle'}-documents/${docId}/review`, { decision, reason }),
  },
}
