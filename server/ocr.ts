import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OcrLine, RawPage } from '../shared/types.ts';

const exec = promisify(execFile);
export async function recognize(imagePath: string, directory: string): Promise<OcrLine[]> {
  const binary = path.join(directory, 'bin/vision-ocr');
  if (!existsSync(binary)) {
    const source = fileURLToPath(new URL('../scripts/vision-ocr.swift', import.meta.url));
    await mkdir(path.dirname(binary), { recursive: true });
    await exec('/usr/bin/xcrun', ['swiftc', '-module-cache-path', path.join(directory, 'swift-cache'), source, '-o', binary], { timeout: 120000, maxBuffer: 1024 * 1024 });
  }
  const { stdout } = await exec(binary, [imagePath], { timeout: 90000, maxBuffer: 2 * 1024 * 1024 });
  return JSON.parse(stdout);
}
export function supplementFromOcr(original: RawPage, lines: OcrLine[]) {
  const raw = { ...original }; const sources: Record<string, 'dom' | 'ocr'> = {};
  const confident = lines.filter(l => l.confidence >= .9);
  const ratingLines = confident.filter(l => l.x > .35 && l.x < .8 && l.y > .15 && l.y < .75 && /^([0-5]\.\d)\s+.*\(([\d,.]+\s*[kKmM]?)\)/.test(l.text));
  if (ratingLines.length === 1) {
    const match = ratingLines[0].text.match(/^([0-5]\.\d)\s+.*\(([\d,.]+\s*[kKmM]?)\)/)!;
    if (!raw.ratingText) { raw.ratingText = `${match[1]} out of 5 stars`; sources.rating = 'ocr'; }
    if (!raw.countText) { raw.countText = `${match[2]} ratings`; sources.ratingsCount = 'ocr'; }
  }
  const right = confident.filter(l => l.x > .8 && l.y > .18 && l.y < .88);
  const regular = right.find(l => /^regular price$/i.test(l.text));
  const prime = right.some(l => /prime member price|exclusive prime price/i.test(l.text)) || Boolean(raw.memberPriceText);
  if (!raw.priceText) {
    const candidates = right.filter(l => /^\$\d[\d,]*\.\d{2}$/.test(l.text.trim()) && (regular ? l.y > regular.y && l.y < regular.y + .09 : !prime && l.y < .6));
    if (candidates.length === 1) { raw.priceText = candidates[0].text.trim(); raw.priceBasis = regular ? 'regular' : 'display'; sources.price = 'ocr'; }
  }
  const offerLines = confident.filter(l => l.x > .42 && l.y > .16 && l.y < .9);
  const addOffer = (field: 'dealTexts' | 'couponTexts' | 'codeTexts' | 'checkoutTexts', text: string) => {
    const values = raw[field] || [];
    const checkoutAmount = (value: string) => (value.match(/^[•/\s]*Save\s+(\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout\b/i)?.[1]
      || value.match(/^[•/\s]*(?:Spare|Sparen Sie)\s+(\d+(?:[.,]\d+)?\s*%|\d+(?:[.,]\d{1,2})?\s*€)\s+an der Kasse\b/i)?.[1])?.replace(/\s+/g, '').toLowerCase();
    const amount = field === 'checkoutTexts' ? checkoutAmount(text) : null;
    if (amount && values.some(value => checkoutAmount(value) === amount)) return;
    if (!values.some(value => value.toLowerCase().includes(text.toLowerCase()))) {
      raw[field] = [...values, text];
      sources.activity = 'ocr';
    }
  };
  for (const line of offerLines) {
    const offer = line.text.trim();
    if (line.x > .78 && /\bprime member price\b/i.test(offer)) addOffer('dealTexts', 'Prime Member Price');
    else if (/\b(?:best deal|7[- ]day deal|lightning deal|limited time deal)\b/i.test(offer)) addOffer('dealTexts', offer);
    else if (/\b(?:coupon|gutschein)\b/i.test(offer)) addOffer('couponTexts', offer);
    else if (/^[•/\s]*(?:Save\s+(?:\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout(?:\s+Terms|\s+Shop items\s*[>›»]?)?|(?:Spare|Sparen Sie)\s+(?:\d+(?:[.,]\d+)?\s*%|\d+(?:[.,]\d{1,2})?\s*€)\s+an der Kasse(?:\s+Bedingungen)?)$/i.test(offer)) addOffer('checkoutTexts', offer);
    else if (/\b(?:promo(?:tion)?|claim|discount)\s+code\b|\b(?:with|use|apply|enter)\s+(?:the\s+)?(?:promo(?:tion)?\s+)?code\b|优惠码|折扣码|Aktionscode|Gutscheincode/i.test(offer)) addOffer('codeTexts', offer);
  }
  return { raw, sources };
}
