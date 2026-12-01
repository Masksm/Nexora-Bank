export type AccountCurrencyHistoryStep = {
  from_currency: string;
  to_currency: string;
  exchange_rate: number | string;
  created_at: string;
};

export type ConvertedAccountAmount = {
  amount_minor: number;
  currency: string;
};

/**
 * Re-expresses a historical ledger amount in the account's current currency.
 * Each saved currency-switch rate is applied only to entries created before
 * that switch, preserving the value shown at the time the customer changed
 * their account currency.
 */
export function convertAccountAmountToCurrentCurrency(
  amountMinor: number,
  entryCurrency: string,
  entryCreatedAt: string,
  history: AccountCurrencyHistoryStep[],
): ConvertedAccountAmount {
  let amount = Number(amountMinor);
  let currency = String(entryCurrency || "").trim().toUpperCase();
  const createdAt = new Date(entryCreatedAt).getTime();

  if (!Number.isFinite(amount) || !currency || !Number.isFinite(createdAt)) {
    return { amount_minor: amount, currency };
  }

  const steps = [...history].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  for (const step of steps) {
    const switchedAt = new Date(step.created_at).getTime();
    const from = String(step.from_currency || "").trim().toUpperCase();
    const to = String(step.to_currency || "").trim().toUpperCase();
    const rate = Number(step.exchange_rate);

    if (switchedAt <= createdAt || currency !== from || !to || !Number.isFinite(rate) || rate <= 0) {
      continue;
    }

    amount = Math.sign(amount) * Math.floor(Math.abs(amount) * rate + 0.5);
    currency = to;
  }

  return { amount_minor: amount, currency };
}

export function isNonCustomerActivity(transactionType: string): boolean {
  return ["currency_conversion", "account_consolidation"].includes(
    String(transactionType || "").trim().toLowerCase(),
  );
}
