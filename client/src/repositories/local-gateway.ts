import type { DbState } from "@/types/domain";
import { getDb, useDbStore } from "@/stores/db-store";
import type { DataGateway, NamedCommand, Repository } from "./types";

/** Demo gateway: commands run as immer transactions against the browser snapshot. */
export const localGateway: DataGateway = {
  kind: "local",
  async execute<T>(command: NamedCommand<T>) {
    return useDbStore.getState().run(command.local);
  },
};

type RowOf<K extends keyof DbState> = DbState[K] extends Array<infer R> ? R : never;

export function localRepository<K extends keyof DbState>(key: K): Repository<RowOf<K> & { id: string }> {
  type Row = RowOf<K> & { id: string };
  const rows = () => getDb()[key] as unknown as Row[];
  return {
    async list() {
      return rows();
    },
    async get(id: string) {
      return rows().find((r) => r.id === id);
    },
    async where(predicate) {
      return rows().filter(predicate);
    },
  };
}

export const repositories = {
  customers: localRepository("customers"),
  products: localRepository("products"),
  vehicles: localRepository("vehicles"),
  employees: localRepository("employees"),
  orders: localRepository("orders"),
  invoices: localRepository("invoices"),
  payments: localRepository("payments"),
  deliveries: localRepository("deliveries"),
  returns: localRepository("returns"),
  settlements: localRepository("settlements"),
  routes: localRepository("routes"),
  routeStops: localRepository("routeStops"),
  visits: localRepository("visits"),
  batches: localRepository("batches"),
  balances: localRepository("balances"),
  movements: localRepository("movements"),
  warehouses: localRepository("warehouses"),
};
