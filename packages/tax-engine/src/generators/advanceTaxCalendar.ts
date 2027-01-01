import { AdvanceTaxResult } from '../types';

function icsDate(isoDate: string, addDays = 0): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + addDays);
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * Builds an iCalendar file with one all-day event per advance-tax instalment, each with a reminder
 * a week before and a day before. Returns undefined when no advance tax is due.
 */
export function generateAdvanceTaxCalendar(
  result: AdvanceTaxResult,
  now: Date = new Date(),
): string | undefined {
  if (!result.advanceTaxApplicable) return undefined;
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const alarm = (trigger: string) => [
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Advance tax instalment due',
    `TRIGGER:${trigger}`,
    'END:VALARM',
  ];
  const events = result.installments
    .filter((installment) => installment.amountDueThisInstallment > 0)
    .flatMap((installment) => [
      'BEGIN:VEVENT',
      `UID:advance-tax-${installment.dueDate}@tax-break`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(installment.dueDate)}`,
      `DTEND;VALUE=DATE:${icsDate(installment.dueDate, 1)}`,
      `SUMMARY:Advance tax: pay INR ${installment.amountDueThisInstallment}`,
      `DESCRIPTION:${installment.label}. INR ${installment.cumulativeAmountDue} due in total by this date (estimate).`,
      ...alarm('-P7D'),
      ...alarm('-P1D'),
      'END:VEVENT',
    ]);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tax Break//Advance tax//EN',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
