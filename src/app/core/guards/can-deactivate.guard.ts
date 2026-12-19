import { Observable } from 'rxjs';
import {
  CanDeactivateFn,
  UrlTree
} from '@angular/router';

// 	Future protection against leaving unsaved work
export interface CanDeactivateAware {
  canDeactivate():
    | boolean
    | UrlTree
    | Promise<boolean | UrlTree>
    | Observable<boolean | UrlTree>;
}

export const canDeactivateGuard: CanDeactivateFn<CanDeactivateAware> =
  component => component.canDeactivate();
