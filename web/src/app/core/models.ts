// Shapes returned by the Udhaari API (see API.md for the full contract).
// All money is stored and sent as integer paise (₹1 = 100 paise).

export interface User {
  id: number;
  name: string;
  email: string;
  /** null until the email is confirmed with the 6-digit code. */
  email_verified_at: string | null;
  /** Optional UPI ID (name@bank) so group members can pay you. */
  upi_id?: string | null;
}

/** "Ask your ledger": a sentence plus the entries or people behind it. */
export interface AskAnswer {
  answer: string;
  intent: string;
  entries: Entry[];
  people: { id: number; name: string; balance_paise: number; detail: string }[];
  unmatched: string[];
  provider: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Contact {
  id: number;
  name: string;
  phone: string | null;
  note: string | null;
  /** > 0: you will GET this much from them. < 0: you will GIVE. */
  balance_paise: number;
  last_entry_at: string | null;
  created_at: string;
}

export type EntryType = 'gave' | 'got';

export interface Entry {
  id: number;
  contact_id: number;
  contact_name?: string;
  type: EntryType;
  amount_paise: number;
  entry_date: string; // YYYY-MM-DD
  due_date: string | null; // YYYY-MM-DD
  note: string | null;
  created_at: string;
}

export interface Dashboard {
  to_get_paise: number;
  to_give_paise: number;
  net_paise: number;
  contacts_count: number;
  recent: Entry[];
}

export interface ContactInput {
  name: string;
  phone: string | null;
  note: string | null;
}

export interface EntryInput {
  contact_id: number;
  type: EntryType;
  amount_paise: number;
  entry_date: string;
  due_date: string | null;
  note: string | null;
}

export interface DataResponse<T> {
  data: T;
}

export interface ValidationError {
  message: string;
  errors?: Record<string, string[]>;
}

// ---- Smart import ----

export interface ContactSummary {
  id: number;
  name: string;
}

/** One row the LLM found, already checked and cleaned by the server. Nothing is saved yet. */
export interface ImportPreviewRow {
  name: string;
  contact_id: number | null;
  suggested_contact_id: number | null;
  candidates: ContactSummary[];
  type: EntryType;
  amount_paise: number;
  entry_date: string;
  due_date: string | null;
  note: string | null;
  confidence: 'high' | 'medium' | 'low';
  problems: string[];
}

export interface ImportPreview {
  rows: ImportPreviewRow[];
  ignored: string[];
  provider: string;
}

/** A confirmed row: exactly one of contact_id / new_contact_name is set. */
export interface ImportRowInput {
  contact_id: number | null;
  new_contact_name: string | null;
  type: EntryType;
  amount_paise: number;
  entry_date: string;
  due_date: string | null;
  note: string | null;
}

export interface ImportResult {
  entries_created: number;
  contacts_created: number;
}

// ---- Groups (Splitwise style) ----

export type SplitType = 'equal' | 'exact' | 'percent' | 'shares';

export interface GroupSummary {
  id: number;
  name: string;
  emoji: string | null;
  members_count: number;
  /** > 0: the group owes you. < 0: you owe. */
  my_net_paise: number;
  simplify_debts: boolean;
}

export interface GroupMember {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'member';
  /** false until they sign up with that email. */
  joined: boolean;
  is_me: boolean;
  net_paise: number;
  upi_id: string | null;
}

/** "from owes to amount". */
export interface Debt {
  from_member_id: number;
  to_member_id: number;
  amount_paise: number;
}

export interface GroupDetail {
  id: number;
  name: string;
  emoji: string | null;
  simplify_debts: boolean;
  my_member_id: number;
  my_role: 'owner' | 'member';
  members: GroupMember[];
  debts: Debt[];
  total_spent_paise: number;
  my_share_paise: number;
  my_net_paise: number;
}

export interface GroupSplit {
  member_id: number;
  paid_paise: number;
  owed_paise: number;
  share_value: number;
}

export interface GroupExpense {
  id: number;
  description: string;
  amount_paise: number;
  expense_date: string;
  note: string | null;
  split_type: SplitType;
  created_at: string;
  splits: GroupSplit[];
}

export interface GroupSettlement {
  id: number;
  from_member_id: number;
  to_member_id: number;
  amount_paise: number;
  settled_on: string;
  note: string | null;
  created_at: string;
}

export interface GroupActivity {
  id: number;
  kind: string;
  subject_id: number | null;
  summary: string;
  created_at: string;
  can_undo: boolean;
}

export interface ExpenseInput {
  description: string;
  amount_paise: number;
  expense_date: string;
  note: string | null;
  split_type: SplitType;
  payers: { member_id: number; paid_paise: number }[];
  /** equal: 1/0 · exact: paise · percent: basis points (12.5% = 1250) · shares: units. */
  splits: { member_id: number; value: number }[];
}

export interface SettlementInput {
  from_member_id: number;
  to_member_id: number;
  amount_paise: number;
  settled_on: string;
  note: string | null;
}
