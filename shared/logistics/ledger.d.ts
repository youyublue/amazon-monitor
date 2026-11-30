import type { LogisticsBook } from './types.ts';
import type { Market } from '../types.ts';

export function today(): string;
export function addDays(date: string, days: number): string;
export function validate(book: unknown, day: string, market?: Market): asserts book is LogisticsBook;
