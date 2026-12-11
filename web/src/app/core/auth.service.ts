import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthResponse, DataResponse, User } from './models';

const TOKEN_KEY = 'udhaari_token';
const USER_KEY = 'udhaari_user';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  readonly token = signal<string | null>(read<string>(TOKEN_KEY));
  readonly user = signal<User | null>(read<User>(USER_KEY));
  readonly isLoggedIn = computed(() => !!this.token());
  /** Accounts from before verification existed have no field cached yet; treat as unverified until /auth/me answers. */
  readonly isVerified = computed(() => !!this.user()?.email_verified_at);

  login(email: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/login`, { email, password, device_name: 'Web' })
      .pipe(tap((res) => this.store(res)));
  }

  register(name: string, email: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/register`, { name, email, password, device_name: 'Web' })
      .pipe(tap((res) => this.store(res)));
  }

  refreshMe(): void {
    if (!this.token()) return;
    this.http.get<DataResponse<User>>(`${environment.apiUrl}/auth/me`).subscribe({
      next: (res) => {
        this.user.set(res.data);
        localStorage.setItem(USER_KEY, JSON.stringify(res.data));
      },
    });
  }

  /** currentPassword is only needed (and only sent) when the email changes. */
  updateProfile(name: string, email: string, currentPassword = '', upiId?: string): Observable<DataResponse<User>> {
    const body: Record<string, string> = { name, email };
    if (currentPassword) body['current_password'] = currentPassword;
    if (upiId !== undefined) body['upi_id'] = upiId;
    return this.http.put<DataResponse<User>>(`${environment.apiUrl}/auth/me`, body).pipe(
      tap((res) => {
        this.user.set(res.data);
        localStorage.setItem(USER_KEY, JSON.stringify(res.data));
      }),
    );
  }

  changePassword(currentPassword: string, password: string): Observable<void> {
    return this.http.put<void>(`${environment.apiUrl}/auth/password`, {
      current_password: currentPassword,
      password,
    });
  }

  /** Emails a fresh 6-digit confirmation code. */
  /** ifNone: only send when there's no active code (used when the code screen opens). */
  sendCode(ifNone = false): Observable<void> {
    return this.http.post<void>(`${environment.apiUrl}/auth/email/code`, { if_none: ifNone });
  }

  verifyEmail(code: string): Observable<DataResponse<User>> {
    return this.http.post<DataResponse<User>>(`${environment.apiUrl}/auth/email/verify`, { code }).pipe(
      tap((res) => this.setUser(res.data)),
    );
  }

  /** Always succeeds (204), whether or not the email has an account. */
  forgotPassword(email: string): Observable<void> {
    return this.http.post<void>(`${environment.apiUrl}/auth/password/forgot`, { email });
  }

  /** Sets a new password with the emailed code and signs in (every other device is signed out). */
  resetPassword(email: string, code: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/password/reset`, { email, code, password, device_name: 'Web' })
      .pipe(tap((res) => this.store(res)));
  }

  /** Re-reads the signed-in user, e.g. to learn whether the email is confirmed. */
  me(): Observable<DataResponse<User>> {
    return this.http.get<DataResponse<User>>(`${environment.apiUrl}/auth/me`).pipe(tap((res) => this.setUser(res.data)));
  }

  setUser(user: User): void {
    this.user.set(user);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  /** Revokes every token of this user (all devices), then signs out here. */
  logoutEverywhere(): Observable<void> {
    return this.http.delete<void>(`${environment.apiUrl}/auth/tokens`).pipe(
      tap(() => {
        this.clear();
        this.router.navigateByUrl('/login');
      }),
    );
  }

  logout(): void {
    if (this.token()) {
      // Fire and forget: the token is revoked server side, we clear locally either way.
      this.http.post(`${environment.apiUrl}/auth/logout`, {}).subscribe({ error: () => {} });
    }
    this.clear();
    this.router.navigateByUrl('/login');
  }

  /** Called by the interceptor on 401: token expired or revoked. */
  clear(): void {
    this.token.set(null);
    this.user.set(null);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  private store(res: AuthResponse): void {
    this.token.set(res.token);
    this.user.set(res.user);
    localStorage.setItem(TOKEN_KEY, JSON.stringify(res.token));
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
  }
}
