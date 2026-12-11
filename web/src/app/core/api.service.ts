import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  AskAnswer,
  Contact,
  ContactInput,
  Dashboard,
  DataResponse,
  Entry,
  EntryInput,
  ExpenseInput,
  GroupActivity,
  GroupDetail,
  GroupExpense,
  GroupSettlement,
  GroupSummary,
  SettlementInput,
  ImportPreview,
  ImportResult,
  ImportRowInput,
  ValidationError,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private base = environment.apiUrl;

  dashboard(): Observable<Dashboard> {
    return this.http.get<DataResponse<Dashboard>>(`${this.base}/dashboard`).pipe(map((r) => r.data));
  }

  contacts(search = ''): Observable<Contact[]> {
    const params = search ? new HttpParams().set('search', search) : undefined;
    return this.http
      .get<DataResponse<Contact[]>>(`${this.base}/contacts`, { params })
      .pipe(map((r) => r.data));
  }

  contact(id: number): Observable<Contact> {
    return this.http.get<DataResponse<Contact>>(`${this.base}/contacts/${id}`).pipe(map((r) => r.data));
  }

  createContact(input: ContactInput): Observable<Contact> {
    return this.http.post<DataResponse<Contact>>(`${this.base}/contacts`, input).pipe(map((r) => r.data));
  }

  updateContact(id: number, input: ContactInput): Observable<Contact> {
    return this.http
      .put<DataResponse<Contact>>(`${this.base}/contacts/${id}`, input)
      .pipe(map((r) => r.data));
  }

  deleteContact(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/contacts/${id}`);
  }

  entries(contactId: number): Observable<Entry[]> {
    return this.http
      .get<DataResponse<Entry[]>>(`${this.base}/contacts/${contactId}/entries`)
      .pipe(map((r) => r.data));
  }

  createEntry(input: EntryInput): Observable<Entry> {
    return this.http.post<DataResponse<Entry>>(`${this.base}/entries`, input).pipe(map((r) => r.data));
  }

  updateEntry(id: number, input: EntryInput): Observable<Entry> {
    return this.http.put<DataResponse<Entry>>(`${this.base}/entries/${id}`, input).pipe(map((r) => r.data));
  }

  deleteEntry(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/entries/${id}`);
  }

  /** Sends pasted text to the server's LLM; returns rows to review. Saves nothing. */
  previewImport(text: string): Observable<ImportPreview> {
    return this.http
      .post<DataResponse<ImportPreview>>(`${this.base}/imports/preview`, { text })
      .pipe(map((r) => r.data));
  }

  /** "Ask your ledger": only the question goes to the AI; the numbers come from the server. */
  ask(question: string): Observable<AskAnswer> {
    return this.http.post<DataResponse<AskAnswer>>(`${this.base}/ask`, { question }).pipe(map((r) => r.data));
  }

  /** Sends a voice note to the server's speech-to-text provider. The audio is never stored. */
  transcribe(audio: Blob, filename: string): Observable<{ text: string; provider: string }> {
    const form = new FormData();
    form.append('audio', audio, filename);
    return this.http
      .post<DataResponse<{ text: string; provider: string }>>(`${this.base}/transcriptions`, form)
      .pipe(map((r) => r.data));
  }

  // ---- Groups ----

  groups(): Observable<GroupSummary[]> {
    return this.http.get<DataResponse<GroupSummary[]>>(`${this.base}/groups`).pipe(map((r) => r.data));
  }

  group(id: number): Observable<GroupDetail> {
    return this.http.get<DataResponse<GroupDetail>>(`${this.base}/groups/${id}`).pipe(map((r) => r.data));
  }

  createGroup(name: string, emoji: string | null, members: { email: string; name: string }[]): Observable<GroupDetail> {
    return this.http
      .post<DataResponse<GroupDetail>>(`${this.base}/groups`, { name, emoji, members })
      .pipe(map((r) => r.data));
  }

  updateGroup(id: number, input: { name: string; emoji: string | null; simplify_debts: boolean }): Observable<GroupDetail> {
    return this.http.put<DataResponse<GroupDetail>>(`${this.base}/groups/${id}`, input).pipe(map((r) => r.data));
  }

  deleteGroup(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/groups/${id}`);
  }

  addGroupMember(id: number, email: string, name: string): Observable<GroupDetail> {
    return this.http
      .post<DataResponse<GroupDetail>>(`${this.base}/groups/${id}/members`, { email, name })
      .pipe(map((r) => r.data));
  }

  removeGroupMember(id: number, memberId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/groups/${id}/members/${memberId}`);
  }

  groupExpenses(id: number): Observable<{ expenses: GroupExpense[]; settlements: GroupSettlement[] }> {
    return this.http
      .get<DataResponse<{ expenses: GroupExpense[]; settlements: GroupSettlement[] }>>(`${this.base}/groups/${id}/expenses`)
      .pipe(map((r) => r.data));
  }

  saveExpense(groupId: number, input: ExpenseInput, expenseId?: number): Observable<GroupExpense> {
    const url = `${this.base}/groups/${groupId}/expenses` + (expenseId ? `/${expenseId}` : '');
    const req = expenseId
      ? this.http.put<DataResponse<GroupExpense>>(url, input)
      : this.http.post<DataResponse<GroupExpense>>(url, input);
    return req.pipe(map((r) => r.data));
  }

  deleteExpense(groupId: number, expenseId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/groups/${groupId}/expenses/${expenseId}`);
  }

  restoreExpense(groupId: number, expenseId: number): Observable<GroupExpense> {
    return this.http
      .post<DataResponse<GroupExpense>>(`${this.base}/groups/${groupId}/expenses/${expenseId}/restore`, {})
      .pipe(map((r) => r.data));
  }

  settle(groupId: number, input: SettlementInput): Observable<GroupSettlement> {
    return this.http
      .post<DataResponse<GroupSettlement>>(`${this.base}/groups/${groupId}/settlements`, input)
      .pipe(map((r) => r.data));
  }

  deleteSettlement(groupId: number, id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/groups/${groupId}/settlements/${id}`);
  }

  groupActivity(id: number): Observable<GroupActivity[]> {
    return this.http.get<DataResponse<GroupActivity[]>>(`${this.base}/groups/${id}/activity`).pipe(map((r) => r.data));
  }

  importRows(rows: ImportRowInput[]): Observable<ImportResult> {
    return this.http.post<DataResponse<ImportResult>>(`${this.base}/imports`, { rows }).pipe(map((r) => r.data));
  }
}

/** Turns an API error into a user-facing message + per-field errors. */
export function parseError(err: unknown): { message: string; fields: Record<string, string> } {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return { message: 'Could not reach the server. Check your connection.', fields: {} };
    const body = err.error as ValidationError | null;
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(body?.errors ?? {})) fields[k] = v[0];
    return { message: body?.message || `Something went wrong (${err.status})`, fields };
  }
  return { message: 'Something went wrong', fields: {} };
}
