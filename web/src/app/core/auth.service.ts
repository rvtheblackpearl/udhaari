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

  login(email: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/login`, { email, password })
      .pipe(tap((res) => this.store(res)));
  }

  register(name: string, email: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/register`, { name, email, password })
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

  updateProfile(name: string, email: string): Observable<DataResponse<User>> {
    return this.http.put<DataResponse<User>>(`${environment.apiUrl}/auth/me`, { name, email }).pipe(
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
