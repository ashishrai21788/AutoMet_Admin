import { useState, type FormEvent } from 'react'
import { usePage } from '@/lib/usePage'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLink, MessageSquare, PackageSearch, Phone, Send, ShieldAlert } from 'lucide-react'
import { ApiError, ops } from '@/api'
import { useIssue, useIssues, useLostItems } from '@/api/hooks'
import { fmtDateTime, timeAgo, useDebounced } from '@/lib/labels'
import type { IssueItem, IssueStatus, LostItemCategory, LostItemMessage, LostItemReport, LostItemStatus } from '@/lib/types'
import { useToast } from '@/components/feedback'
import { SearchInput } from '@/components/DataTable'
import { Badge, Button, Card, EmptyState, ErrorState, Field, PageHeader, SelectField, Spinner, Textarea } from '@/components/ui'

const TABS = [['', 'All'], ['issue submitted', 'New'], ['under process', 'In progress'], ['complete', 'Resolved']] as const
const LABEL: Record<IssueStatus, string> = { 'issue submitted': 'New', 'under process': 'In progress', complete: 'Resolved' }
const PAGE_SIZE = 12

export const IssueBadge = ({ status }: { status: IssueStatus }) => <Badge kind={status === 'complete' ? 'ok' : status === 'under process' ? 'warn' : 'bad'}>{LABEL[status]}</Badge>

const LOST_TABS = [['', 'All'], ['OPEN', 'Open'], ['FOUND', 'Found'], ['RETURNED', 'Returned'], ['CLOSED', 'Closed']] as const
const LOST_LABEL: Record<LostItemStatus, string> = { OPEN: 'Open', FOUND: 'Found', RETURNED: 'Returned', CLOSED: 'Closed' }

export const LostItemBadge = ({ status }: { status: LostItemStatus }) => {
  const kind = status === 'RETURNED' ? 'ok' : status === 'OPEN' ? 'warn' : status === 'FOUND' ? 'warn' : 'neutral'
  return <Badge kind={kind}>{LOST_LABEL[status] || status}</Badge>
}

const CATEGORY_LABEL: Record<LostItemCategory, string> = {
  PHONE: 'Phone',
  WALLET: 'Wallet',
  BAG: 'Bag / Purse',
  KEYS: 'Keys',
  CLOTHING: 'Clothing / Apparel',
  ELECTRONICS: 'Electronics',
  DOCUMENTS: 'Documents / ID',
  OTHER: 'Other Item',
  electronics: 'Electronics / Phone',
  clothing: 'Clothing / Apparel',
  wallet_bag: 'Wallet / Purse / Bag',
  keys: 'Keys',
  documents: 'Documents / ID',
  other: 'Other Item',
}

