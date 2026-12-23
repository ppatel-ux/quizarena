import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, Observable, mergeAll, tap, catchError, EMPTY, finalize } from 'rxjs';

// Each page owns its requests. Leaving the page cancels all pending work.
export class PageRequests {
  private readonly requests = new Subject<Observable<unknown>>();

  constructor() {
    this.requests.pipe(mergeAll(), takeUntilDestroyed()).subscribe();
  }

  run<T>(
    source: Observable<T>,
    handlers: {
      next?: (value: T) => void;
      error?: (error: unknown) => void;
      finalize?: () => void;
    } = {},
  ): void {
    this.requests.next(
      source.pipe(
        tap((value) => handlers.next?.(value)),
        catchError((error) => {
          if (handlers.error) handlers.error(error);
          else console.error(error);
          return EMPTY;
        }),
        finalize(() => handlers.finalize?.()),
      ),
    );
  }
}
