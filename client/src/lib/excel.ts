import * as XLSX from "xlsx";

export type Row = Record<string, string | number | boolean | null | undefined>;

/** Writes one or more sheets to an .xlsx file and triggers a browser download. */
export function exportWorkbook(filename: string, sheets: { name: string; rows: Row[]; header?: string[] }[]) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows, { header: s.header });
    const keys = s.header ?? Object.keys(s.rows[0] ?? {});
    ws["!cols"] = keys.map((k) => ({ wch: Math.min(40, Math.max(10, k.length + 2, ...s.rows.slice(0, 200).map((r) => String(r[k] ?? "").length + 1))) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`);
}

export function exportRows(filename: string, rows: Row[], sheetName = "Data") {
  exportWorkbook(filename, [{ name: sheetName, rows }]);
}

export interface ParsedWorkbook {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, { headers: string[]; rows: Row[] }>;
}

/** Parses XLSX/XLS/CSV from a File into header + row objects per sheet. */
export async function parseWorkbook(file: File): Promise<ParsedWorkbook> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheets: ParsedWorkbook["sheets"] = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(ws, { header: 1, blankrows: false, defval: null, raw: true });
    const headers = (matrix[0] ?? []).map((h, i) => (h === null || h === undefined || String(h).trim() === "" ? `Column ${i + 1}` : String(h).trim()));
    const rows: Row[] = matrix.slice(1).map((r) => {
      const o: Row = {};
      headers.forEach((h, i) => {
        const v = r[i];
        o[h] = v instanceof Date ? v.toISOString().slice(0, 10) : (v as Row[string]);
      });
      return o;
    });
    sheets[name] = { headers, rows: rows.filter((r) => Object.values(r).some((v) => v !== null && v !== undefined && String(v).trim() !== "")) };
  }
  return { fileName: file.name, sheetNames: wb.SheetNames, sheets };
}

export function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
