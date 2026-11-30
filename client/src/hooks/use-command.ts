"use client";

import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import type { DbState } from "@/types/domain";
import type { Ctx } from "@/lib/domain/context";
import { localGateway } from "@/repositories/local-gateway";

interface Options<I, T> {
  /** Backend RPC name this command maps to in production. */
  rpc: string;
  success?: string | ((result: T, input: I) => string);
  onSuccess?: (result: T, input: I) => void;
  silent?: boolean;
}

/**
 * Runs a domain command through the data gateway with TanStack Query
 * mutation state (isPending, errors) and toast feedback.
 */
export function useCommand<I, T>(fn: (db: DbState, ctx: Ctx, input: I) => T, opts: Options<I, T>) {
  return useMutation({
    mutationKey: [opts.rpc],
    mutationFn: (input: I) => localGateway.execute({ rpc: opts.rpc, args: input as Record<string, unknown>, local: (db, ctx) => fn(db, ctx, input) }),
    onSuccess: (result, input) => {
      if (opts.success && !opts.silent) toast.success(typeof opts.success === "function" ? opts.success(result, input) : opts.success);
      opts.onSuccess?.(result, input);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    },
  });
}
