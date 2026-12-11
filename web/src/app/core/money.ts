const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const fraction = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });

/** 150000 -> "₹1,500", 150050 -> "₹1,500.50" (always positive; sign is shown with words/colours). */
export function formatPaise(paise: number): string {
  const abs = Math.abs(paise);
  return (abs % 100 === 0 ? whole : fraction).format(abs / 100);
}

/** "1500.50" -> 150050. Returns NaN for invalid input. */
export function rupeesToPaise(value: string | number): number {
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export function todayISO(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** Whole days from `isoDate` until today (positive = in the past). */
export function daysSince(isoDate: string): number {
  const then = new Date(isoDate + 'T00:00:00');
  const now = new Date(todayISO() + 'T00:00:00');
  return Math.round((now.getTime() - then.getTime()) / 86400000);
}

export function formatDate(isoDate: string): string {
  return new Date(isoDate.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Builds a wa.me link with a friendly reminder. Indian 10-digit numbers get +91. */
export function whatsappLink(phone: string | null, name: string, balancePaise: number): string {
  const text =
    balancePaise > 0
      ? `Hi ${name} 🙂 Just a friendly reminder that ${formatPaise(balancePaise)} is still pending. Please send it when you can. - via Udhaari`
      : `Hi ${name} 🙂 I owe you ${formatPaise(balancePaise)}, I'll send it soon. - via Udhaari`;
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

/** upi://pay link that opens GPay/PhonePe/Paytm with the amount filled in. */
export function upiLink(upiId: string, name: string, paise: number, note: string): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
    am: (Math.abs(paise) / 100).toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 50),
  });
  // Some UPI apps don't decode %40, so keep the @ in the payee address as is.
  return `upi://pay?${params.toString().replace('%40', '@')}`;
}

/** Loose check for name@bank, matching the server. */
export function isUpiId(value: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{1,40}@[a-z][a-z0-9]{1,20}$/.test(value.trim().toLowerCase());
}
