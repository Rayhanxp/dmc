import "server-only";
import { NextResponse } from "next/server";

// Shared by the Super Admin's 6b CSV exports: formula-safe cells, UTF-8 with BOM (Excel shows Bengali), money as plain
// decimals, headers in the user's language. Large lists are read page by page and streamed (rule 12).

/** One CSV cell: quoted, and a leading = + - @ neutralised so text can never run as a spreadsheet formula. */
export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");
export const dhakaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(iso));

/**
 * Streams a CSV: `head` first, then each batch `next(offset)` returns (empty or short = last), up to `max` rows; if `max`
 * cut the file, the last line says so (`truncated`). An error mid-stream aborts the download instead of ending it quietly.
 */
export function csvStream(name: string, head: string[], next: (offset: number) => Promise<string[][] | unknown[][]>, opts: { page: number; max: number; truncated: string }) {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(`\uFEFF${csvLine(head)}\r\n`));
      try {
        for (let offset = 0; offset < opts.max; offset += opts.page) {
          const rows = await next(offset);
          if (rows.length) ctrl.enqueue(enc.encode(rows.map(csvLine).join("\r\n") + "\r\n"));
          if (rows.length < opts.page) break;
          if (offset + opts.page >= opts.max) ctrl.enqueue(enc.encode(`${csvCell(opts.truncated)}\r\n`));
        }
        ctrl.close();
      } catch (e) {
        console.error(`${name} export failed:`, e);
        ctrl.error(e);
      }
    },
  });
  return new NextResponse(stream, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
