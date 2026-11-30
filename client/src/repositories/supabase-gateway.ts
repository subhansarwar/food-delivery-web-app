import type { SupabaseClient } from "@supabase/supabase-js";
import type { DataGateway, NamedCommand } from "./types";

/**
 * PRODUCTION SKETCH — not used by the demo.
 *
 * Every business command is executed server-side by a Postgres function so
 * stock, invoice and payment changes commit atomically under row-level
 * security. The browser only ever holds the anon key + the user's session JWT;
 * service-role keys must never be shipped to the client.
 *
 * Example mapping (see supabase/migrations/0003_functions.sql):
 *   confirm_sales_order(p_order_id, p_payment)    → orders.confirmOrder
 *   transfer_stock(p_type, p_from, p_to, p_items) → inventory.transferStock
 *   record_payment(p_customer_id, p_invoice_id, …) → payments.recordPayment
 *   approve_product_return(p_return_id, …)        → returns.approveReturn
 *   approve_settlement(p_settlement_id, p_comment) → settlements.approveSettlement
 */
export function createSupabaseGateway(client: SupabaseClient): DataGateway {
  return {
    kind: "supabase",
    async execute<T>(command: NamedCommand<T>): Promise<T> {
      const { data, error } = await client.rpc(command.rpc, command.args ?? {});
      if (error) throw new Error(error.message);
      return data as T;
    },
  };
}
