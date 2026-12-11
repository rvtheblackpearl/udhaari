import { SplitType } from './models';

/**
 * Same maths as the server (actions.BuildSplits): who owes what for one expense.
 * Leftover paise go one by one to the first people, so the parts always add up.
 * Returns owed paise per member id, or an error message.
 */
export function computeOwed(
  type: SplitType,
  amount: number,
  parts: { member_id: number; value: number }[],
): { owed: Map<number, number>; error: string } {
  const owed = new Map<number, number>();
  const used = parts.filter((p) => p.value > 0);
  if (!amount || amount <= 0) return { owed, error: '' };
  if (used.length === 0) return { owed, error: 'Pick at least one person to split with.' };

  const spread = (weights: { member_id: number; value: number }[]) => {
    const total = weights.reduce((s, p) => s + p.value, 0);
    let given = 0;
    for (const p of weights) {
      const share = Math.floor((amount * p.value) / total);
      owed.set(p.member_id, share);
      given += share;
    }
    for (let i = 0; given < amount; i = (i + 1) % weights.length) {
      owed.set(weights[i].member_id, (owed.get(weights[i].member_id) ?? 0) + 1);
      given++;
    }
  };

  switch (type) {
    case 'equal':
      spread(used.map((p) => ({ member_id: p.member_id, value: 1 })));
      return { owed, error: '' };
    case 'shares':
      spread(used);
      return { owed, error: '' };
    case 'percent': {
      const sum = used.reduce((s, p) => s + p.value, 0);
      if (sum !== 10000) return { owed, error: `The percentages add up to ${trim(sum / 100)}%, not 100%.` };
      spread(used);
      return { owed, error: '' };
    }
    case 'exact': {
      const sum = used.reduce((s, p) => s + p.value, 0);
      for (const p of used) owed.set(p.member_id, p.value);
      if (sum !== amount) return { owed, error: `The amounts add up to ${rupees(sum)}, not ${rupees(amount)}.` };
      return { owed, error: '' };
    }
  }
}

function trim(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function rupees(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** Fewest payments that settle everyone (same as the server's simplify). */
export function simplifyDebts(net: Map<number, number>): { from: number; to: number; amount: number }[] {
  const order = (a: [number, number], b: [number, number]) => b[1] - a[1] || a[0] - b[0];
  const creditors = [...net].filter(([, n]) => n > 0).sort(order);
  const debtors = [...net].filter(([, n]) => n < 0).map(([id, n]) => [id, -n] as [number, number]).sort(order);
  const out: { from: number; to: number; amount: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i][1], creditors[j][1]);
    out.push({ from: debtors[i][0], to: creditors[j][0], amount: pay });
    debtors[i][1] -= pay;
    creditors[j][1] -= pay;
    if (debtors[i][1] === 0) i++;
    if (creditors[j][1] === 0) j++;
  }
  return out;
}
