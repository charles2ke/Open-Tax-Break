import type {
  EsopShareGainSource,
  ForeignAssetEntry,
  ForeignAssetKind,
  ForeignIncomeEntry,
  ForeignIncomeHead,
} from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { NumberField } from './NumberField';
import { AddRowButton, EntryRow, SelectField, TextField } from './RowFields';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
}

const INCOME_HEADS: { value: ForeignIncomeHead; label: string }[] = [
  { value: 'salary', label: 'Salary' },
  { value: 'interest', label: 'Interest' },
  { value: 'dividend', label: 'Dividend' },
  { value: 'other', label: 'Other' },
];

const ASSET_KINDS: { value: ForeignAssetKind; label: string }[] = [
  { value: 'bank', label: 'Bank account' },
  { value: 'equity', label: 'Shares or funds' },
  { value: 'esopRsu', label: 'ESOP / RSU shares' },
  { value: 'property', label: 'Property' },
  { value: 'other', label: 'Other' },
];

const ESOP_GAIN_SOURCES: { value: EsopShareGainSource | ''; label: string }[] = [
  { value: '', label: 'Select issuer' },
  { value: 'indianListed', label: 'Indian listed shares' },
  { value: 'indianUnlisted', label: 'Indian unlisted shares' },
  { value: 'foreign', label: 'Foreign shares' },
];

function replaceAt<T>(list: T[], index: number, patch: Partial<T>): T[] {
  return list.map((entry, i) => (i === index ? { ...entry, ...patch } : entry));
}

export function ForeignIncomeSection({ form, onChange }: Props) {
  const updateEsop = (patch: Partial<FormState['esopRsu']>) =>
    onChange((f) => ({ ...f, esopRsu: { ...f.esopRsu, ...patch } }));
  const updateIncome = (index: number, patch: Partial<ForeignIncomeEntry>) =>
    onChange((f) => ({ ...f, foreignIncome: replaceAt(f.foreignIncome, index, patch) }));
  const updateAsset = (index: number, patch: Partial<ForeignAssetEntry>) =>
    onChange((f) => ({ ...f, foreignAssets: replaceAt(f.foreignAssets, index, patch) }));

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">9. Foreign Income & Shares</h2>
        <p className="text-xs text-slate-500">
          Enter every amount in rupees. Foreign income is taxed only if you are ordinarily resident
          in India.
        </p>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">ESOPs and RSUs</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label="Value Taxed on Vesting or Exercise"
            example="₹6,00,000"
            value={form.esopRsu.perquisiteValue}
            onChange={(v) => updateEsop({ perquisiteValue: v })}
            helpText="Taxed as salary. Leave empty if your Form 16 salary already includes it as a perquisite."
          />
          <SelectField
            label="Share issuer"
            value={form.esopRsu.gainSource ?? ''}
            options={ESOP_GAIN_SOURCES}
            onChange={(gainSource) => updateEsop({ gainSource: gainSource || undefined })}
          />
          <NumberField
            label="Short-Term Gain on Shares"
            example="₹40,000"
            value={form.esopRsu.shortTermGain}
            onChange={(v) => updateEsop({ shortTermGain: v })}
            helpText="Sale value less the value already taxed on vesting. Short-term means up to 12 months for Indian listed shares and up to 24 months for unlisted shares. Indian listed shares use equity STCG rates; unlisted shares are taxed at slab rates. Indian gains are taxable even if you are a non-resident; foreign-share gains are included only for residents."
          />
          <NumberField
            label="Long-Term Gain on Shares"
            example="₹1,50,000"
            value={form.esopRsu.longTermGain}
            onChange={(v) => updateEsop({ longTermGain: v })}
            helpText="Long-term means held more than 12 months for Indian listed shares and more than 24 months for unlisted shares. Indian listed shares use equity LTCG rates and the applicable exemption; unlisted shares use Section 112. Indian gains are taxable even if you are a non-resident; foreign-share gains are included only for residents."
          />
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Foreign income (Schedule FSI)</h3>
        {form.foreignIncome.map((entry, index) => (
          <EntryRow
            // Rows have no identity of their own and are only appended or removed.
            key={index}
            label={`foreign income ${index + 1}`}
            onRemove={() =>
              onChange((f) => ({
                ...f,
                foreignIncome: f.foreignIncome.filter((_, i) => i !== index),
              }))
            }
          >
            <TextField
              label="Country"
              value={entry.country}
              placeholder="United States"
              onChange={(country) => updateIncome(index, { country })}
            />
            <SelectField
              label="Type"
              value={entry.head}
              options={INCOME_HEADS}
              onChange={(head) => updateIncome(index, { head })}
            />
            <NumberField
              label="Income (₹)"
              value={entry.amount}
              onChange={(amount) => updateIncome(index, { amount })}
            />
            <NumberField
              label="Tax Paid Abroad (₹)"
              value={entry.taxPaid ?? 0}
              onChange={(taxPaid) => updateIncome(index, { taxPaid })}
            />
          </EntryRow>
        ))}
        <AddRowButton
          onClick={() =>
            onChange((f) => ({
              ...f,
              foreignIncome: [
                ...f.foreignIncome,
                { country: '', head: 'dividend', amount: 0, taxPaid: 0 },
              ],
            }))
          }
        >
          Add foreign income
        </AddRowButton>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Foreign assets (Schedule FA)</h3>
        <p className="text-xs text-slate-500">
          Residents must list every foreign account, share and property held during the calendar
          year. This does not change the tax, but it decides which ITR form you need.
        </p>
        {form.foreignAssets.map((entry, index) => (
          <EntryRow
            key={index}
            label={`foreign asset ${index + 1}`}
            onRemove={() =>
              onChange((f) => ({
                ...f,
                foreignAssets: f.foreignAssets.filter((_, i) => i !== index),
              }))
            }
          >
            <TextField
              label="Country"
              value={entry.country}
              placeholder="United States"
              onChange={(country) => updateAsset(index, { country })}
            />
            <SelectField
              label="Type"
              value={entry.kind}
              options={ASSET_KINDS}
              onChange={(kind) => updateAsset(index, { kind })}
            />
            <TextField
              label="Description"
              value={entry.description}
              placeholder="Employer shares at a US broker"
              onChange={(description) => updateAsset(index, { description })}
            />
            <NumberField
              label="Highest Value in the Year (₹)"
              value={entry.peakValue ?? 0}
              onChange={(peakValue) => updateAsset(index, { peakValue })}
            />
            <NumberField
              label="Value on 31 December (₹)"
              value={entry.closingValue ?? 0}
              onChange={(closingValue) => updateAsset(index, { closingValue })}
            />
          </EntryRow>
        ))}
        <AddRowButton
          onClick={() =>
            onChange((f) => ({
              ...f,
              foreignAssets: [
                ...f.foreignAssets,
                { country: '', kind: 'equity', description: '', peakValue: 0, closingValue: 0 },
              ],
            }))
          }
        >
          Add foreign asset
        </AddRowButton>
      </div>
    </section>
  );
}
