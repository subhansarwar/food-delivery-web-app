"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, Eye, MessageSquare, RefreshCw, Save, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Money, Panel } from "@/components/shared/misc";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useCan, useDbState, useLookups } from "@/hooks/use-app";
import { useCommand } from "@/hooks/use-command";
import { approveSettlement, commentSettlement, generateSettlement, rejectSettlement, startSettlementReview, submitSettlement, updateSettlementCounts } from "@/lib/domain/settlements";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { cn } from "@/lib/utils";

export function SettlementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const s = useDbState().settlements.find((x) => x.id === id);
  // Re-mount the editor whenever the stored record changes so inputs reflect it.
  return <SettlementDetail key={s ? `${s.id}:${s.updatedAt}` : "missing"} id={id} />;
}

function SettlementDetail({ id }: { id: string }) {
  const db = useDbState();
  const lk = useLookups();
  const can = useCan();
  const s = db.settlements.find((x) => x.id === id);
  const [cash, setCash] = useState(() => (s ? fromMinor(s.actualCash).toFixed(2) : ""));
  const [counts, setCounts] = useState<Record<string, number>>(() => Object.fromEntries((s?.stock ?? []).map((l) => [l.productId, l.countedClosing])));
  const [comment, setComment] = useState("");
  const [reject, setReject] = useState(false);
  const [approve, setApprove] = useState(false);

  const editable = !!s && (s.status === "draft" || s.status === "rejected") && can("settlements.submit");
  const dirty = !!s && (toMinor(Number(cash) || 0) !== s.actualCash || s.stock.some((l) => counts[l.productId] !== l.countedClosing));

  const save = useCommand((d, ctx) => updateSettlementCounts(d, ctx, id, { actualCash: toMinor(Number(cash) || 0), counted: counts }), { rpc: "update_settlement_counts", success: "Counts saved" });
  const recalc = useCommand((d, ctx) => generateSettlement(d, ctx, { vehicleId: s!.vehicleId, salesRepId: s!.salesRepId, date: s!.date }), { rpc: "generate_settlement", success: "Recalculated from latest records" });
  const submit = useCommand((d, ctx) => {
    if (dirty) updateSettlementCounts(d, ctx, id, { actualCash: toMinor(Number(cash) || 0), counted: counts });
    return submitSettlement(d, ctx, id);
  }, { rpc: "submit_settlement", success: "Submitted for review" });
  const review = useCommand((d, ctx) => startSettlementReview(d, ctx, id), { rpc: "start_settlement_review", success: "Review started" });
  const approveCmd = useCommand((d, ctx, c: string) => approveSettlement(d, ctx, id, c || undefined), { rpc: "approve_settlement", success: "Settlement approved — variances booked as adjustments", onSuccess: () => setApprove(false) });
  const rejectCmd = useCommand((d, ctx, c: string) => rejectSettlement(d, ctx, id, c), { rpc: "reject_settlement", success: "Settlement rejected and returned to the rep", onSuccess: () => setReject(false) });
  const commentCmd = useCommand((d, ctx, c: string) => commentSettlement(d, ctx, id, c), { rpc: "comment_settlement", success: "Comment added", onSuccess: () => setComment("") });

  const preview = useMemo(() => {
    if (!s) return { cashVar: 0, stockVar: 0 };
    return { cashVar: toMinor(Number(cash) || 0) - s.expectedCash, stockVar: s.stock.reduce((t, l) => t + Math.abs((counts[l.productId] ?? l.countedClosing) - l.expectedClosing), 0) };
  }, [s, cash, counts]);

  if (!s) return <EmptyState title="Settlement not found" action={<Button render={<Link href="/settlements" />}>Back</Button>} />;
  const approver = can("settlements.approve");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/settlements", label: "Settlements" }}
        title={s.number}
        badge={<StatusBadge status={s.status} />}
        description={`${lk.vehicles.get(s.vehicleId)?.name} · ${lk.employees.get(s.salesRepId)?.name} · ${fmtDate(s.date)}`}
        actions={
          <>
            {s.status === "draft" && can("settlements.submit") && (
              <Button variant="outline" onClick={() => recalc.mutate(undefined)} disabled={recalc.isPending}>
                <RefreshCw /> Recalculate
              </Button>
            )}
            {editable && dirty && (
              <Button variant="outline" onClick={() => save.mutate(undefined)} disabled={save.isPending}>
                <Save /> Save counts
              </Button>
            )}
            {editable && (
              <Button onClick={() => submit.mutate(undefined)} disabled={submit.isPending}>
                <Send /> Submit for review
              </Button>
            )}
            {approver && s.status === "submitted" && (
              <Button variant="outline" onClick={() => review.mutate(undefined)}>
                <Eye /> Start review
              </Button>
            )}
            {approver && (s.status === "submitted" || s.status === "under_review") && (
              <>
                <Button variant="outline" onClick={() => setReject(true)}>
                  <XCircle /> Reject
                </Button>
                <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setApprove(true)}>
                  <CheckCircle2 /> Approve
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {[
          { l: "Total sales", v: s.totalSales },
          { l: "Cash sales", v: s.cashSales },
          { l: "Credit sales", v: s.creditSales },
          { l: "Payments collected", v: s.paymentsCollected },
          { l: "Cash collected", v: s.cashCollected },
          { l: "Cash refunds", v: s.cashRefunds },
          { l: "Expected cash", v: s.expectedCash },
        ].map((x) => (
          <div key={x.l} className="rounded-xl border bg-card p-3">
            <p className="text-xs text-muted-foreground">{x.l}</p>
            <p className="tabular mt-1 font-semibold">{formatMoney(x.v)}</p>
          </div>
        ))}
        <div className={cn("rounded-xl border p-3", preview.cashVar === 0 ? "bg-card" : preview.cashVar < 0 ? "border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10" : "border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10")}>
          <p className="text-xs text-muted-foreground">Cash variance</p>
          <p className="tabular mt-1 font-semibold">{formatMoney(preview.cashVar)}</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Panel title="Stock reconciliation" description="Expected closing = opening + loaded + returned − sold − damaged − unloaded. Enter the physical count." bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-right text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Product</th>
                  <th className="px-3 py-2 font-medium">Opening</th>
                  <th className="px-3 py-2 font-medium">Loaded</th>
                  <th className="px-3 py-2 font-medium">Sold</th>
                  <th className="px-3 py-2 font-medium">Returned</th>
                  <th className="px-3 py-2 font-medium">Damaged</th>
                  <th className="px-3 py-2 font-medium">To WH</th>
                  <th className="px-3 py-2 font-medium">Expected</th>
                  <th className="px-3 py-2 font-medium">Counted</th>
                  <th className="px-3 py-2 font-medium">Variance</th>
                </tr>
              </thead>
              <tbody>
                {s.stock.map((l) => {
                  const counted = counts[l.productId] ?? l.countedClosing;
                  const v = counted - l.expectedClosing;
                  return (
                    <tr key={l.productId} className="border-t text-right">
                      <td className="max-w-56 truncate px-3 py-1.5 text-left">{lk.products.get(l.productId)?.name}</td>
                      <td className="tabular px-3 py-1.5">{l.opening}</td>
                      <td className="tabular px-3 py-1.5">{l.loaded}</td>
                      <td className="tabular px-3 py-1.5">{l.sold}</td>
                      <td className="tabular px-3 py-1.5">{l.returned}</td>
                      <td className="tabular px-3 py-1.5">{l.damaged}</td>
                      <td className="tabular px-3 py-1.5">{l.unloaded}</td>
                      <td className="tabular px-3 py-1.5 font-medium">{l.expectedClosing}</td>
                      <td className="px-3 py-1.5">
                        {editable ? (
                          <Input type="number" min={0} className="ml-auto h-7 w-20 text-right" value={counted} aria-label={`Counted ${lk.products.get(l.productId)?.name}`} onChange={(e) => setCounts((c) => ({ ...c, [l.productId]: Math.max(0, Math.floor(Number(e.target.value))) }))} />
                        ) : (
                          <span className="tabular">{counted}</span>
                        )}
                      </td>
                      <td className={cn("tabular px-3 py-1.5 font-semibold", v < 0 ? "text-red-600" : v > 0 ? "text-amber-600" : "text-muted-foreground")}>{v > 0 ? `+${v}` : v}</td>
                    </tr>
                  );
                })}
                {!s.stock.length && (
                  <tr>
                    <td colSpan={10} className="p-6 text-center text-muted-foreground">No van stock activity for this date.</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t text-right text-xs">
                  <td colSpan={9} className="px-3 py-2 font-medium">Total stock variance (units)</td>
                  <td className={cn("px-3 py-2 font-semibold", preview.stockVar ? "text-red-600" : "")}>{preview.stockVar}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Cash handover">
            <div className="space-y-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Cash collected</span><Money value={s.cashCollected} /></div>
              <div className="flex justify-between"><span className="text-muted-foreground">− Cash refunds (returns)</span><Money value={-s.cashRefunds} /></div>
              <div className="flex justify-between border-t pt-2 font-semibold"><span>Expected cash</span><Money value={s.expectedCash} /></div>
              <div>
                <label htmlFor="actual-cash" className="text-xs text-muted-foreground">Actual cash submitted (AED)</label>
                <Input id="actual-cash" type="number" step="0.01" min={0} value={cash} disabled={!editable} onChange={(e) => setCash(e.target.value)} className="mt-1" />
              </div>
              <div className="flex justify-between font-semibold"><span>Variance</span><Money value={preview.cashVar} className={preview.cashVar < 0 ? "text-red-600" : preview.cashVar > 0 ? "text-amber-600" : ""} /></div>
            </div>
          </Panel>
          <Panel title={<span className="flex items-center gap-1.5"><MessageSquare className="size-4" /> Review log & comments</span>}>
            <ol className="relative mb-4 space-y-3 border-l pl-4">
              {[...s.events].reverse().map((e, i) => (
                <li key={i} className="text-xs">
                  <span className={cn("absolute -left-1 mt-1 size-2 rounded-full", e.action === "approved" ? "bg-emerald-500" : e.action === "rejected" ? "bg-red-500" : "bg-slate-400")} />
                  <p className="font-medium capitalize">{e.action.replace("_", " ")}</p>
                  {e.text && <p className="text-muted-foreground">{e.text}</p>}
                  <p className="text-muted-foreground">{e.by} · {fmtDateTime(e.at)}</p>
                </li>
              ))}
            </ol>
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                commentCmd.mutate(comment);
              }}
            >
              <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" aria-label="Comment" />
              <Button type="submit" size="sm" variant="outline" className="justify-self-end" disabled={!comment.trim()}>
                Comment
              </Button>
            </form>
          </Panel>
        </div>
      </div>
      <ConfirmDialog open={reject} onOpenChange={setReject} title={`Reject ${s.number}?`} description="The rep can correct counts and resubmit." reasonLabel="Comment to the representative" confirmLabel="Reject" destructive pending={rejectCmd.isPending} onConfirm={(c) => rejectCmd.mutate(c)} />
      <ConfirmDialog
        open={approve}
        onOpenChange={setApprove}
        title={`Approve ${s.number}?`}
        description={preview.stockVar ? `Stock variances (${preview.stockVar} units) will be booked as van stock adjustments.` : "Cash and stock reconcile. The settlement will be locked."}
        reasonLabel="Approval comment (optional)"
        reasonRequired={false}
        confirmLabel="Approve settlement"
        pending={approveCmd.isPending}
        onConfirm={(c) => approveCmd.mutate(c)}
      />
    </div>
  );
}
