// Interest rate risk by currency and remaining tenor, computed from the live swap book.
// Pure data helpers only (no DOM), so the same code runs in the browser and in the tests.

export const TENOR_BUCKETS = ['0-1Y', '1-2Y', '2-5Y', '5-10Y', '10Y+'] as const;
export type TenorBucket = (typeof TENOR_BUCKETS)[number];

/**
 * One row per open swap. PV01 is the approximate change in the trade's value, in its own
 * currency, for a +1bp parallel move in rates: notional x annuity factor x 0.0001, where the
 * annuity factor (1 - (1+r)^-T) / r uses the fixed rate r and the remaining years T.
 * Paying fixed gains when rates rise, so pay-fixed trades carry a positive PV01.
 */
export const RISK_SQL = `
WITH sd AS (SELECT business_date FROM system_date),
open_trades AS (
  SELECT t.trade_ref, cp.short_name AS counterparty, t.currency, t.status, t.notional::float8 AS notional,
         t.maturity_date::text AS maturity_date, fx.fixed_rate::float8 AS fixed_rate,
         (fx.payer_party_id = t.our_party_id) AS pay_fixed,
         greatest((t.maturity_date - greatest(sd.business_date, t.effective_date)) / 365.25, 0)::float8 AS years_left,
         ((t.maturity_date - sd.business_date) / 365.25)::float8 AS tenor_years
    FROM trade t
    JOIN party cp   ON cp.party_id = t.counterparty_id
    JOIN irs_leg fx ON fx.trade_id = t.trade_id AND fx.leg_type = 'FIXED'
    CROSS JOIN sd
   WHERE t.status NOT IN ('MATURED', 'TERMINATED', 'CANCELLED')
)
SELECT trade_ref, counterparty, currency, status, notional, maturity_date, fixed_rate, pay_fixed,
       round(tenor_years::numeric, 2)::float8 AS tenor_years,
       CASE WHEN tenor_years <= 1 THEN '0-1Y' WHEN tenor_years <= 2 THEN '1-2Y' WHEN tenor_years <= 5 THEN '2-5Y'
            WHEN tenor_years <= 10 THEN '5-10Y' ELSE '10Y+' END AS bucket,
       round((CASE WHEN pay_fixed THEN 1 ELSE -1 END * notional * 0.0001 *
             CASE WHEN fixed_rate > 0 THEN (1 - power(1 + fixed_rate, -years_left)) / fixed_rate ELSE years_left END)::numeric, 0)::float8 AS pv01
  FROM open_trades
 ORDER BY currency, tenor_years`;

export interface RiskRow {
  trade_ref: string;
  counterparty: string;
  currency: string;
  status: string;
  notional: number;
  maturity_date: string;
  fixed_rate: number;
  pay_fixed: boolean;
  tenor_years: number;
  bucket: TenorBucket;
  pv01: number;
}

export interface RiskCell {
  currency: string;
  bucket: TenorBucket;
  pv01: number;       // net, signed
  gross: number;      // sum of |pv01|
  notional: number;   // gross notional
  trades: RiskRow[];
  intensity: number;  // |pv01| / largest |pv01| in the grid, 0..1 (drives colour depth)
  large: boolean;     // |net PV01| at or above the bucket limit: pulses in the UI
}

export interface RiskGrid {
  currencies: string[];
  cells: RiskCell[];
  maxAbs: number;
  totals: Record<string, number>; // net PV01 per currency
}

/**
 * Illustrative risk limit: a currency/tenor bucket whose net PV01 is at or above this size
 * (in either direction) is flagged as a large position and pulses on the heatmap.
 */
export const BUCKET_PV01_LIMIT = 25_000;

export function buildRiskGrid(rows: RiskRow[], limit = BUCKET_PV01_LIMIT): RiskGrid {
  const currencies = [...new Set(rows.map((r) => r.currency))].sort();
  const cells: RiskCell[] = [];
  for (const currency of currencies) {
    for (const bucket of TENOR_BUCKETS) {
      const trades = rows.filter((r) => r.currency === currency && r.bucket === bucket);
      cells.push({
        currency, bucket, trades,
        pv01: trades.reduce((s, r) => s + r.pv01, 0),
        gross: trades.reduce((s, r) => s + Math.abs(r.pv01), 0),
        notional: trades.reduce((s, r) => s + r.notional, 0),
        intensity: 0, large: false,
      });
    }
  }
  const maxAbs = Math.max(0, ...cells.map((c) => Math.abs(c.pv01)));
  for (const c of cells) {
    c.intensity = maxAbs ? Math.abs(c.pv01) / maxAbs : 0;
    c.large = c.trades.length > 0 && Math.abs(c.pv01) >= limit;
  }
  const totals = Object.fromEntries(currencies.map((ccy) => [ccy, cells.filter((c) => c.currency === ccy).reduce((s, c) => s + c.pv01, 0)]));
  return { currencies, cells, maxAbs, totals };
}
