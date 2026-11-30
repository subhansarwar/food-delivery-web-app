"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Package, Search, ShoppingCart, Truck, Users } from "lucide-react";
import { CommandDialog, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { useDbState } from "@/hooks/use-app";
import { ALL_ITEMS } from "./nav";

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const db = useDbState();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return null;
    const m = (s: string) => s.toLowerCase().includes(q);
    return {
      customers: db.customers.filter((c) => m(`${c.businessName} ${c.code} ${c.phone} ${c.contactPerson}`)).slice(0, 6),
      products: db.products.filter((p) => m(`${p.name} ${p.sku} ${p.barcode}`)).slice(0, 6),
      orders: db.orders.filter((o) => m(o.orderNumber)).slice(0, 5),
      invoices: db.invoices.filter((i) => m(i.invoiceNumber)).slice(0, 5),
      vehicles: db.vehicles.filter((v) => m(`${v.name} ${v.registrationNumber}`)).slice(0, 4),
    };
  }, [db, query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <>
      <Button variant="outline" className="h-8 w-full max-w-xs justify-start gap-2 text-muted-foreground sm:w-64" onClick={() => setOpen(true)}>
        <Search className="size-3.5" />
        <span className="flex-1 text-left text-xs">Search customers, orders…</span>
        <kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Search records and pages" className="sm:max-w-xl">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Type a customer, product, order or invoice…" value={query} onValueChange={setQuery} />
          <CommandList className="max-h-96">
            <CommandEmpty>No results.</CommandEmpty>
            {!results && (
              <CommandGroup heading="Pages">
                {ALL_ITEMS.map((i) => (
                  <CommandItem key={i.href} value={i.href} onSelect={() => go(i.href)}>
                    <i.icon /> {i.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results && (
              <>
                {results.customers.length > 0 && (
                  <CommandGroup heading="Customers">
                    {results.customers.map((c) => (
                      <CommandItem key={c.id} value={c.id} onSelect={() => go(`/customers/${c.id}`)}>
                        <Users /> {c.businessName} <span className="ml-auto text-xs text-muted-foreground">{c.code}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {results.products.length > 0 && (
                  <CommandGroup heading="Products">
                    {results.products.map((p) => (
                      <CommandItem key={p.id} value={p.id} onSelect={() => go(`/products?q=${encodeURIComponent(p.sku)}`)}>
                        <Package /> {p.name} <span className="ml-auto text-xs text-muted-foreground">{p.sku}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {results.orders.length > 0 && (
                  <CommandGroup heading="Sales orders">
                    {results.orders.map((o) => (
                      <CommandItem key={o.id} value={o.id} onSelect={() => go(`/sales/orders/${o.id}`)}>
                        <ShoppingCart /> {o.orderNumber}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {results.invoices.length > 0 && (
                  <CommandGroup heading="Invoices">
                    {results.invoices.map((i) => (
                      <CommandItem key={i.id} value={i.id} onSelect={() => go(`/sales/invoices/${i.id}`)}>
                        <FileText /> {i.invoiceNumber}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {results.vehicles.length > 0 && (
                  <CommandGroup heading="Vehicles">
                    {results.vehicles.map((v) => (
                      <CommandItem key={v.id} value={v.id} onSelect={() => go(`/fleet/${v.id}`)}>
                        <Truck /> {v.name} <span className="ml-auto text-xs text-muted-foreground">{v.registrationNumber}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
