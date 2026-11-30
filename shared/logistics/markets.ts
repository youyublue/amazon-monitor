import type { Market } from '../types.ts';

interface WarehousePolicy {
  regions: Record<string, string>;
  days: number | null;
  seaDays: number | null;
  states?: Record<string, string>;
}

const local: WarehousePolicy = { regions: { local: '站点仓' }, days: null, seaDays: null };
const policies: Record<Market, WarehousePolicy> = {
  US: { regions: { west: '美西', central: '美中', east: '美东' }, days: 30, seaDays: 25, states: {
    west: 'AK AZ CA CO HI ID MT NV NM OR UT WA WY',
    central: 'AR IL IN IA KS KY LA MI MN MS MO NE ND OH OK SD TN TX WI',
    east: 'AL CT DC DE FL GA MA MD ME NC NH NJ NY PA RI SC VA VT WV',
  } },
  DE: local,
  JP: local,
  MX: local,
};

export const warehousePolicy = (market: Market = 'US') => policies[market];

export function shipmentRegion(market: Market, state: string) {
  const { regions, states } = warehousePolicy(market);
  if (!states) return Object.keys(regions)[0];
  return Object.entries(states).find(([, values]) => values.split(' ').includes(state))?.[0] ?? 'unknown';
}
