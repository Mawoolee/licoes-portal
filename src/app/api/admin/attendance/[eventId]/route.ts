import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { db } from '@/lib/db'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { eventId } = await params

  const event = await db.event.findUnique({
    where: { id: eventId },
    include: {
      attendanceRecords: {
        include: { student: true },
        orderBy: [{ student: { program: 'asc' } }, { student: { yearLevel: 'asc' } }, { student: { fullName: 'asc' } }],
      },
    },
  })

  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

  const rows = event.attendanceRecords.map((r, i) => ({
    '#': i + 1,
    'Program': r.student.program,
    'Year Level': r.student.yearLevel,
    'Student Number': r.student.studentNumber,
    'Full Name': r.student.fullName,
    'Status': r.status,
  }))

  return NextResponse.json({ event: { name: event.name, location: event.location }, rows })
}
