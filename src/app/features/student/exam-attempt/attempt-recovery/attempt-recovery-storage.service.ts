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

  private databasePromise: Promise<IDBDatabase> | null = null;
  private operationQueue: Promise<void> = Promise.resolve();
  private readonly latestOperationByKey = new Map<string, number>();
  private readonly highestRevisionByKey = new Map<string, number>();
  private operationSequence = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      void this.operationQueue.finally(() => {
        const databasePromise = this.databasePromise;
        this.databasePromise = null;
        void databasePromise?.then((database) => database.close()).catch(() => undefined);
      });
    });
  }

  read(userId: number, attemptId: number): Promise<AttemptRecoveryRecord | null> {
    return this.enqueue(async () => {
      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction
        .objectStore(STORE_NAME)
        .get([userId, attemptId]) as IDBRequest<unknown>;
      const result = await this.readRequest(request, transaction);
      if (result === undefined) {
        return null;
      }
      if (!isAttemptRecoveryRecord(result)) {
        throw new Error('Stored exam recovery data has an invalid record shape.');
      }
      const key = this.getKey(userId, attemptId);
      this.highestRevisionByKey.set(
        key,
        Math.max(this.highestRevisionByKey.get(key) ?? -1, result.revision),
      );
      return result;
    });
  }

  write(record: AttemptRecoveryRecord): Promise<void> {
    const key = this.getKey(record.userId, record.attemptId);
    if (record.revision <= (this.highestRevisionByKey.get(key) ?? -1)) {
      return Promise.resolve();
    }
    const operationId = ++this.operationSequence;
    this.latestOperationByKey.set(key, operationId);
    this.highestRevisionByKey.set(key, record.revision);

    return this.enqueue(async () => {
      if (this.latestOperationByKey.get(key) !== operationId) {
        return;
      }

      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const currentRequest = store.get([record.userId, record.attemptId]) as IDBRequest<unknown>;
      currentRequest.onsuccess = () => {
        const current = currentRequest.result;
        if (
          this.latestOperationByKey.get(key) !== operationId ||
          (isAttemptRecoveryRecord(current) && current.revision > record.revision)
        ) {
          if (isAttemptRecoveryRecord(current)) {
            this.highestRevisionByKey.set(
              key,
              Math.max(this.highestRevisionByKey.get(key) ?? -1, current.revision),
            );
          }
          return;
        }
        store.put(record);
      };
      await this.transactionComplete(transaction);
    });
  }

  delete(userId: number, attemptId: number): Promise<number> {
    const key = this.getKey(userId, attemptId);
    const operationId = ++this.operationSequence;
    this.latestOperationByKey.set(key, operationId);
    const deletionRevision = (this.highestRevisionByKey.get(key) ?? -1) + 1;
    this.highestRevisionByKey.set(key, deletionRevision);

    return this.enqueue(async () => {
      if (this.latestOperationByKey.get(key) !== operationId) {
        return deletionRevision;
      }

      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete([userId, attemptId]);
      await this.transactionComplete(transaction);
      return deletionRevision;
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(operation);
    this.operationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) {
      return this.databasePromise;
    }

    const indexedDB = this.document.defaultView?.indexedDB;
    if (!indexedDB) {
      return Promise.reject(new Error('IndexedDB is unavailable in this browser context.'));
    }

    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false;
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: KEY_PATH });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          if (this.databasePromise === promise) {
            this.databasePromise = null;
          }
        };
        if (!settled) {
          settled = true;
          resolve(database);
        } else {
          database.close();
        }
      };
      request.onerror = () => {
        if (!settled) {
          settled = true;
          reject(request.error ?? new Error('Unable to open exam recovery storage.'));
        }
      };
      request.onblocked = () => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              'Exam recovery storage is blocked by another open tab. Close other QuizArena tabs and retry.',
            ),
          );
        }
      };
    });

    this.databasePromise = promise;
    promise.catch(() => {
      if (this.databasePromise === promise) {
        this.databasePromise = null;
      }
    });
    return promise;
  }

  private readRequest<T>(request: IDBRequest<T>, transaction: IDBTransaction): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      request.onsuccess = () => {
        this.transactionComplete(transaction)
          .then(() => resolve(request.result))
          .catch(reject);
      };
      request.onerror = () => reject(request.error ?? new Error('Unable to read recovery data.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Reading recovery data was aborted.'));
    });
  }

  private transactionComplete(transaction: IDBTransaction): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Exam recovery transaction failed.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Exam recovery transaction was aborted.'));
    });
  }

  private getKey(userId: number, attemptId: number): string {
    return `${userId}:${attemptId}`;
  }
}
