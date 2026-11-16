'use server'

import * as XLSX from 'xlsx'
import { db } from '@/lib/db'
import { requireOfficerRole } from '@/lib/session'
import { Role } from '@prisma/client'

function parseDate(raw: unknown): Date {
  if (!raw) return new Date()
  if (raw instanceof Date) return raw
  const s = String(raw).trim()
  const d = new Date(s)
  if (!isNaN(d.getTime())) return d
  // Try MM/DD/YYYY
  const parts = s.split('/')
  if (parts.length === 3) return new Date(`${parts[2]}-${parts[0].padStart(2,'0')}-${parts[1].padStart(2,'0')}`)
  return new Date()
}

function findCol(row: Record<string,unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const found = Object.keys(row).find((r) => r.trim().toLowerCase().includes(k.toLowerCase()))
    if (found && row[found] != null && String(row[found]).trim() !== '') return String(row[found]).trim()
  }
  return ''
}

function mapStatus(raw: string): 'APPROVED' | 'REJECTED' | 'PENDING' {
  const s = raw.toLowerCase()
  if (s.includes('approv')) return 'APPROVED'
  if (s.includes('reject')) return 'REJECTED'
  return 'PENDING'
}

export async function importMembershipFeeAction(formData: FormData) {
  await requireOfficerRole([Role.ADMIN, Role.TREASURER])

  const file = formData.get('file') as File | null
  if (!file) return { success: false, message: 'No file provided.' }

  const buffer = Buffer.from(await file.arrayBuffer())
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })

  if (rows.length === 0) return { success: false, message: 'File is empty or unreadable.' }

  const activePeriod = await db.collectionPeriod.findFirst({
    where: { isActive: true },
    include: { feeItems: true },
  })
  if (!activePeriod) return { success: false, message: 'No active collection period found.' }

  let imported = 0, skipped = 0, failed = 0
  const errors: string[] = []

  for (const row of rows) {
    try {
      const studentNo = findCol(row, 'Student Number', 'Student No', 'Student ID', 'studentnumber')
      const fullName  = findCol(row, 'Name (SURNAME', 'Name', 'Full Name')
      const email     = findCol(row, 'Email Address', 'Email')
      const program   = findCol(row, 'Program', 'Course')
      const yearRaw   = findCol(row, 'Year Level', 'Year')
      const shirtSize = findCol(row, 'Shirt Size', 'Shirt')
      const method    = findCol(row, 'Mode', 'Payment Method', 'Mode of Payment')
      const refNo     = findCol(row, 'Reference Number', 'Ref No', 'GCash Reference', 'Control No', 'Control Number')
      const dateRaw   = findCol(row, 'Date of Payment', 'Date')
      const proofUrl  = findCol(row, 'Proof of Payment', 'Proof URL')
      const statusRaw = findCol(row, 'Payment Status', 'Status')

      if (!studentNo || !fullName) { skipped++; continue }

      const normalizedReference = refNo.toLowerCase().replace(/[^a-z0-9]/g, '')
      const yearLevel = parseInt(yearRaw) || 1
      const paymentDate = parseDate(dateRaw)
      const status = mapStatus(statusRaw)

      // Duplicate check
      const exists = await db.paymentClaim.findFirst({
        where: { collectionPeriodId: activePeriod.id, submittedStudentNo: studentNo, normalizedReference },
      })
      if (exists) { skipped++; continue }

      const studentProfile = await db.studentProfile.findUnique({ where: { studentNumber: studentNo } })

      await db.paymentClaim.create({
        data: {
          collectionPeriodId: activePeriod.id,
          studentId: studentProfile?.id ?? null,
          submittedStudentNo: studentNo,
          submittedFullName: fullName,
          dwclEmail: email || `${studentNo}@dwc-legazpi.edu`,
          program: program || 'Unknown',
          yearLevel,
          shirtSize: shirtSize || null,
          paymentMethod: method || 'Unknown',
          paymentReference: refNo || '—',
          normalizedReference: normalizedReference || studentNo,
          paymentDate,
          proofOfPaymentUrl: proofUrl || '',
          privacyConsent: true,
          status,
          claimItems: {
            create: activePeriod.feeItems.map((fi) => ({ feeItemId: fi.id, amount: fi.amount })),
          },
        },
      })
      imported++
    } catch (e) {
      failed++
      errors.push(String(e))
    }
  }

  return { success: true, imported, skipped, failed, errors, total: rows.length }
}