function IssuePanel({ id }: { id: string }) {
  const toast = useToast()
  const qc = useQueryClient()
  const issue = useIssue(id)
  const [status, setStatus] = useState<IssueStatus | ''>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (issue.isLoading) return <Spinner />
  if (issue.isError) return <ErrorState error={issue.error} onRetry={() => issue.refetch()} />
  const d = issue.data!
  const changed = (status !== '' && status !== d.status) || note.trim() !== ''

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !changed) return
    setBusy(true); setErrors({})
    try {
      await ops.support.update(id, { ...(status !== '' && status !== d.status ? { status } : {}), ...(note.trim() ? { note: note.trim() } : {}) })
      await qc.invalidateQueries({ queryKey: ['biz'] })
      setStatus(''); setNote('')
      toast.success('Saved')
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length) setErrors(err.fieldErrors)
      else toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><div className="flex items-center gap-2 font-semibold">{d.driverName}<Badge>{d.reporterType === 'rider' ? 'Rider' : 'Driver'}</Badge></div><div className="text-xs text-muted">{d.driverPhone ?? d.reporterId} · reported {fmtDateTime(d.createdAt)}</div></div>
          <IssueBadge status={d.status} />
        </div>
        <p className="mt-4 whitespace-pre-wrap break-words text-sm">{d.text}</p>
        {d.imageUrls.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Attached images">
            {d.imageUrls.map((u, i) => <li key={u}><a href={u} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs underline">Image {i + 1} <ExternalLink size={11} aria-hidden /></a></li>)}
          </ul>
        )}
        {d.imageCount > d.imageUrls.length && <p className="mt-2 text-xs text-muted">{d.imageCount - d.imageUrls.length} attachment(s) are not shown because they are not secure links.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={d.reporterType === 'rider' ? `/riders/${d.reporterId}` : `/drivers/${d.reporterId}`}><Button variant="ghost">{d.reporterType === 'rider' ? 'Open rider' : 'Open driver'}</Button></Link>
          {d.tripId && <Link to={`/trips/${d.tripId}`}><Button variant="ghost">Open trip {d.tripId}</Button></Link>}
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-semibold">Update</h3>
        <form onSubmit={save} noValidate className="space-y-3">
          <SelectField label="Status" value={status || d.status} onChange={(e) => { setStatus(e.target.value as IssueStatus); setErrors({}) }} error={errors.status}>
            {(Object.keys(LABEL) as IssueStatus[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
          </SelectField>
          <Field label="Internal note (the driver app shows the latest note)" error={errors.note}>
            {(p) => <Textarea {...p} rows={3} maxLength={1000} value={note} onChange={(e) => { setNote(e.target.value); setErrors({}) }} />}
          </Field>
          <Button type="submit" loading={busy} disabled={!changed}>Save</Button>
        </form>
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-semibold">History</h3>
        {d.notes.length === 0 ? <p className="text-sm text-muted">Nobody has worked on this yet.</p> : (
          <ol className="space-y-3 border-l border-line pl-4">
            {[...d.notes].reverse().map((n, i) => (
              <li key={`${n.at}-${i}`} className="relative text-sm"><span aria-hidden className="absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full bg-brand" />
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{n.by}</span>{n.status && <IssueBadge status={n.status} />}<span className="text-xs text-muted">{fmtDateTime(n.at)}</span></div>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{n.text}</p>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  )
}

function LostItemPanel({ item, onRefresh }: { item: LostItemReport; onRefresh: () => void }) {
  const toast = useToast()
  const [status, setStatus] = useState<LostItemStatus | ''>('')
  const [adminNotes, setAdminNotes] = useState(item.adminNotes ?? '')
  const [replyText, setReplyText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendingMsg, setSendingMsg] = useState(false)

  const changed = (status !== '' && status !== item.status) || adminNotes.trim() !== (item.adminNotes ?? '').trim()

  async function saveStatus(e: FormEvent) {
    e.preventDefault()
    if (busy || !changed) return
    setBusy(true)
    try {
      await ops.lostItems.update(item.reportId, {
        ...(status !== '' && status !== item.status ? { status } : {}),
        adminNotes: adminNotes.trim(),
      })
      toast.success('Report updated')
      setStatus('')
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update report')
    } finally {
      setBusy(false)
    }
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault()
    if (sendingMsg || !replyText.trim()) return
    setSendingMsg(true)
    try {
      await ops.lostItems.addMessage(item.reportId, replyText.trim())
      toast.success('Message sent to rider and driver')
      setReplyText('')
      onRefresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send message')
    } finally {
      setSendingMsg(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-semibold">
              <PackageSearch size={18} className="text-brand" />
              <span>{CATEGORY_LABEL[item.category] || item.category}</span>
              <Badge>{String(item.reportedBy || '').toLowerCase() === 'rider' ? 'Reported by Rider' : 'Reported by Driver'}</Badge>
            </div>
            <div className="mt-1 text-xs text-muted">
              Report ID: <span className="font-mono">{item.reportId}</span> · {fmtDateTime(item.createdAt)}
            </div>
          </div>
          <LostItemBadge status={item.status} />
        </div>

        <div className="mt-4 rounded-lg bg-black/[.02] p-3 text-sm dark:bg-white/[.03]">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted">Item Description</div>
          <p className="mt-1 whitespace-pre-wrap break-words">{item.itemDescription}</p>
        </div>

        <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
          {item.contactPhone && (
            <div className="flex items-center gap-1">
              <Phone size={13} />
              <span>Contact: {item.contactPhone}</span>
            </div>
          )}
          {item.tripId && (
            <div>
              Trip: <Link to={`/trips/${item.tripId}`} className="font-mono text-brand hover:underline">{item.tripId}</Link>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-semibold">Triage & Status</h3>
        <form onSubmit={saveStatus} noValidate className="space-y-3">
          <SelectField label="Status" value={status || item.status} onChange={(e) => setStatus(e.target.value as LostItemStatus)}>
            {(Object.keys(LOST_LABEL) as LostItemStatus[]).map((s) => (
              <option key={s} value={s}>{LOST_LABEL[s]}</option>
            ))}
          </SelectField>
          <Field label="Admin internal notes">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={1000}
                placeholder="Log actions taken, safe storage location, or driver/rider follow-up notes..."
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={busy} disabled={!changed}>Save Status & Notes</Button>
        </form>
      </Card>

      <Card className="p-5">
        <div className="flex items-center gap-2 mb-3">
          <MessageSquare size={16} className="text-brand" />
          <h3 className="font-semibold">Support Thread (Rider & Driver)</h3>
        </div>

        <div className="space-y-3 mb-4 max-h-80 overflow-y-auto rounded-lg border border-line p-3">
          {(!item.messages || item.messages.length === 0) ? (
            <p className="text-sm text-muted">No messages in this thread yet. Send a note below to update both rider and driver.</p>
          ) : (
            item.messages.map((m: LostItemMessage, idx: number) => {
              const isSupport = m.sender === 'SUPPORT'
              const isRider = m.sender === 'RIDER'
              return (
                <div key={idx} className={`rounded-lg p-3 text-sm ${isSupport ? 'bg-brand/10 border border-brand/20 ml-4' : isRider ? 'bg-black/[.03] dark:bg-white/5 mr-4' : 'bg-black/[.03] dark:bg-white/5 mr-4'}`}>
                  <div className="flex items-center justify-between text-xs text-muted mb-1">
                    <span className="font-semibold text-ink">
                      {m.senderName || m.sender} {isSupport ? '(Support Team)' : isRider ? '(Rider)' : '(Driver)'}
                    </span>
                    <span>{timeAgo(m.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words">{m.text}</p>
                </div>
              )
            })
          )}
        </div>

        <form onSubmit={sendMessage} noValidate className="space-y-2">
          <Field label="Reply to Rider & Driver">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                placeholder="Write a message visible to both the rider and driver..."
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={sendingMsg} disabled={!replyText.trim()}>
            <Send size={14} className="mr-1.5" /> Send to Thread
          </Button>
        </form>
      </Card>
    </div>
  )
}

export default function Support() {
  const [params, setParams] = useSearchParams()
  const [mainTab, setMainTab] = useState<'issues' | 'lost-items'>((params.get('tab') as 'lost-items') || 'issues')
  const qc = useQueryClient()

  // Issues tab state
  const [issueStatus, setIssueStatus] = useState<string>('')
  const [issueSearch, setIssueSearch] = useState('')
  const issueQ = useDebounced(issueSearch.trim())
  const [issuePage, setIssuePage] = usePage(JSON.stringify(['issues', issueStatus, issueQ]))
  const issueList = useIssues({ status: issueStatus, q: issueQ, page: issuePage, pageSize: PAGE_SIZE })

  // Lost items tab state
  const [lostStatus, setLostStatus] = useState<string>('')
  const [lostSearch, setLostSearch] = useState('')
  const lostQ = useDebounced(lostSearch.trim())
  const [lostPage, setLostPage] = usePage(JSON.stringify(['lost-items', lostStatus, lostQ]))
  const lostList = useLostItems({ status: lostStatus, q: lostQ, page: lostPage, pageSize: PAGE_SIZE })

  const selectedIssue = params.get('i') ?? ''
  const selectedLost = params.get('l') ?? ''

  const selectIssue = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('i', id)
    p.delete('l')
    p.set('tab', 'issues')
    setParams(p, { replace: true })
  }

  const selectLost = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('l', id)
    p.delete('i')
    p.set('tab', 'lost-items')
    setParams(p, { replace: true })
  }

  const switchTab = (tab: 'issues' | 'lost-items') => {
    setMainTab(tab)
    const p = new URLSearchParams(params)
    p.set('tab', tab)
    setParams(p, { replace: true })
  }

  const issuePages = issueList.data ? Math.max(1, Math.ceil(issueList.data.total / PAGE_SIZE)) : 1
  const lostPages = lostList.data ? Math.max(1, Math.ceil(lostList.data.total / PAGE_SIZE)) : 1

  const activeLostItem = lostList.data?.items.find((x: LostItemReport) => x.reportId === selectedLost || x.id === selectedLost)

  return (
    <>
      <PageHeader
        title="Support"
        subtitle="Manage customer support inquiries, driver app issues, and lost & found reports."
        action={
          <div className="flex gap-2">
            {issueList.data && issueList.data.open > 0 && <Badge kind="warn">{issueList.data.open} open issues</Badge>}
            {lostList.data && (lostList.data.open || 0) > 0 && <Badge kind="warn">{lostList.data.open} open lost items</Badge>}
          </div>
        }
      />

      {/* Main Tabs */}
      <div className="mb-5 flex border-b border-line gap-2">
        <button
          type="button"
          onClick={() => switchTab('issues')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${mainTab === 'issues' ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`}
        >
          <ShieldAlert size={16} />
          <span>General Issues</span>
          {issueList.data && issueList.data.open > 0 && (
            <span className="rounded-full bg-brand/20 px-2 py-0.5 text-xs text-brand">{issueList.data.open}</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => switchTab('lost-items')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${mainTab === 'lost-items' ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`}
        >
          <PackageSearch size={16} />
          <span>Lost & Found Property</span>
          {lostList.data && (lostList.data.open || 0) > 0 && (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400">
              {lostList.data.open}
            </span>
          )}
        </button>
      </div>

      {mainTab === 'issues' ? (
        <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <div className="space-y-3 border-b border-line p-4">
              <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1">
                {TABS.map(([k, label]) => (
                  <button
                    key={k || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={issueStatus === k}
                    onClick={() => setIssueStatus(k)}
                    className={`rounded-full border px-3 py-1 text-sm ${issueStatus === k ? 'border-brand bg-brand/15 font-medium' : 'border-line text-muted hover:text-ink'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <SearchInput value={issueSearch} onChange={setIssueSearch} placeholder="Search text or reporter" />
            </div>
            {issueList.isLoading ? (
              <Spinner />
            ) : issueList.isError ? (
              <ErrorState error={issueList.error} onRetry={() => issueList.refetch()} />
            ) : issueList.data!.items.length === 0 ? (
              <EmptyState
                title={issueStatus || issueQ ? 'No reports match' : 'No reports yet'}
                text={issueStatus || issueQ ? 'Try another status or search.' : 'Reports appear here when a driver or rider reports a problem from their app.'}
              />
            ) : (
              <>
                <ul className="divide-y divide-line" aria-label="Reports">
                  {issueList.data!.items.map((i: IssueItem) => (
                    <li key={i.id}>
                      <button
                        type="button"
                        onClick={() => selectIssue(i.id)}
                        aria-current={i.id === selectedIssue}
                        className={`block w-full px-4 py-3 text-left hover:bg-black/[.03] dark:hover:bg-white/5 ${i.id === selectedIssue ? 'bg-brand/10' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-sm font-medium">{i.driverName}</span>
                            <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted">{i.reporterType}</span>
                          </span>
                          <IssueBadge status={i.status} />
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">{i.text}</p>
                        <div className="mt-1 text-[11px] text-muted">
                          {timeAgo(i.createdAt)}
                          {i.noteCount ? ` · ${i.noteCount} note${i.noteCount === 1 ? '' : 's'}` : ''}
                          {i.imageCount ? ` · ${i.imageCount} image${i.imageCount === 1 ? '' : 's'}` : ''}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
                {issuePages > 1 && (
                  <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
                    <span className="text-muted">Page {issuePage} of {issuePages}</span>
                    <div className="flex gap-2">
                      <Button variant="ghost" disabled={issuePage <= 1} onClick={() => setIssuePage(issuePage - 1)}>Previous</Button>
                      <Button variant="ghost" disabled={issuePage >= issuePages} onClick={() => setIssuePage(issuePage + 1)}>Next</Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
          <div className="min-w-0">
            {selectedIssue ? (
              <IssuePanel key={selectedIssue} id={selectedIssue} />
            ) : (
              <Card><EmptyState title="Choose a report" text="Select a report on the left to read it, change its status and add notes." /></Card>
            )}
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Card>
            <div className="space-y-3 border-b border-line p-4">
              <div role="tablist" aria-label="Lost Item Status" className="flex flex-wrap gap-1">
                {LOST_TABS.map(([k, label]) => (
                  <button
                    key={k || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={lostStatus === k}
                    onClick={() => setLostStatus(k)}
                    className={`rounded-full border px-3 py-1 text-sm ${lostStatus === k ? 'border-brand bg-brand/15 font-medium' : 'border-line text-muted hover:text-ink'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <SearchInput value={lostSearch} onChange={setLostSearch} placeholder="Search item, trip, or ID" />
            </div>
            {lostList.isLoading ? (
              <Spinner />
            ) : lostList.isError ? (
              <ErrorState error={lostList.error} onRetry={() => lostList.refetch()} />
            ) : lostList.data!.items.length === 0 ? (
              <EmptyState
                title={lostStatus || lostQ ? 'No lost items match' : 'No lost item reports'}
                text={lostStatus || lostQ ? 'Try another status filter or search query.' : 'Reports appear here when a rider or driver reports lost property.'}
              />
            ) : (
              <>
                <ul className="divide-y divide-line" aria-label="Lost property reports">
                  {lostList.data!.items.map((i: LostItemReport) => {
                    const isSelected = i.reportId === selectedLost || i.id === selectedLost
                    return (
                      <li key={i.reportId || i.id}>
                        <button
                          type="button"
                          onClick={() => selectLost(i.reportId || i.id)}
                          aria-current={isSelected}
                          className={`block w-full px-4 py-3 text-left hover:bg-black/[.03] dark:hover:bg-white/5 ${isSelected ? 'bg-brand/10' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-sm font-medium">{CATEGORY_LABEL[i.category] || i.category}</span>
                              <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted">{i.reportedBy}</span>
                            </span>
                            <LostItemBadge status={i.status} />
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted">{i.itemDescription}</p>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-muted">
                            <span>{timeAgo(i.createdAt)}</span>
                            {i.messages && i.messages.length > 0 && (
                              <span className="flex items-center gap-1">
                                <MessageSquare size={11} /> {i.messages.length}
                              </span>
                            )}
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {lostPages > 1 && (
                  <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
                    <span className="text-muted">Page {lostPage} of {lostPages}</span>
                    <div className="flex gap-2">
                      <Button variant="ghost" disabled={lostPage <= 1} onClick={() => setLostPage(lostPage - 1)}>Previous</Button>
                      <Button variant="ghost" disabled={lostPage >= lostPages} onClick={() => setLostPage(lostPage + 1)}>Next</Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
          <div className="min-w-0">
            {activeLostItem ? (
              <LostItemPanel
                key={activeLostItem.reportId}
                item={activeLostItem}
                onRefresh={() => {
                  qc.invalidateQueries({ queryKey: ['biz'] })
                  lostList.refetch()
                }}
              />
            ) : (
              <Card>
                <EmptyState
                  title="Choose a lost item report"
                  text="Select a report on the left to see item details, contact info, update status, and message both rider and driver."
                />
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  )
}
