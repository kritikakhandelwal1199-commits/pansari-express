'use client';
import { AttendanceRegister } from '@/components/attendance';
import { PageHead } from '@/components/seller';

export default function AttendancePage() {
  return (
    <>
      <PageHead title="Attendance" sub="Who came in, when, and for how long — staff and riders clock in from their own app." />
      <AttendanceRegister />
    </>
  );
}
