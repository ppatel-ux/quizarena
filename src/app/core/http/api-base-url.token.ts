import { InjectionToken } from '@angular/core';

// This token is used to provide the base URL for the API endpoints in the application.
//  It allows for easy configuration and injection of the API base URL throughout the application, promoting modularity and maintainability.
// api base url comes from environment variables
export const API_BASE_URL = new InjectionToken<string>(
  'API_BASE_URL'
);