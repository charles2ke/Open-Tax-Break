import { describe, expect, it } from 'vitest';
import {
  calculateUkTax,
  ukClass4NationalInsurance,
  ukVoluntaryClass2,
} from '../src/calculators/uk';

const uk = (input: Partial<Parameters<typeof calculateUkTax>[0]>) =>
  calculateUkTax({ country: 'uk', annualIncome: 0, ...input });

describe('Scottish income tax 2026/27', () => {
  // Published comparison: opentaxcalculator.com/uk/guides/scottish-income-tax-rates.
  it.each([
    [30000, 3451.07, 3486],
    [40000, 5551.07, 5486],
  ])('matches the published tax on a salary of %i', (salary, scottish, restOfUk) => {
    expect(uk({ annualIncome: salary, scottishTaxpayer: true }).incomeTax).toBeCloseTo(scottish, 2);
    expect(uk({ annualIncome: salary }).incomeTax).toBeCloseTo(restOfUk, 2);
  });

  it('keeps the UK bands for savings and dividends', () => {
    const input = { dividendIncome: 30000, savingsInterest: 20000 };
    expect(uk({ ...input, scottishTaxpayer: true }).incomeTax).toBe(uk(input).incomeTax);
  });
});

describe('Marriage Allowance', () => {
  it('matches the GOV.UK worked example of a GBP 214 saving', () => {
    // GOV.UK: incomes of GBP 11,500 and GBP 20,000.
    const transferor = uk({ annualIncome: 11500, marriageAllowance: 'transfer' });
    const recipient = uk({ annualIncome: 20000, marriageAllowance: 'receive' });
    expect(transferor.incomeTax).toBe(38);
    expect(recipient.uk.marriageAllowanceReduction).toBe(252);
    const saving =
      uk({ annualIncome: 20000 }).totalTaxLiability -
      (transferor.totalTaxLiability + recipient.totalTaxLiability);
    expect(saving).toBeCloseTo(214, 2);
  });

  it('is refused above the basic rate, or above the intermediate rate in Scotland', () => {
    const reduction = (annualIncome: number, scottishTaxpayer: boolean) =>
      uk({ annualIncome, scottishTaxpayer, marriageAllowance: 'receive' }).uk
        .marriageAllowanceReduction;
    expect(reduction(50270, false)).toBe(252);
    expect(reduction(50271, false)).toBe(0);
    expect(reduction(43662, true)).toBe(252);
    expect(reduction(43663, true)).toBe(0);
  });

  it('only transfers when the reduced allowance leaves income within the UK basic band', () => {
    const transfer = (annualIncome: number) => uk({ annualIncome, marriageAllowance: 'transfer' });
    expect(transfer(49010).uk.personalAllowance).toBe(11310);
    expect(transfer(49010.01).uk.personalAllowance).toBe(12570);
    expect(transfer(60000).incomeTax).toBe(uk({ annualIncome: 60000 }).incomeTax);
    expect(transfer(11500).uk.personalAllowance).toBe(11310);
  });

  it('accounts for pension relief, gross Gift Aid and investment income for transfers', () => {
    const transfer = (input: Partial<Parameters<typeof calculateUkTax>[0]>) =>
      uk({ ...input, marriageAllowance: 'transfer' }).uk.personalAllowance;
    expect(transfer({ annualIncome: 50010, pensionContributions: 1000 })).toBe(11310);
    expect(transfer({ annualIncome: 50010.01, pensionContributions: 1000 })).toBe(12570);
    expect(transfer({ annualIncome: 50010, giftAidDonations: 1000 })).toBe(11310);
    expect(transfer({ annualIncome: 50010.01, giftAidDonations: 1000 })).toBe(12570);
    expect(transfer({ annualIncome: 40000, savingsInterest: 5000, dividendIncome: 4010 })).toBe(
      11310,
    );
    expect(transfer({ annualIncome: 40000, savingsInterest: 5000, dividendIncome: 4010.01 })).toBe(
      12570,
    );
  });

  it('tests Scottish non-savings and UK investment bands independently after transfer', () => {
    const transfer = (input: Partial<Parameters<typeof calculateUkTax>[0]>) =>
      uk({ ...input, scottishTaxpayer: true, marriageAllowance: 'transfer' }).uk.personalAllowance;
    expect(transfer({ annualIncome: 42402 })).toBe(11310);
    expect(transfer({ annualIncome: 42402.01 })).toBe(12570);
    expect(transfer({ annualIncome: 43402, giftAidDonations: 1000 })).toBe(11310);
    expect(transfer({ annualIncome: 43402.01, giftAidDonations: 1000 })).toBe(12570);
    expect(transfer({ annualIncome: 43402, pensionContributions: 1000 })).toBe(11310);
    expect(transfer({ annualIncome: 40000, savingsInterest: 9010 })).toBe(11310);
    expect(transfer({ annualIncome: 40000, savingsInterest: 9010.01 })).toBe(12570);
  });
});

describe('Class 4 and Class 2 National Insurance', () => {
  it('matches the published Class 4 examples', () => {
    expect(ukClass4NationalInsurance(60000)).toBeCloseTo(2456.6, 2);
    expect(ukClass4NationalInsurance(38000)).toBeCloseTo(1525.8, 2);
    expect(ukClass4NationalInsurance(12570)).toBe(0);
  });

  it('charges only 2% once Class 1 has used the annual maximum', () => {
    expect(ukClass4NationalInsurance(22570, 60000)).toBeCloseTo(200, 2);
  });

  it('charges Class 2 only when chosen and profits are below the threshold', () => {
    expect(ukVoluntaryClass2(7000)).toBe(189.8);
    expect(ukVoluntaryClass2(7105)).toBe(0);
    expect(uk({ selfEmploymentIncome: 7000 }).uk.class2NationalInsurance).toBe(0);
    expect(uk({ selfEmploymentIncome: 7000, voluntaryClass2: true }).totalTaxLiability).toBe(189.8);
  });
});
