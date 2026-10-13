import type { Observation } from './types.ts';

export function availabilitySignal(observation: Observation): boolean | null {
  if (observation.status !== 'complete' && observation.status !== 'partial') return null;
  const text = observation.availability.trim();
  if (/\b(?:currently unavailable|temporarily out of stock|out of stock|not in stock)\b|(?:derzeit|momentan) nicht verf[üu]gbar|nicht auf lager|nicht lieferbar|現在お取り扱いできません|在庫切れ|no disponible|agotado/i.test(text)) return true;
  if (/\b(?:in stock|available now)\b|auf lager|lieferbar|在庫あり|^disponible\b|en existencia/i.test(text)) return false;
  // A visible offer price and offer region supersede an older stock-out signal.
  if (observation.priceCents !== null && observation.activity !== 'unknown') return false;
  return null;
}
