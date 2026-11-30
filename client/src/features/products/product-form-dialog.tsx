"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ImagePlus, X } from "lucide-react";
import type { Product } from "@/types/domain";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { AppSelect } from "@/components/shared/app-select";
import { ProductThumb } from "@/components/shared/misc";
import { productSchema, type ProductForm, type ProductValues, UNITS } from "@/lib/schemas";

import { formatPercent, fromMinor } from "@/lib/money";
import { upsertProduct } from "@/lib/domain/masterdata";
import { useCommand } from "@/hooks/use-command";
import { useDbState } from "@/hooks/use-app";
import { toast } from "sonner";

function defaults(p?: Product, vat = 5): ProductForm {
  return p
    ? {
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        category: p.category,
        supplier: p.supplier,
        imageUrl: p.imageUrl ?? "",
        purchasePrice: fromMinor(p.purchasePrice),
        retailPrice: fromMinor(p.retailPrice),
        wholesalePrice: fromMinor(p.wholesalePrice),
        unit: p.unit,
        unitsPerCarton: p.unitsPerCarton,
        taxRatePercent: p.taxRateBps / 100,
        minStockLevel: p.minStockLevel,
        vanMinStockLevel: p.vanMinStockLevel,
        shelfLifeDays: p.shelfLifeDays,
        weightKg: p.weightKg,
        status: p.status,
      }
    : { sku: "", barcode: "", name: "", category: "rice_grains", supplier: "", imageUrl: "", purchasePrice: 0, retailPrice: 0, wholesalePrice: 0, unit: "pcs", unitsPerCarton: 12, taxRatePercent: vat, minStockLevel: 50, vanMinStockLevel: 6, shelfLifeDays: 365, weightKg: 1, status: "active" };
}

/** Downscales an uploaded image to a small data URL so it fits the browser snapshot. */
async function toThumbDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

export function ProductFormDialog({ open, onOpenChange, product }: { open: boolean; onOpenChange: (o: boolean) => void; product?: Product }) {
  const db = useDbState();
  const form = useForm<ProductForm, unknown, ProductValues>({ resolver: zodResolver(productSchema), defaultValues: defaults(product, db.settings.tax.defaultRateBps / 100) });
  const { register, handleSubmit, control, formState, reset, watch, setValue } = form;
  const e = formState.errors;
  useEffect(() => {
    if (open) reset(defaults(product, db.settings.tax.defaultRateBps / 100));
  }, [open, product, reset, db.settings.tax.defaultRateBps]);
  const save = useCommand((d, ctx, v: ProductValues) => upsertProduct(d, ctx, v, product?.id), {
    rpc: "upsert_product",
    success: (p) => `${p.name} ${product ? "updated" : "added to catalog"}`,
    onSuccess: () => onOpenChange(false),
  });
  const [cost, retail, wholesale, image, name, category] = watch(["purchasePrice", "retailPrice", "wholesalePrice", "imageUrl", "name", "category"]);
  const margin = (price: unknown) => (Number(price) > 0 ? (Number(price) - Number(cost)) / Number(price) : 0);
  const categories = db.settings.productCategories.filter((c) => c.enabled || c.key === product?.category);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? `Edit ${product.name}` : "Add product"}</DialogTitle>
          <DialogDescription>Catalog data used for pricing, VAT, stock control and van loading.</DialogDescription>
        </DialogHeader>
        <form id="product-form" className="grid gap-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
          <div className="flex items-start gap-4">
            <div className="relative">
              <ProductThumb name={name || "New"} category={(category as Product["category"]) || "rice_grains"} imageUrl={image || undefined} size={72} />
              {image && (
                <button type="button" onClick={() => setValue("imageUrl", "")} className="absolute -top-1.5 -right-1.5 rounded-full bg-card p-0.5 shadow ring-1 ring-border" aria-label="Remove image">
                  <X className="size-3" />
                </button>
              )}
            </div>
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              <Field label="Product name" htmlFor="name" required error={e.name?.message} className="sm:col-span-2">
                <Input id="name" {...register("name")} />
              </Field>
              <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                <ImagePlus className="size-3.5" /> Upload image
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0];
                    if (!f) return;
                    if (f.size > 5_000_000) return toast.error("Image must be under 5 MB");
                    setValue("imageUrl", await toThumbDataUrl(f));
                  }}
                />
              </label>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="SKU" htmlFor="sku" required error={e.sku?.message}>
              <Input id="sku" {...register("sku")} />
            </Field>
            <Field label="Barcode (EAN)" htmlFor="barcode" required error={e.barcode?.message}>
              <Input id="barcode" inputMode="numeric" {...register("barcode")} />
            </Field>
            <Field label="Category" required>
              <Controller control={control} name="category" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={categories.map((c) => ({ value: c.key, label: c.label }))} />} />
            </Field>
            <Field label="Supplier" htmlFor="supplier" required error={e.supplier?.message} className="sm:col-span-2">
              <Input id="supplier" list="suppliers" {...register("supplier")} />
              <datalist id="suppliers">
                {[...new Set(db.products.map((p) => p.supplier))].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field label="Status">
              <Controller control={control} name="status" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={[{ value: "active", label: "Active" }, { value: "discontinued", label: "Discontinued" }]} />} />
            </Field>
          </div>
          <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-4">
            <Field label="Purchase price (AED)" htmlFor="purchasePrice" error={e.purchasePrice?.message}>
              <Input id="purchasePrice" type="number" step="0.01" {...register("purchasePrice")} />
            </Field>
            <Field label="Retail price (AED)" htmlFor="retailPrice" error={e.retailPrice?.message} hint={`Margin ${formatPercent(margin(retail))}`}>
              <Input id="retailPrice" type="number" step="0.01" {...register("retailPrice")} />
            </Field>
            <Field label="Wholesale price (AED)" htmlFor="wholesalePrice" error={e.wholesalePrice?.message} hint={`Margin ${formatPercent(margin(wholesale))}`}>
              <Input id="wholesalePrice" type="number" step="0.01" {...register("wholesalePrice")} />
            </Field>
            <Field label="VAT rate %" htmlFor="taxRatePercent" error={e.taxRatePercent?.message}>
              <Input id="taxRatePercent" type="number" step="0.5" {...register("taxRatePercent")} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Unit of measure">
              <Controller control={control} name="unit" render={({ field }) => <AppSelect value={field.value} onChange={field.onChange} options={UNITS.map((u) => ({ value: u, label: u }))} />} />
            </Field>
            <Field label="Units per carton" htmlFor="unitsPerCarton" error={e.unitsPerCarton?.message}>
              <Input id="unitsPerCarton" type="number" {...register("unitsPerCarton")} />
            </Field>
            <Field label="Weight per unit (kg)" htmlFor="weightKg" error={e.weightKg?.message}>
              <Input id="weightKg" type="number" step="0.01" {...register("weightKg")} />
            </Field>
            <Field label="Warehouse minimum stock" htmlFor="minStockLevel" error={e.minStockLevel?.message}>
              <Input id="minStockLevel" type="number" {...register("minStockLevel")} />
            </Field>
            <Field label="Van minimum stock" htmlFor="vanMinStockLevel" error={e.vanMinStockLevel?.message}>
              <Input id="vanMinStockLevel" type="number" {...register("vanMinStockLevel")} />
            </Field>
            <Field label="Shelf life (days)" htmlFor="shelfLifeDays" error={e.shelfLifeDays?.message}>
              <Input id="shelfLifeDays" type="number" {...register("shelfLifeDays")} />
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="product-form" disabled={save.isPending}>{product ? "Save changes" : "Add product"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

