import type { UrlTree } from '@angular/router';
import type { Observable } from 'rxjs';

export interface CanDeactivateAware {
  canDeactivate():
    | boolean
    | UrlTree
    | Promise<boolean | UrlTree>
    | Observable<boolean | UrlTree>;
}

export interface RoleNavigationItem {
  readonly label: string;
  readonly path: string;
}
