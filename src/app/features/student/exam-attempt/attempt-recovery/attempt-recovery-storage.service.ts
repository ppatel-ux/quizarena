import {
  Subject,
  Observable,
  concatAll,
  finalize,
  AsyncSubject,
  defer,
  concatMap,
  tap,
  catchError,
  EMPTY,
  map,
  of,
} from 'rxjs';

import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';

import {
  AttemptRecoveryRecord,
  isAttemptRecoveryRecord,
} from '../../../../core/models/attempt-recovery.model';

const DATABASE_NAME = 'quizarena';
const DATABASE_VERSION = 1;
const STORE_NAME = 'attempt-recovery';
const KEY_PATH = ['userId', 'attemptId'];

@Service()
export class AttemptRecoveryStorageService {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private database?: IDBDatabase;
  private readonly operations = new Subject<Observable<unknown>>();
  // A newer edit can replace an older save that is still waiting in the queue.
  private readonly latestRevision = new Map<string, number>();

  constructor() {
    // Finish pending writes, including the final snapshot queued during page teardown.
    this.operations
      .pipe(
        concatAll(),
        finalize(() => this.database?.close()),
      )
      .subscribe();
    this.destroyRef.onDestroy(() => queueMicrotask(() => this.operations.complete()));
  }

  // Run one transaction at a time. Each caller receives only its own result.
  private enqueue<T>(operation: (database: IDBDatabase) => Observable<T>): Observable<T> {
    const result = new AsyncSubject<T>();
    this.operations.next(
      defer(() => this.openDatabase()).pipe(
        concatMap(operation),
        tap(result),
        catchError(() => EMPTY),
      ),
    );
    return result.asObservable();
  }

  read(userId: number, attemptId: number): Observable<AttemptRecoveryRecord | null> {
    return this.enqueue((database) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction
        .objectStore(STORE_NAME)
        .get([userId, attemptId]) as IDBRequest<unknown>;
      return this.transactionComplete(transaction).pipe(
        map(() => {
          const result = request.result;
          if (result === undefined) {
            return null;
          }
          if (!isAttemptRecoveryRecord(result) || !Number.isSafeInteger(result.revision)) {
            throw new Error('Stored exam recovery data has an invalid record shape.');
          }
          const key = this.getKey(userId, attemptId);
          this.latestRevision.set(
            key,
            Math.max(this.latestRevision.get(key) ?? -1, result.revision),
          );
          return result;
        }),
      );
    });
  }

  write(record: AttemptRecoveryRecord): Observable<void> {
    const key = this.getKey(record.userId, record.attemptId);
    if (record.revision <= (this.latestRevision.get(key) ?? -1)) {
      return of(undefined);
    }
    this.latestRevision.set(key, record.revision);

    return this.enqueue((database) => {
      if (this.latestRevision.get(key) !== record.revision) {
        return of(undefined);
      }

      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const currentRequest = store.get([record.userId, record.attemptId]) as IDBRequest<unknown>;
      currentRequest.onsuccess = () => {
        const current = currentRequest.result;
        if (this.latestRevision.get(key) !== record.revision) return;
        // Another tab may have already stored a more recent answer.
        if (isAttemptRecoveryRecord(current) && current.revision > record.revision) {
          this.latestRevision.set(key, current.revision);
          return;
        }
        store.put(record);
      };
      return this.transactionComplete(transaction);
    });
  }

  delete(userId: number, attemptId: number): Observable<void> {
    const key = this.getKey(userId, attemptId);
    const deletionRevision = (this.latestRevision.get(key) ?? -1) + 1;
    this.latestRevision.set(key, deletionRevision);

    return this.enqueue((database) => {
      if (this.latestRevision.get(key) !== deletionRevision) {
        return of(undefined);
      }

      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete([userId, attemptId]);
      return this.transactionComplete(transaction);
    });
  }

  private openDatabase(): Observable<IDBDatabase> {
    if (this.database) return of(this.database);
    return new Observable((subscriber) => {
      const factory = this.document.defaultView?.indexedDB;
      if (!factory) throw new Error('IndexedDB is unavailable in this browser context.');
      const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME))
          db.createObjectStore(STORE_NAME, { keyPath: KEY_PATH });
      };
      request.onsuccess = () => {
        const db = request.result;
        if (subscriber.closed) {
          db.close();
          return;
        }
        this.database = db;
        db.onversionchange = () => {
          db.close();
          this.database = undefined;
        };
        subscriber.next(db);
        subscriber.complete();
      };
      request.onerror = () =>
        subscriber.error(request.error ?? new Error('Unable to open exam recovery storage.'));
      request.onblocked = () =>
        subscriber.error(
          new Error(
            'Exam recovery storage is blocked by another open tab. Close other QuizArena tabs and retry.',
          ),
        );
    });
  }

  private transactionComplete(transaction: IDBTransaction): Observable<void> {
    return new Observable((subscriber) => {
      transaction.oncomplete = () => {
        subscriber.next();
        subscriber.complete();
      };
      transaction.onabort = () =>
        subscriber.error(transaction.error ?? new Error('Exam recovery transaction was aborted.'));
      transaction.onerror = () =>
        subscriber.error(transaction.error ?? new Error('Exam recovery transaction failed.'));
    });
  }

  private getKey(userId: number, attemptId: number): string {
    return `${userId}:${attemptId}`;
  }
}
