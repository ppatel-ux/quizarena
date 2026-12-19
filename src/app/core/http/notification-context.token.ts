import { HttpContextToken } from '@angular/common/http';

// by default, global notifications are enabled for all HTTP requests
// if true, global notifications will be skipped for the request
export const SKIP_GLOBAL_NOTIFICATIONS =
  new HttpContextToken<boolean>(() => false);
