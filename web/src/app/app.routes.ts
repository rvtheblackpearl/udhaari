import { Routes } from '@angular/router';
import { authGuard, guestGuard, unverifiedGuard } from './core/guards';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Login · Udhaari',
    loadComponent: () => import('./pages/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'Register · Udhaari',
    loadComponent: () => import('./pages/auth/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'verify',
    canActivate: [unverifiedGuard],
    title: 'Confirm your email · Udhaari',
    loadComponent: () => import('./pages/auth/verify.page').then((m) => m.VerifyPage),
  },
  {
    path: 'forgot',
    canActivate: [guestGuard],
    title: 'Forgot password · Udhaari',
    loadComponent: () => import('./pages/auth/forgot.page').then((m) => m.ForgotPage),
  },
  {
    path: 'reset',
    canActivate: [guestGuard],
    title: 'Reset password · Udhaari',
    loadComponent: () => import('./pages/auth/reset.page').then((m) => m.ResetPage),
  },
  {
    path: 'privacy',
    title: 'Privacy · Udhaari',
    loadComponent: () => import('./pages/privacy/privacy.page').then((m) => m.PrivacyPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/shell/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        title: 'Udhaari',
        loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'people',
        title: 'People · Udhaari',
        loadComponent: () => import('./pages/people/people.page').then((m) => m.PeoplePage),
      },
      {
        path: 'groups',
        title: 'Groups · Udhaari',
        loadComponent: () => import('./pages/groups/groups.page').then((m) => m.GroupsPage),
      },
      {
        path: 'groups/:id',
        title: 'Group · Udhaari',
        loadComponent: () => import('./pages/groups/group.page').then((m) => m.GroupPage),
      },
      {
        path: 'ask',
        title: 'Ask your ledger · Udhaari',
        loadComponent: () => import('./pages/ask/ask.page').then((m) => m.AskPage),
      },
      {
        path: 'import',
        title: 'Smart import · Udhaari',
        loadComponent: () => import('./pages/import/import.page').then((m) => m.ImportPage),
      },
      {
        path: 'settings',
        title: 'Settings · Udhaari',
        loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'settings/profile',
        title: 'Profile · Udhaari',
        loadComponent: () => import('./pages/settings/profile.page').then((m) => m.ProfilePage),
      },
      {
        path: 'settings/appearance',
        title: 'Appearance · Udhaari',
        loadComponent: () => import('./pages/settings/appearance.page').then((m) => m.AppearancePage),
      },
      {
        path: 'settings/account',
        title: 'Account & security · Udhaari',
        loadComponent: () => import('./pages/settings/account.page').then((m) => m.AccountPage),
      },
      {
        path: 'people/:id',
        title: 'Ledger · Udhaari',
        loadComponent: () => import('./pages/ledger/ledger.page').then((m) => m.LedgerPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
