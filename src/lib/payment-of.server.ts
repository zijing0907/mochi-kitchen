import { supabaseAdmin } from "@/integrations/supabase/client.server";

const COLUMNS = "id, cashier_name, method, reference, settled_at" as const;
const failed = (error: unknown): never => {
  console.error("Looking for the payment failed", error);
  throw new Error("Could not load the payment");
};

/**
 * The payment at the counter that an order was paid with, if there is one. The amount is that of the order, or of
 * the bill it is on: others at the table can have been paid for at the same time.
 */
export async function paymentOf(order: { id: string; dining_session_id: string | null }) {
  if (order.dining_session_id) {
    const { data, error } = await supabaseAdmin
      .from("counter_payment_bills")
      .select(`amount_sen, counter_payments!inner(${COLUMNS})`)
      .eq("session_id", order.dining_session_id)
      // It can have had other payments, which came to nothing.
      .eq("counter_payments.state", "paid")
      .maybeSingle();
    if (error) return failed(error);
    return data && { ...data.counter_payments, amount_sen: data.amount_sen };
  }
  const { data, error } = await supabaseAdmin
    .from("counter_payments")
    .select(`${COLUMNS}, amount_sen`)
    .eq("order_id", order.id)
    .eq("state", "paid")
    .maybeSingle();
  return error ? failed(error) : data;
}
