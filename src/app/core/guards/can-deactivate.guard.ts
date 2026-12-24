import type { CanDeactivateFn } from '@angular/router';
import type { CanDeactivateAware } from '../models/routing.model';

export const canDeactivateGuard: CanDeactivateFn<CanDeactivateAware> =
  component => component?.canDeactivate() ?? true;
