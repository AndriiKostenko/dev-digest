const DAY_MS = 24 * 60 * 60 * 1000;

export type DeadlineStatus = 'overdue' | 'due-today' | 'upcoming';

export function deadlineStatus(dueAt: Date): DeadlineStatus {
  const diff = dueAt.getTime() - Date.now();
  if (diff < 0) return 'overdue';
  if (diff < DAY_MS) return 'due-today';
  return 'upcoming';
}
