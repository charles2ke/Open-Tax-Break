import { describe, expect, it } from 'vitest';
import {
  CapitalGainsStatementError,
  parseCapitalGainsStatement,
} from '../src/parsers/capitalGainsStatement';

const ZERODHA_TRADEWISE = [
  'Tradewise Exits from 2024-04-01 to 2025-03-31',
  'Symbol,ISIN,Entry Date,Exit Date,Quantity,Buy Value,Sell Value,Realized P&L,Period of Holding',
  'INFY,INE009A01021,10-05-2023,20-08-2024,100,"1,40,000.00","1,80,000.00","40,000.00",Long Term',
  'TCS,INE467B01029,01-06-2024,15-12-2024,50,"1,90,000.00","2,05,000.00","15,000.00",Short Term',
  'Total,,,,,,,"55,000.00",',
].join('\n');

const US_1099B = [
  'Consolidated Form 1099-B',
  'Description,Date acquired,Date sold,Proceeds,Cost or other basis,Term',
  'AAPL 20 sh,03/12/2021,06/20/2024,"5,400.00","3,200.00",Long term',
  'NVDA 5 sh,01/05/2024,11/18/2024,"2,100.00","2,600.00",Short term',
].join('\n');

describe('parseCapitalGainsStatement', () => {
  it.each(['TDS Deducted', 'TDS Deducted To Date', 'TDS Deducted Till Date'])(
    'skips TDS dates and reads %s',
    (amountHeader) => {
      const summary = parseCapitalGainsStatement(
        `Coin,Gain,TDS Transaction Date,${amountHeader}\nBTC,50000,20250101,1500`,
      );
      expect(summary.vda.tdsDeducted).toBe(1500);
      expect(parseCapitalGainsStatement(
        'Coin,Gain,TDS Date\nBTC,50000,20250101',
      ).vda.tdsDeducted).toBe(0);
    },
  );

  it('buckets an Indian tradewise statement into equity STCG and LTCG', () => {
    const summary = parseCapitalGainsStatement(ZERODHA_TRADEWISE);

    expect(summary.format).toBe('india-broker');
    expect(summary.currency).toBe('INR');
    expect(summary.trades).toHaveLength(2);
    expect(summary.india).toEqual({
      equitySTCG: 15000,
      equityLTCG: 40000,
      otherSTCG: 0,
      otherLTCG: 0,
    });
    expect(summary.warnings).toEqual([]);
  });

  it('keeps the header delimiter for rows with unquoted digit-grouping commas', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Symbol;Buy Value;Sell Value;Realized P&L',
        'INFY;1,40,000;1,80,000;40,000',
      ].join('\n'),
    );

    expect(summary.trades).toMatchObject([{ cost: 140000, proceeds: 180000, gain: 40000 }]);
  });

  it('reads dates day-first for Indian statements', () => {
    const [longTerm] = parseCapitalGainsStatement(ZERODHA_TRADEWISE).trades;

    expect(longTerm.buyDate).toBe('2023-05-10');
    expect(longTerm.sellDate).toBe('2024-08-20');
    expect(longTerm.term).toBe('long');
  });

  it('buckets a US Form 1099-B into short and long term gains', () => {
    const summary = parseCapitalGainsStatement(US_1099B);

    expect(summary.format).toBe('us-1099b');
    expect(summary.currency).toBe('USD');
    expect(summary.us).toEqual({ shortTermGains: -500, longTermGains: 2200 });
  });

  it('detects a supported US 1099-B header layout', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Description,Date acquired,Date sold,Proceeds,Cost or other basis,Term',
        'AAPL 20 sh,03/12/2024,06/20/2025,"5,400.00","3,200.00",Long term',
      ].join('\n'),
    );

    expect(summary.format).toBe('us-1099b');
    expect(summary.us).toEqual({ shortTermGains: 0, longTermGains: 2200 });
  });

  it('keeps a crypto layout with US-style headers as Indian crypto', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Crypto,Date acquired,Date sold,Proceeds,Cost or other basis,Term',
        'BTC,01-04-2025,01-06-2025,"150,000.00","100,000.00",Short',
      ].join('\n'),
    );

    expect(summary.format).toBe('india-crypto');
    expect(summary.currency).toBe('INR');
    expect(summary.vda).toEqual({
      gains: 50000,
      losses: 0,
      saleConsideration: 150000,
      tdsDeducted: 0,
    });
  });

  it('reads a crypto statement with Coin, Buy Date, Sell Date, Cost, Proceeds and TDS', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Coin,Buy Date,Sell Date,Cost,Proceeds,TDS',
        'BTC,01-04-2025,01-06-2025,100000,150000,1500',
      ].join('\n'),
    );

    expect(summary.format).toBe('india-crypto');
    expect(summary.vda).toEqual({
      gains: 50000,
      losses: 0,
      saleConsideration: 150000,
      tdsDeducted: 1500,
    });
  });

  it('ignores TDS rate columns when selecting the deducted amount', () => {
    const summary = parseCapitalGainsStatement([
      'Coin,Gain,TDS Rate (%),TDS Deducted',
      'BTC,50000,1,1500',
    ].join('\n'));
    expect(summary.vda.tdsDeducted).toBe(1500);
    const rateOnly = parseCapitalGainsStatement('Coin,Gain,TDS Rate (%)\nBTC,50000,1');
    expect(rateOnly.vda.tdsDeducted).toBe(0);
  });

  it('retains TDS for VDA rows in generic layouts but not for other assets', () => {
    const summary = parseCapitalGainsStatement([
      'Symbol,Asset Type,Gain,TDS',
      'BTC,Crypto,50000,1500',
      'ABC,Equity,2000,300',
    ].join('\n'));
    expect(summary.format).toBe('india-broker');
    expect(summary.vda.gains).toBe(50000);
    expect(summary.vda.tdsDeducted).toBe(1500);
  });

  it('reads a gain-only crypto report without a TDS column', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Coin,Gain',
        'BTC,50000',
      ].join('\n'),
    );

    expect(summary.format).toBe('india-crypto');
    expect(summary.trades[0].tds).toBeUndefined();
    expect(summary.trades[0].proceedsReported).toBe(false);
    expect(summary.vda).toEqual({
      gains: 50000,
      losses: 0,
      saleConsideration: 0,
      tdsDeducted: 0,
    });
  });

  it('reads dates month-first for US statements', () => {
    const [longTerm] = parseCapitalGainsStatement(US_1099B).trades;

    expect(longTerm.buyDate).toBe('2021-03-12');
    expect(longTerm.sellDate).toBe('2024-06-20');
  });

  it.each([
    ['Buy Value,Cost of Acquisition', '100,150'],
    ['Cost of Acquisition,Buy Value', '150,100'],
  ])('prefers mutual-fund cost columns over common aliases: %s', (costHeaders, costs) => {
    const summary = parseCapitalGainsStatement(
      [`Scheme,${costHeaders},Redemption Amount`, `Fund,${costs},200`].join('\n'),
    );

    expect(summary.format).toBe('india-mutual-fund');
    expect(summary.trades[0]).toMatchObject({ cost: 150, proceeds: 200, gain: 50 });
  });

  it('uses common aliases when a format-specific column is absent', () => {
    const summary = parseCapitalGainsStatement(
      ['Scheme,Buy Value,Sell Value', 'Fund,100,200'].join('\n'),
    );

    expect(summary.format).toBe('india-mutual-fund');
    expect(summary.trades[0]).toMatchObject({ cost: 100, proceeds: 200, gain: 100 });
  });

  it('derives the term from the holding period when no term column is present', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Scrip,Buy Date,Sell Date,Buy Value,Sell Value',
        'HDFCBANK,01-02-2023,01-09-2024,100000,130000',
        'RELIANCE,01-02-2024,01-09-2024,100000,90000',
      ].join('\n'),
    );

    expect(summary.india.equityLTCG).toBe(30000);
    expect(summary.india.equitySTCG).toBe(-10000);
  });

  it('treats debt funds and property as non-equity assets', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Symbol,Asset Type,Buy Date,Sell Date,Buy Value,Sell Value',
        'ICICI LIQUID FUND,Debt Mutual Fund,01-05-2021,01-07-2024,200000,230000',
        'SBI SHORT DEBT,Debt Mutual Fund,01-05-2024,01-07-2024,100000,104000',
      ].join('\n'),
    );

    expect(summary.india.otherLTCG).toBe(30000);
    expect(summary.india.otherSTCG).toBe(4000);
    expect(summary.india.equityLTCG).toBe(0);
  });

  it('uses explicit asset classes before the F&O format default', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Contract,Expiry,Asset Type,Buy Date,Sell Date,Gain',
        'GOLD SHARES,,Equity,01-01-2023,01-07-2024,100',
        'FUND,,Debt Mutual Fund,01-01-2023,01-07-2024,200',
        'INDEX FUT,,Equity Futures,01-01-2023,01-07-2024,300',
        'GOLD FUT,,,01-01-2023,01-07-2024,400',
      ].join('\n'),
    );

    expect(summary.format).toBe('india-fno');
    expect(summary.trades.map(({ assetClass, term }) => ({ assetClass, term }))).toEqual([
      { assetClass: 'equity', term: 'long' },
      { assetClass: 'other', term: 'short' },
      { assetClass: 'fno', term: 'short' },
      { assetClass: 'fno', term: 'short' },
    ]);
    expect(summary.india).toEqual({
      equitySTCG: 0,
      equityLTCG: 100,
      otherSTCG: 200,
      otherLTCG: 0,
    });
    expect(summary.trading).toEqual({ fno: 700, intraday: 0 });
    expect(summary.warnings).toEqual([]);
  });

  it('honors explicit equity delivery before the same-day speculative fallback', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Symbol,Asset Type,Buy Date,Sell Date,Gain',
        'GOLD SHARES,Equity Delivery,01-04-2025,01-04-2025,1000',
        'DEF,Equity Intraday,01-04-2025,01-04-2025,-200',
        'XYZ,Unlisted Equity Delivery,01-04-2025,01-04-2025,250',
        'GHI,,01-04-2025,01-04-2025,300',
        'JKL,,01-04-2025,02-04-2025,400',
      ].join('\n'),
    );

    expect(summary.trades.map((trade) => trade.assetClass)).toEqual([
      'equity',
      'intraday',
      'other',
      'intraday',
      'equity',
    ]);
    expect(summary.india.equitySTCG).toBe(1400);
    expect(summary.india.otherSTCG).toBe(250);
    expect(summary.trading.intraday).toBe(100);
  });

  it('warns when a row has no holding period and defaults it to short term', () => {
    const summary = parseCapitalGainsStatement(
      ['Symbol,Buy Value,Sell Value', 'ITC,50000,62000'].join('\n'),
    );

    expect(summary.india.equitySTCG).toBe(12000);
    expect(summary.warnings[0]).toContain('short-term');
  });

  it('rejects a file with no recognisable capital gains columns', () => {
    expect(() => parseCapitalGainsStatement('hello,world\n1,2')).toThrow(
      CapitalGainsStatementError,
    );
  });

  it('does not classify Indian proceeds headers as US 1099-B', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Symbol,Purchase Date,Sale Date,Sale Proceeds,Realized P&L',
        'INFY,10-05-2024,20-08-2024,180000,40000',
      ].join('\n'),
    );

    expect(summary.format).toBe('india-broker');
  });
});
