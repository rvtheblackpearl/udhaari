// Same rule as the API's support/rules/email.go, so people see the problem before submitting.
// The server still checks everything; this is only for faster feedback.

const STRICT_EMAIL =
  /^[a-z0-9._%+'-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$/;

const COMMON_TYPOS: Record<string, string> = {
  'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com',
  'gmail.comm': 'gmail.com', 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmal.com': 'gmail.com',
  'yahoo.con': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.co.in.com': 'yahoo.co.in',
  'hotmail.con': 'hotmail.com', 'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com',
  'outlook.con': 'outlook.com', 'outlok.com': 'outlook.com', 'outllook.com': 'outlook.com',
  'icloud.con': 'icloud.com', 'iclod.com': 'icloud.com',
  'rediffmail.con': 'rediffmail.com', 'redifmail.com': 'rediffmail.com',
};

/** Trimmed, lower-cased email, the way the API stores it. */
export const normalizeEmail = (value: string): string => value.trim().toLowerCase();

/** '' when the email looks real, otherwise a message to show under the field. */
export function emailProblem(value: string): string {
  const email = normalizeEmail(value);
  if (!email) return 'Email is required.';
  if (email.length > 255 || !STRICT_EMAIL.test(email) || email.includes('..') || email.startsWith('.') || email.includes('.@')) {
    return 'Enter a valid email address, like name@example.com.';
  }
  const at = email.lastIndexOf('@');
  const fixed = COMMON_TYPOS[email.slice(at + 1)];
  return fixed ? `Check your email: did you mean ${email.slice(0, at + 1)}${fixed}?` : '';
}
