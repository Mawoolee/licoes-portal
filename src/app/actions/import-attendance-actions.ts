'use server'

import * as XLSX from 'xlsx'
import { db } from '@/lib/db'
import { requireOfficerRole } from '@/lib/session'
import { Role } from '@prisma/client'
import { revalidatePath } from 'next/cache'

function toPhTime(s: string): Date {
  if (!s) return new Date()
  return new Date(s.includes('+') || s.endsWith('Z') ? s : `${s}+08:00`)
}

// Normalize name: lowercase, replace special chars, strip non-alpha except comma/space
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ñ/g, 'n')  // n with tilde
    .replace(/[à-æ]/g, 'a')
    .replace(/[è-ë]/g, 'e')
    .replace(/[ì-ï]/g, 'i')
    .replace(/[ò-ö]/g, 'o')
    .replace(/[ù-ü]/g, 'u')
    .replace(/[^a-z,\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// key = lastname,firstname (first word only, lowercased, special chars removed)
function key(name: string): string {
  const n = norm(name)
  const comma = n.indexOf(',')
  if (comma === -1) return n
  const last  = n.slice(0, comma).trim()
  const first = n.slice(comma + 1).trim().split(' ')[0]
  return `${last},${first}`
}

export interface ImportAttendanceInput {
  eventName: string; location: string; eventDate: string
  timeInStart: string; timeInEnd: string
  timeOutStart: string; timeOutEnd: string
  existingEventId?: string
}

function parseSheet(rows: unknown[][]): { name: string; present: boolean }[] {
  if (rows.length < 2) return []
  let hRow = -1
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const r = rows[i] as unknown[]
    if (r.some(c => String(c ?? '').trim().toLowerCase() === 'in') &&
        r.some(c => String(c ?? '').trim().toLowerCase() === 'out')) {
      hRow = i; break
    }
  }
  if (hRow === -1) return []
  const headers = (rows[hRow] as unknown[]).map(c => String(c ?? '').trim())
  const groups: { nc: number; ic: number }[] = []
  let i = 0
  while (i < headers.length) {
    const h = headers[i]; const lo = h.toLowerCase()
    if (!h || lo === 'in' || lo === 'out') { i++; continue }
    if (i + 1 < headers.length && headers[i+1].toLowerCase() === 'in' &&
        i + 2 < headers.length && headers[i+2].toLowerCase() === 'out') {
      groups.push({ nc: i, ic: i + 1 }); i += 3
    } else { i++ }
  }
  if (!groups.length) return []
  const out: { name: string; present: boolean }[] = []
  for (let r = hRow + 1; r < rows.length; r++) {
    const row = (rows[r] ?? []) as unknown[]
    for (const { nc, ic } of groups) {
      const n = String(row[nc] ?? '').trim()
      if (!n || n.toLowerCase().includes('wala')) continue
      const v = String(row[ic] ?? '').trim().toLowerCase()
      out.push({ name: n, present: v === 'true' || v === '1' || v === 'yes' })
    }
  }
  return out
}

export async function importAttendanceAction(formData: FormData, input: ImportAttendanceInput) {
  await requireOfficerRole([Role.ADMIN, Role.ATTENDANCE_OFFICER])
  const file = formData.get('file') as File | null
  if (!file) return { success: false, message: 'No file provided.' }

  const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' })
  let entries: { name: string; present: boolean }[] = []
  for (const sn of wb.SheetNames) {
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' }) as unknown[][]
    entries.push(...parseSheet(raw))
  }
  if (!entries.length) return { success: false, message: 'No student names found in file.' }

  let eventId: string
  if (input.existingEventId) {
    eventId = input.existingEventId
  } else {
    if (!input.eventName || !input.location || !input.eventDate)
      return { success: false, message: 'Event name, location, and date are required.' }
    const d = input.eventDate
    const ev = await db.event.create({
      data: {
        name: input.eventName, location: input.location,
        timeInStart:  toPhTime(`${d}T${input.timeInStart}`),
        timeInEnd:    toPhTime(`${d}T${input.timeInEnd}`),
        timeOutStart: toPhTime(`${d}T${input.timeOutStart}`),
        timeOutEnd:   toPhTime(`${d}T${input.timeOutEnd}`),
        isClosed: true, closedAt: new Date(),
      },
    })
    eventId = ev.id
  }

  const [students, profiles] = await Promise.all([
    db.student.findMany({ select: { id: true, fullName: true, course: true, yearLevel: true } }),
    db.studentProfile.findMany({ select: { id: true, studentNumber: true, fullName: true } }),
  ])

  // Build 3 lookup maps: exact norm name -> profile, short key -> profile, short key -> student
  const profByNorm  = new Map(profiles.map(p => [norm(p.fullName), p]))
  const profByKey   = new Map(profiles.map(p => [key(p.fullName), p]))
  const profByNo    = new Map(profiles.map(p => [p.studentNumber, p]))
  const studByNorm  = new Map(students.map(s => [norm(s.fullName), s]))
  const studByKey   = new Map(students.map(s => [key(s.fullName), s]))

  let imported = 0, skipped = 0, unmatched = 0, notPresent = 0
  const unmatchedNames: string[] = []

  for (const { name: raw, present } of entries) {
    if (!present) { notPresent++; continue }
    if (!raw.trim()) continue

    // 1. Try exact norm match in StudentProfile
    let pid = profByNorm.get(norm(raw))?.id
      ?? profByKey.get(key(raw))?.id
      ?? null

    // 2. Try Student table
    if (!pid) {
      const st = studByNorm.get(norm(raw)) ?? studByKey.get(key(raw)) ?? null
      if (st) {
        try {
          const ex = profByNo.get(st.id)
          if (ex) {
            pid = ex.id
          } else {
            const np = await db.studentProfile.upsert({
              where: { studentNumber: st.id },
              create: { studentNumber: st.id, fullName: st.fullName, program: st.course, yearLevel: parseInt(st.yearLevel)||1, dwclEmail: `${st.id}@student.dwcl.edu.ph` },
              update: {},
            })
            pid = np.id
            profByNo.set(st.id, { id: np.id, studentNumber: st.id, fullName: st.fullName })
            profByNorm.set(norm(st.fullName), { id: np.id, studentNumber: st.id, fullName: st.fullName })
            profByKey.set(key(st.fullName), { id: np.id, studentNumber: st.id, fullName: st.fullName })
          }
        } catch { /* fall through */ }
      }
    }

    // 3. Not in roster - create Unknown StudentProfile so it still shows in attendance
    if (!pid) {
      try {
        const pseudoId = 'UNK' + Buffer.from(norm(raw)).toString('base64').slice(0, 12).replace(/[^a-zA-Z0-9]/g, '0')
        const ex = profByNo.get(pseudoId)
        if (ex) {
          pid = ex.id
        } else {
          const np = await db.studentProfile.upsert({
            where: { studentNumber: pseudoId },
            create: { studentNumber: pseudoId, fullName: raw, program: 'Unknown', yearLevel: 1, dwclEmail: pseudoId + '@import.licoes' },
            update: {},
          })
          pid = np.id
          profByNo.set(pseudoId, { id: np.id, studentNumber: pseudoId, fullName: raw })
        }
        unmatched++
        unmatchedNames.push(raw)
      } catch { skipped++; }
    }

    if (!pid) { skipped++; continue }
    try {
      await db.attendanceRecord.upsert({
        where: { eventId_studentId: { eventId, studentId: pid } },
        create: { eventId, studentId: pid, status: 'PRESENT' },
        update: { status: 'PRESENT' },
      })
      imported++
    } catch { skipped++ }
  }

  revalidatePath('/admin/attendance')
  revalidatePath('/admin/events')
  return { success: true, eventId, imported, skipped, unmatched, notPresent, unmatchedNames: unmatchedNames.slice(0, 30), total: entries.length }
}

export async function getAllEventsForImportAction() {
  return db.event.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, name: true, createdAt: true, isClosed: true }, take: 50 })
}
