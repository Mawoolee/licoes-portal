'use client'

import { useState, useRef, useTransition, useEffect } from 'react'
import Link from 'next/link'
import * as XLSX from 'xlsx'
import {
  ArrowLeft, FileSpreadsheet, Upload, CheckCircle2,
  AlertCircle, Loader2, X, Eye, Plus, Calendar,
} from 'lucide-react'
import {
  importAttendanceAction,
  getAllEventsForImportAction,
  type ImportAttendanceInput,
} from '@/app/actions/import-attendance-actions'

type PreviewRow = Record<string, string>
type ExistingEvent = { id: string; name: string; createdAt: Date; isClosed: boolean }

type ImportResult = {
  success: boolean
  message?: string
  eventId?: string
  imported?: number
  skipped?: number
  unmatched?: number
  unmatchedNames?: string[]
  total?: number
}

export default function ImportAttendancePage() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [preview, setPreview] = useState<PreviewRow[]>([])
  const [fileData, setFileData] = useState<FormData | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [isPending, startTransition] = useTransition()

  // Event mode
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [existingEvents, setExistingEvents] = useState<ExistingEvent[]>([])
  const [selectedEventId, setSelectedEventId] = useState('')

  // New event fields
  const [eventName, setEventName] = useState('')
  const [location, setLocation] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [timeInStart, setTimeInStart] = useState('07:00')
  const [timeInEnd, setTimeInEnd] = useState('09:00')
  const [timeOutStart, setTimeOutStart] = useState('17:00')
  const [timeOutEnd, setTimeOutEnd] = useState('18:00')

  useEffect(() => {
    getAllEventsForImportAction().then((events) =>
      setExistingEvents(events.map((e) => ({ ...e, createdAt: new Date(e.createdAt) })))
    )
  }, [])

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setResult(null)
    const reader = new FileReader()
    reader.onload = (ev) => {
      const data = new Uint8Array(ev.target!.result as ArrayBuffer)
      const wb = XLSX.read(data, { type: 'array', cellDates: true })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
      if (rows.length === 0) { setHeaders([]); setPreview([]); return }
      setHeaders(Object.keys(rows[0]))
      setPreview(rows.slice(0, 10).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)]))
      ))
    }
    reader.readAsArrayBuffer(file)
    const fd = new FormData()
    fd.append('file', file)
    setFileData(fd)
    e.target.value = ''
  }

  function canImport() {
    if (!fileData) return false
    if (mode === 'existing') return !!selectedEventId
    return !!(eventName && location && eventDate)
  }

  function handleImport() {
    if (!fileData || !canImport()) return
    const input: ImportAttendanceInput = mode === 'existing'
      ? { eventName: '', location: '', eventDate: '', timeInStart: '', timeInEnd: '', timeOutStart: '', timeOutEnd: '', existingEventId: selectedEventId }
      : { eventName, location, eventDate, timeInStart, timeInEnd, timeOutStart, timeOutEnd }

    startTransition(async () => {
      const res = await importAttendanceAction(fileData, input)
      setResult(res as ImportResult)
    })
  }

  function reset() {
    setResult(null); setPreview([]); setFileName(''); setFileData(null)
    setEventName(''); setLocation(''); setEventDate('')
    setSelectedEventId('')
  }

  const inputCls = "w-full px-3 py-2 text-sm border border-[var(--brand-100)] rounded-lg bg-[var(--surface)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-300)]"

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
        <Link href="/admin/attendance" className="hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Attendance
        </Link>
        <span>/</span>
        <span className="font-semibold text-[var(--text-primary)]">Import Manual Attendance</span>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Import Manual Attendance</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          Upload an Excel or CSV file of students who attended an event that was recorded on paper.
        </p>
      </div>

      {/* Step 1 — Event */}
      <div className="bg-[var(--surface)] border border-[var(--brand-100)] rounded-xl p-6 space-y-4 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Step 1 — Event Details</p>

        {/* Mode toggle */}
        <div className="flex gap-2">
          <button
            onClick={() => setMode('new')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${mode === 'new' ? 'bg-[var(--brand-500)] text-white border-[var(--brand-500)]' : 'border-[var(--brand-100)] text-[var(--text-muted)] hover:bg-[var(--brand-50)]'}`}
          >
            <Plus className="w-3.5 h-3.5" /> Create New Event
          </button>
          <button
            onClick={() => setMode('existing')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${mode === 'existing' ? 'bg-[var(--brand-500)] text-white border-[var(--brand-500)]' : 'border-[var(--brand-100)] text-[var(--text-muted)] hover:bg-[var(--brand-50)]'}`}
          >
            <Calendar className="w-3.5 h-3.5" /> Add to Existing Event
          </button>
        </div>

        {mode === 'existing' ? (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-muted)]">Select Event *</label>
            <select value={selectedEventId} onChange={(e) => setSelectedEventId(e.target.value)} className={inputCls}>
              <option value="">— Select an event —</option>
              {existingEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.createdAt.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">Event Name *</label>
                <input value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="e.g. LICOES General Assembly" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">Location *</label>
                <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. DWCL Gymnasium" className={inputCls} />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-muted)]">Event Date *</label>
              <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)}
                max={new Date().toISOString().split('T')[0]} className={`${inputCls} w-48`} />
            </div>

            {/* Time windows */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-green-200 bg-green-50 p-4 space-y-3">
                <p className="text-xs font-bold text-green-700 uppercase tracking-wider">Time-In Window</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-green-700">Start</label>
                    <input type="time" value={timeInStart} onChange={(e) => setTimeInStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-green-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-green-400" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-green-700">Cut-off</label>
                    <input type="time" value={timeInEnd} onChange={(e) => setTimeInEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-green-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-green-400" />
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-[var(--brand-100)] bg-[var(--brand-50)] p-4 space-y-3">
                <p className="text-xs font-bold text-[var(--brand-600)] uppercase tracking-wider">Time-Out Window</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[var(--brand-600)]">Start</label>
                    <input type="time" value={timeOutStart} onChange={(e) => setTimeOutStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[var(--brand-100)] rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-300)]" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[var(--brand-600)]">Cut-off</label>
                    <input type="time" value={timeOutEnd} onChange={(e) => setTimeOutEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[var(--brand-100)] rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-300)]" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Step 2 — File */}
      <div className="bg-[var(--surface)] border border-[var(--brand-100)] rounded-xl p-6 space-y-4 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Step 2 — Attendance File</p>

        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-[var(--brand-200)] hover:border-[var(--brand-400)] bg-[var(--surface-alt)] hover:bg-[var(--brand-50)] rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer transition-all"
        >
          <FileSpreadsheet className="w-10 h-10 text-[var(--brand-400)]" />
          {fileName ? (
            <div className="text-center">
              <p className="font-semibold text-[var(--text-primary)] text-sm">{fileName}</p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Click to change file</p>
            </div>
          ) : (
            <div className="text-center">
              <p className="font-semibold text-[var(--text-primary)] text-sm">Click to upload Excel or CSV</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">Must have a column with <strong>Student ID</strong> or <strong>Name</strong> (or both)</p>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
        </div>

        {/* Column hint */}
        <div className="rounded-lg bg-[var(--surface-alt)] border border-[var(--brand-100)] p-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Recognized column names</p>
          <div className="flex flex-wrap gap-1.5">
            {['Student ID','Student Number','No.','ID','Full Name','Name','Student Name','Pangalan'].map((c) => (
              <span key={c} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--brand-50)] text-[var(--brand-600)] border border-[var(--brand-100)]">{c}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Preview */}
      {preview.length > 0 && (
        <div className="bg-[var(--surface)] border border-[var(--brand-100)] rounded-xl overflow-hidden shadow-sm">
          <div className="px-5 py-3 border-b border-[var(--brand-100)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[var(--text-muted)]" />
              <span className="font-semibold text-sm text-[var(--text-primary)]">Preview</span>
              <span className="text-xs text-[var(--text-muted)]">(first 10 rows, {headers.length} columns)</span>
            </div>
          </div>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-alt)] border-b border-[var(--brand-100)] sticky top-0">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--brand-50)]">
                {preview.map((row, i) => (
                  <tr key={i} className="hover:bg-[var(--brand-50)] transition-colors">
                    {headers.map((h) => (
                      <td key={h} className="px-3 py-2 max-w-[180px] truncate" title={row[h]}>{row[h]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!result && (
            <div className="px-5 py-4 border-t border-[var(--brand-100)] flex justify-end">
              <button
                onClick={handleImport}
                disabled={isPending || !canImport()}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-[var(--brand-500)] hover:bg-[var(--brand-600)] text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {isPending
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Importing...</>
                  : <><Upload className="w-4 h-4" /> Import Attendance</>}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className={`rounded-xl border p-5 space-y-4 ${result.success ? 'bg-green-50 border-green-200' : 'bg-[var(--brand-50)] border-[var(--brand-100)]'}`}>
          <div className="flex items-center gap-2">
            {result.success
              ? <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
              : <AlertCircle className="w-5 h-5 text-[var(--brand-500)] shrink-0" />}
            <p className="font-bold text-sm text-[var(--text-primary)]">
              {result.success ? 'Attendance imported successfully' : (result.message ?? 'Import failed')}
            </p>
          </div>
          {result.success && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg bg-green-100 border border-green-200 p-3 text-center">
                  <p className="text-2xl font-extrabold text-green-700">{result.imported}</p>
                  <p className="text-xs text-green-600 font-medium mt-0.5">Marked Present</p>
                </div>
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-center">
                  <p className="text-2xl font-extrabold text-amber-600">{result.unmatched}</p>
                  <p className="text-xs text-amber-500 font-medium mt-0.5">Unmatched</p>
                </div>
                <div className="rounded-lg bg-[var(--brand-50)] border border-[var(--brand-100)] p-3 text-center">
                  <p className="text-2xl font-extrabold text-[var(--brand-600)]">{result.skipped}</p>
                  <p className="text-xs text-[var(--brand-500)] font-medium mt-0.5">Already recorded</p>
                </div>
              </div>
              {(result.unmatchedNames?.length ?? 0) > 0 && (
                <details className="text-xs text-[var(--text-muted)]">
                  <summary className="cursor-pointer font-semibold text-amber-600">
                    {result.unmatched} student{result.unmatched !== 1 ? 's' : ''} not found in roster
                  </summary>
                  <ul className="mt-2 space-y-0.5 list-disc list-inside">
                    {result.unmatchedNames!.map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                  <p className="mt-1 text-[10px]">These rows were skipped. Make sure their Student ID or Full Name matches the roster.</p>
                </details>
              )}
              <Link
                href={`/admin/attendance/${result.eventId}`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-500)] hover:underline"
              >
                View event attendance →
              </Link>
            </>
          )}
          <button onClick={reset} className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors">
            <X className="w-3.5 h-3.5" /> Import another file
          </button>
        </div>
      )}
    </div>
  )
}
