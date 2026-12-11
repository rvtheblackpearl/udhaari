import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

/** Adds `Authorization: Bearer <token>` to API calls and logs out on 401. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();
  const isApi = req.url.startsWith(environment.apiUrl);

  const request =
    isApi && token
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
      : isApi
        ? req.clone({ setHeaders: { Accept: 'application/json' } })
        : req;

  return next(request).pipe(
    catchError((err: unknown) => {
      const isAuthCall = /\/auth\/(login|register)$/.test(req.url);
      if (err instanceof HttpErrorResponse && err.status === 401 && isApi && !isAuthCall) {
        auth.clear();
        router.navigateByUrl('/login');
      }
      // The account's email isn't confirmed (e.g. it was changed on another device).
      if (err instanceof HttpErrorResponse && err.status === 403 && isApi && /not verified/i.test(err.error?.message ?? '')) {
        const user = auth.user();
        if (user) auth.setUser({ ...user, email_verified_at: null });
        router.navigateByUrl('/verify');
      }
      return throwError(() => err);
    }),
  );
};
