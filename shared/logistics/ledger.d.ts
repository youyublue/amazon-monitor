import type { LogisticsBook } from './types.ts';

export function today(): string;
export function validate(book: unknown, day: string): asserts book is LogisticsBook;
