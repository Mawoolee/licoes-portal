'use client'

import { useState, useEffect, useTransition, useRef } from 'react'
import Link from 'next/link'
import { ArrowLeft, CalendarDays, MapPin, Clock, Trash2, Download, Loader2, ChevronDown } from 'lucide-react'
import { getAllEventsAction, deleteEventAction } from '@/app/actions/attendance-actions'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType, AlignmentType, HeadingLevel, BorderStyle } from 'docx'

type EventItem = {
  id: string
  name: string
  location: string
  timeInStart: Date | null
  timeOutEnd: Date | null
  isClosed: boolean
  createdAt: Date
  _count: { attendanceRecords: number }
}

type EventStatus = 'live' | 'upcoming' | 'ended' | 'closed'

const STATUS_STYLES: Record<EventStatus, string> = {
  live:     'bg-green-50 text-green-600 border-green-200',
  upcoming: 'bg-blue-50 text-blue-600 border-blue-200',
  ended:    'bg-[var(--brand-50)] text-[var(--brand-600)] border-[var(--brand-100)]',
  closed:   'bg-slate-50 text-slate-500 border-slate-200',
}

const STATUS_LABELS: Record<EventStatus, string> = {
  live:     '\u25cf Live',
  upcoming: 'Upcoming',
  ended:    'Ended',
  closed:   'Closed',
}

function getEventStatus(event: EventItem): EventStatus {
  const now = new Date()
  if (event.isClosed) return 'closed'
  if (event.timeOutEnd && new Date(event.timeOutEnd) < now) return 'ended'
  if (event.timeInStart && new Date(event.timeInStart) <= now) return 'live'
  return 'upcoming'
}

function autoFitCols(ws: XLSX.WorkSheet, rows: Record<string, unknown>[]) {
  if (!rows.length) return
  ws['!cols'] = Object.keys(rows[0]).map((k) => ({
    wch: Math.max(k.length, ...rows.map((r) => String(r[k] ?? '').length)) + 2,
  }))
}

