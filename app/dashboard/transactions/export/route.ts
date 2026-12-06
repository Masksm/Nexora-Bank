import { createClient } from "@/lib/supabase/server";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

function csvCell(value: string | number | boolean | null | undefined) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"','""')}"`;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const [{ data: accounts, error: accountError }, { data: profile }] = await Promise.all([
    supabase.from("bank_accounts").select("id,account_number,currency,status,account_type").eq("user_id", user.id).eq("is_internal", false),
    supabase.from("profiles").select("dashboard_account_id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (accountError) return new Response("Unable to load accounts", { status: 500 });

  const available = accounts ?? [];
  const checking = available.filter(account => account.account_type === "checking");
  const primary = checking.find(account => account.id === profile?.dashboard_account_id)
    ?? checking.find(account => account.status === "active")
    ?? checking[0]
    ?? available.find(account => account.status === "active")
    ?? available[0]
    ?? null;
  const currentCurrency = String(primary?.currency || "USD").trim().toUpperCase();
  if (!primary) {
    return new Response("Date,Account Number,Description,Reference,Type,Status,Amount,Currency\n", {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="nexora-statement.csv"', "Cache-Control": "no-store" },
    });
  }

  const { data: currencyHistory, error: historyError } = await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.id });
  if (historyError) return new Response("Unable to load account currency history", { status: 500 });

  const { data: entries, error: entryError } = await supabase.from("ledger_entries")
    .select("transaction_id,account_id,amount_minor,currency,created_at")
    .eq("account_id", primary.id).order("created_at", { ascending: false }).limit(5000);
  if (entryError) return new Response("Unable to load ledger entries", { status: 500 });

  const transactionIds = [...new Set((entries ?? []).map(entry => entry.transaction_id))];
  const { data: transactions, error: transactionError } = transactionIds.length
    ? await supabase.from("ledger_transactions")
        .select("id,reference,transaction_type,status,description,metadata,created_at")
        .in("id", transactionIds)
    : { data: [], error: null };
  if (transactionError) return new Response("Unable to load transactions", { status: 500 });

  const { data: hiddenHistoryRows, error: hiddenHistoryError } = await supabase
    .from("account_history_hidden_transactions").select("transaction_id").eq("account_id", primary.id);
  if (hiddenHistoryError) return new Response("Unable to load account history visibility", { status: 500 });
  const hiddenHistoryIds = new Set((hiddenHistoryRows ?? []).map(row => row.transaction_id));
  const txMap = new Map((transactions ?? []).map(transaction => [transaction.id, transaction]));
  const rows = [
    ["Date","Account Number","Description","Reference","Type","Status","Amount","Currency"],
    ...(entries ?? []).flatMap(entry => {
      const transaction = txMap.get(entry.transaction_id);
      if (!transaction || hiddenHistoryIds.has(transaction.id) || transaction.status !== "posted" || isNonCustomerActivity(transaction.transaction_type)) return [];
      const converted = convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []);
      if (converted.currency !== currentCurrency) return [];
      const metadata = transaction.metadata as { review_required?: boolean } | null;
      return [[
        new Date(transaction.created_at).toISOString(),
        primary.account_number,
        transaction.description || transaction.transaction_type,
        transaction.reference,
        transaction.transaction_type,
        metadata?.review_required ? "under_review" : transaction.status,
        (converted.amount_minor / 100).toFixed(2),
        currentCurrency,
      ]];
    }),
  ];
  const body = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const date = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nexora-activity-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
