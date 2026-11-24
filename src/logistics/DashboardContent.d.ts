import type { ReactElement } from 'react';
import type { LogisticsBook, LogisticsSnapshot } from '../../shared/logistics/types.ts';

export function LogisticsDashboard(props: {
  initial: LogisticsSnapshot;
  canEdit: boolean;
  canExport: boolean;
  persist: (revision: number, book: LogisticsBook) => Promise<LogisticsSnapshot>;
}): ReactElement;
