import { HttpInterceptorFn } from '@angular/common/http';

/** Production builds swap the in-browser fake API for this pass-through (see angular.json). */
export const mockBackendInterceptor: HttpInterceptorFn = (req, next) => next(req);
