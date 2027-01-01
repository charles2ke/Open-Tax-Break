import type { LossEntry, LossKind } from '@tax-break/tax-engine';
import { LOSS_CARRY_FORWARD_YEARS } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { NumberField } from './NumberField';
import { AddRowButton, EntryRow, SelectField } from './RowFields';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
}

const LOSS_KINDS: { value: LossKind; label: string }[] = [
  { value: 'shortTermCapital', label: 'Short-term capital loss' },
  { value: 'longTermCapital', label: 'Long-term capital loss' },
  { value: 'business', label: 'Business or F&O loss' },
  { value: 'speculative', label: 'Intraday (speculative) loss' },
  { value: 'houseProperty', label: 'House property loss' },
];

const MAX_YEARS_BACK = Math.max(...Object.values(LOSS_CARRY_FORWARD_YEARS));

/** The financial years before the one being calculated, newest first. */
function earlierYears(assessmentYear: string): { value: string; label: string }[] {
  const start = Number(assessmentYear.slice(2, 6));
  return Array.from({ length: MAX_YEARS_BACK }, (_, i) => {
    const year = start - 1 - i;
    const value = `FY${year}-${String((year + 1) % 100).padStart(2, '0')}`;
    return { value, label: value.replace('FY', 'FY ') };
  });
}

export function BroughtForwardLossesSection({ form, onChange }: Props) {
  const years = earlierYears(form.assessmentYear);
  const update = (index: number, patch: Partial<LossEntry>) =>
    onChange((f) => ({
      ...f,
      broughtForwardLosses: f.broughtForwardLosses.map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry,
      ),
    }));

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">10. Losses from Earlier Years</h2>
      <p className="text-xs text-slate-500">
        Losses reported in earlier returns that were filed on time. The oldest are used first; the
        results show what was set off and what is left for next year.
      </p>
      {form.broughtForwardLosses.map((entry, index) => (
        <EntryRow
          key={index}
          label={`loss ${index + 1}`}
          onRemove={() =>
            onChange((f) => ({
              ...f,
              broughtForwardLosses: f.broughtForwardLosses.filter((_, i) => i !== index),
            }))
          }
        >
          <SelectField
            label="Year of the Loss"
            value={entry.incurredIn}
            options={
              years.some((year) => year.value === entry.incurredIn)
                ? years
                : [{ value: entry.incurredIn, label: `${entry.incurredIn} (out of range)` }, ...years]
            }
            onChange={(incurredIn) => update(index, { incurredIn })}
          />
          <SelectField
            label="Type of Loss"
            value={entry.kind}
            options={LOSS_KINDS}
            onChange={(kind) => update(index, { kind })}
          />
          <NumberField
            label="Unused Loss (₹)"
            value={entry.amount}
            onChange={(amount) => update(index, { amount })}
            helpText={`Can be carried forward for ${LOSS_CARRY_FORWARD_YEARS[entry.kind]} years.`}
          />
        </EntryRow>
      ))}
      <AddRowButton
        onClick={() =>
          onChange((f) => ({
            ...f,
            broughtForwardLosses: [
              ...f.broughtForwardLosses,
              { incurredIn: years[0].value, kind: 'shortTermCapital', amount: 0 },
            ],
          }))
        }
      >
        Add an earlier loss
      </AddRowButton>
    </section>
  );
}
