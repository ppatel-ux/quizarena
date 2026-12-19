import { Service, computed, signal } from '@angular/core';

@Service()
export class LoadingService {
  private readonly activeRequestCount = signal(0);
  readonly isLoading = computed(() => this.activeRequestCount() > 0);

  increment(): void {
    this.activeRequestCount.update((count) => count + 1);
  }

  decrement(): void {
    this.activeRequestCount.update((count) => Math.max(0, count - 1));
  }
}
