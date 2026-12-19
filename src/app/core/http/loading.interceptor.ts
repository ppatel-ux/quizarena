import {
  HttpContextToken,
  HttpInterceptorFn
} from '@angular/common/http';
import { inject } from '@angular/core';
import { defer, finalize } from 'rxjs';

import { LoadingService } from '../services/loading.service';

export const SKIP_GLOBAL_LOADING =
  new HttpContextToken<boolean>(() => false);

export const loadingInterceptor: HttpInterceptorFn = (request, next) => {
  const loading = inject(LoadingService);

  return defer(() => {
    if (request.context.get(SKIP_GLOBAL_LOADING)) {
      return next(request);
    }

    loading.increment();

    return defer(() => next(request)).pipe(
      finalize(() => loading.decrement())
    );
  });
};