function ExportDropdown({ eventId, eventName }: { eventId: string; eventName: string }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function close(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const formats = [
    { label: 'Microsoft Excel (.xlsx)', ext: 'xlsx', bookType: 'xlsx' as XLSX.BookType },
    { label: 'Word Document (.docx)',   ext: 'docx', bookType: null },
    { label: 'PDF (.pdf)',              ext: 'pdf',  bookType: null },
  ]

  async function handleExport(e: React.MouseEvent, bookType: XLSX.BookType | null, ext: string) {
    e.stopPropagation()
    setOpen(false)
    setLoading(ext)
    try {
      const res = await fetch(`/api/admin/attendance/${eventId}`)
      const data = await res.json() as { event: { name: string; location: string }; rows: Record<string, unknown>[] }
      if (!data.rows?.length) { alert('No attendance records to export.'); return }

      // Word document export
      if (ext === 'docx') {
        const headers = Object.keys(data.rows[0])
        const headerRow = new TableRow({
          children: headers.map((h) => new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })], alignment: AlignmentType.CENTER })],
            shading: { fill: 'CB181D' },
            width: { size: Math.round(100 / headers.length), type: WidthType.PERCENTAGE },
          })),
        })
        const dataRows = data.rows.map((r, i) => new TableRow({
          children: headers.map((h) => new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: String(r[h] ?? ''), size: 18 })] })],
            shading: { fill: i % 2 === 0 ? 'FFFFFF' : 'FFF7F3' },
            width: { size: Math.round(100 / headers.length), type: WidthType.PERCENTAGE },
          })),
        }))
        const doc = new Document({
          sections: [{
            children: [
              new Paragraph({ text: eventName, heading: HeadingLevel.HEADING_1 }),
              new Paragraph({ text: data.event.location, children: [new TextRun({ text: data.event.location, size: 20, color: '6B4A44' })] }),
              new Paragraph({ text: '' }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [headerRow, ...dataRows],
              }),
            ],
          }],
        })
        const blob = new Blob([new Uint8Array(await Packer.toBuffer(doc))], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${eventName.replace(/[^a-zA-Z0-9 ]/g, '').trim()} - Attendance.docx`
        a.click()
        URL.revokeObjectURL(url)
        return
      }

      // PDF export
      if (ext === 'pdf') {
        const doc = new jsPDF({ orientation: 'landscape' })
        doc.setFontSize(13)
        doc.text(eventName, 14, 14)
        doc.setFontSize(9)
        doc.text(data.event.location, 14, 20)
        const headers = Object.keys(data.rows[0])
        autoTable(doc, {
          startY: 24,
          head: [headers],
          body: data.rows.map((r) => headers.map((h) => String(r[h] ?? ''))),
          styles: { fontSize: 8, cellPadding: 2 },
          headStyles: { fillColor: [203, 24, 29] },
          alternateRowStyles: { fillColor: [255, 247, 243] },
        })
        const safe = eventName.replace(/[^a-zA-Z0-9 ]/g, '').trim()
        doc.save(`${safe} - Attendance.pdf`)
        return
      }

      const ws = XLSX.utils.json_to_sheet(data.rows)
      if (data.rows.length) {
        ws['!cols'] = Object.keys(data.rows[0]).map((k) => ({
          wch: Math.max(k.length, ...data.rows.map((r) => String(r[k] ?? '').length)) + 2,
        }))
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Attendance')
      const safe = eventName.replace(/[^a-zA-Z0-9 ]/g, '').trim()
      if (bookType) XLSX.writeFile(wb, `${safe} - Attendance.${ext}`, { bookType })
    } finally { setLoading(null) }
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v) }}
        disabled={loading !== null}
        title="Export"
        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 border border-emerald-200 bg-white hover:bg-emerald-50 rounded-lg disabled:opacity-50 transition-colors"
      >
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        Export
        <ChevronDown className="w-3 h-3" />
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-30 w-56 bg-white rounded-xl border border-[var(--brand-100)] shadow-xl py-1 overflow-hidden">
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
            Download as
          </div>
          {formats.map(({ label, ext, bookType }) => (
            <button
              key={ext}
              onClick={(e) => handleExport(e, bookType, ext)}
              className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-primary)] hover:bg-[var(--brand-50)] transition-colors flex items-center justify-between"
            >
              <span>{label}</span>
              {loading === ext && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-500)]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function EventRow({
  event,
  status,
  isPending,
  onDelete,
}: {
  event: EventItem
  status: EventStatus
  isPending: boolean
  onDelete: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--brand-100)] bg-[var(--surface)] px-5 py-4 hover:shadow-md hover:border-[var(--brand-200)] transition-all">
      <Link href={`/admin/attendance/${event.id}`} className="flex items-center gap-4 flex-1 min-w-0 group">
        <div className="w-10 h-10 rounded-lg bg-[var(--brand-50)] flex items-center justify-center shrink-0">
          <CalendarDays className="w-5 h-5 text-[var(--brand-500)]" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text-primary)] truncate">{event.name}</p>
          <div className="flex items-center gap-3 mt-0.5">
            <span className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <MapPin className="w-3 h-3" /> {event.location}
            </span>
            <span className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <Clock className="w-3 h-3" />
              {new Date(event.timeInStart ?? event.createdAt).toLocaleDateString('en-PH', {
                month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
              })}
            </span>
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right mr-1">
          <p className="text-sm font-bold text-[var(--text-primary)]">{event._count.attendanceRecords.toLocaleString()}</p>
          <p className="text-[10px] text-[var(--text-muted)]">records</p>
        </div>
        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${STATUS_STYLES[status]}`}>
          {STATUS_LABELS[status]}
        </span>
        <Link href={`/admin/attendance/${event.id}`} className="text-[var(--text-muted)] hover:text-[var(--brand-500)] transition-colors text-sm px-1">
          →
        </Link>
        <ExportDropdown eventId={event.id} eventName={event.name} />
        <button
          onClick={onDelete}
          disabled={isPending}
          className="inline-flex items-center justify-center w-8 h-8 text-red-500 border border-red-200 bg-white hover:bg-red-50 rounded-lg disabled:opacity-50 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}

export default function AttendanceListPage() {
  const [events, setEvents] = useState<EventItem[]>([])
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    getAllEventsAction().then((data) => setEvents(data as EventItem[]))
  }, [])

  function handleDelete(eventId: string, eventName: string) {
    if (!confirm(`Are you sure you want to delete "${eventName}"? This will permanently remove all attendance records for this event.`)) return
    startTransition(async () => {
      const result = await deleteEventAction(eventId)
      if (result.success) setEvents((prev) => prev.filter((e) => e.id !== eventId))
    })
  }

  const withStatus = events.map((e) => ({ ...e, status: getEventStatus(e) }))
  const live     = withStatus.filter((e) => e.status === 'live')
  const upcoming = withStatus.filter((e) => e.status === 'upcoming')
  const ended    = withStatus.filter((e) => e.status === 'ended')
  const closed   = withStatus.filter((e) => e.status === 'closed')

  const sections: { label: string; items: typeof withStatus }[] = [
    { label: 'Live', items: live },
    { label: 'Upcoming', items: upcoming },
    { label: 'Ended', items: ended },
    { label: 'Closed', items: closed },
  ].filter((s) => s.items.length > 0)

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
        <Link href="/admin/attendance" className="hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" /> Attendance
        </Link>
        <span>/</span>
        <span className="font-semibold text-[var(--text-primary)]">Attendance List</span>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Attendance List</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">Select an event to view attendance records.</p>
      </div>

      {events.length === 0 ? (
        <div className="rounded-xl border border-[var(--brand-100)] bg-[var(--surface)] p-12 text-center text-sm text-[var(--text-muted)]">
          No events found. Create an event first in the Events section.
        </div>
      ) : (
        <div className="space-y-8">
          {sections.map(({ label, items }) => (
            <div key={label} className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-[var(--text-muted)]">
                {label} ({items.length})
              </h2>
              {items.map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                  status={event.status}
                  isPending={isPending}
                  onDelete={() => handleDelete(event.id, event.name)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
