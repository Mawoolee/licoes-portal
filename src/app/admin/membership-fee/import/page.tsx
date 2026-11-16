'use client'

import { useState, useRef, useTransition } from 'react'
import Link from 'next/link'
import * as XLSX from 'xlsx'
import {
  ArrowLeft, FileSpreadsheet, Upload, CheckCircle2,
  AlertCircle, Loader2, X, Eye,
} from 'lucide-react'
import { importMembershipFeeAction } from '@/app/actions/import-actions'

type PreviewRow = Record<string, string>

type ImportResult = {
  success: boolean
  message?: string
  imported?: number
  skipped?: number
  failed?: number
  total?: number
  errors?: string[]
}

export default function ImportMembershipFeePage() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [preview, setPreview] = useState<PreviewRow[]>([])
  const [fileData, setFileData] = useState<FormData | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [isPending, startTransition] = useTransition()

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
      setPreview(rows.slice(0, 10).map((r) => Object.fromEntries(Object.entries(r).map(([k,v]) => [k, String(v)]))))
    }
    reader.readAsArrayBuffer(file)

    const fd = new FormData()
    fd.append('file', file)
    setFileData(fd)
    e.target.value = ''
  }

  function handleImport() {
    if (!fileData) return
    startTransition(async () => {
      const res = await importMembershipFeeAction(fileData)
      setResult(res as ImportResult)
    })
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
        <Link href="/admin/membership-fee" className="hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Membership Fee
        </Link>
        <span>/</span>
        <span className="font-semibold text-[var(--text-primary)]">Import from Spreadsheet</span>
      </div>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Import from Spreadsheet</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          Upload a Google Form response export or Excel file to bulk-import payment records.
        </p>
      </div>

      {/* Upload area */}
      <div className="bg-[var(--surface)] border border-[var(--brand-100)] rounded-xl p-6 space-y-4 shadow-sm">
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
              <p className="font-semibold text-[var(--text-primary)] text-sm">Click to choose file</p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">.xlsx, .xls, .csv — Google Form export or manual spreadsheet</p>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
        </div>

        {/* Expected columns hint */}
        <div className="rounded-lg bg-[var(--surface-alt)] border border-[var(--brand-100)] p-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Expected columns (flexible naming)</p>
          <div className="flex flex-wrap gap-1.5">
            {['Email Address','Student Number','Name','Program','Year Level','Shirt Size','Mode','Reference Number','Date of Payment','Proof of Payment','Payment Status'].map((c) => (
              <span key={c} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--brand-50)] text-[var(--brand-600)] border border-[var(--brand-100)]">{c}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Preview table */}
      {preview.length > 0 && (
        <div className="bg-[var(--surface)] border border-[var(--brand-100)] rounded-xl overflow-hidden shadow-sm">
          <div className="px-5 py-3 border-b border-[var(--brand-100)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[var(--text-muted)]" />
              <span className="font-semibold text-sm text-[var(--text-primary)]">Preview</span>
              <span className="text-xs text-[var(--text-muted)]">(first 10 rows)</span>
            </div>
            <span className="text-xs text-[var(--text-muted)]">{headers.length} columns detected</span>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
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
                      <td key={h} className="px-3 py-2 text-[var(--text-primary)] max-w-[160px] truncate" title={row[h]}>{row[h]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Import button */}
          {!result && (
            <div className="px-5 py-4 border-t border-[var(--brand-100)] flex justify-end">
              <button
                onClick={handleImport}
                disabled={isPending}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-[var(--brand-500)] hover:bg-[var(--brand-600)] text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {isPending
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Importing...</>
                  : <><Upload className="w-4 h-4" /> Import Records</>}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className={`rounded-xl border p-5 space-y-3 ${result.success ? 'bg-green-50 border-green-200' : 'bg-[var(--brand-50)] border-[var(--brand-100)]'}`}>
          <div className="flex items-center gap-2">
            {result.success
              ? <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
              : <AlertCircle className="w-5 h-5 text-[var(--brand-500)] shrink-0" />}
            <p className="font-bold text-sm text-[var(--text-primary)]">
              {result.success ? 'Import complete' : (result.message ?? 'Import failed')}
            </p>
          </div>
          {result.success && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-green-100 border border-green-200 p-3 text-center">
                <p className="text-2xl font-extrabold text-green-700">{result.imported}</p>
                <p className="text-xs text-green-600 font-medium mt-0.5">Imported</p>
              </div>
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-center">
                <p className="text-2xl font-extrabold text-amber-600">{result.skipped}</p>
                <p className="text-xs text-amber-500 font-medium mt-0.5">Skipped (duplicates)</p>
              </div>
              <div className="rounded-lg bg-[var(--brand-50)] border border-[var(--brand-100)] p-3 text-center">
                <p className="text-2xl font-extrabold text-[var(--brand-600)]">{result.failed}</p>
                <p className="text-xs text-[var(--brand-500)] font-medium mt-0.5">Failed</p>
              </div>
            </div>
          )}
          {(result.errors?.length ?? 0) > 0 && (
            <details className="text-xs text-[var(--text-muted)]">
              <summary className="cursor-pointer font-medium">Show errors ({result.errors!.length})</summary>
              <ul className="mt-2 space-y-1 list-disc list-inside">
                {result.errors!.slice(0, 10).map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </details>
          )}
          <button
            onClick={() => { setResult(null); setPreview([]); setFileName(''); setFileData(null) }}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <X className="w-3.5 h-3.5" /> Import another file
          </button>
        </div>
      )}
    </div>
  )
}
