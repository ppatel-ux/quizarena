import { Observable, of, switchMap, timer } from 'rxjs';

// Browser timers cannot wait longer than about 25 days in one call.
export function waitUntil(timestamp: number): Observable<void> {
  const remaining = timestamp - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) return of(undefined);
  return timer(Math.min(remaining, 2_147_483_647)).pipe(switchMap(() => waitUntil(timestamp)));
}
