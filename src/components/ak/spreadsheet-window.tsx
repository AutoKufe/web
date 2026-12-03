"use client";

/**
 * Spreadsheet window: renders the Excel a job produced, inside the page.
 *
 * The file is fetched through the same authenticated download the rest of the
 * app uses (`/storage/download-excel/{job_id}`) and parsed in the browser with
 * SheetJS, so nothing has to be downloaded to be read. Sheets are tabs, the
 * formula bar shows the real formula of the selected cell when the file has
 * one, and "Descargar" is always in the title bar.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { apiClient } from "@/lib/api/client";

/** Above this the file is not parsed in the browser: it is offered as a download. */
const MAX_PARSE_BYTES = 15 * 1024 * 1024;
/** Rendering caps, so a 20k-row sheet does not freeze the tab. */
const MAX_ROWS = 400;
const MAX_COLS = 60;

interface Cell {
  text: string;
  formula?: string;
  numeric: boolean;
}

interface Sheet {
  name: string;
  rows: Cell[][];
  cols: number;
  truncatedRows: number;
  truncatedCols: number;
}

interface Workbook {
  sheets: Sheet[];
  filename: string;
  blob: Blob;
  tooBig?: boolean;
}

function colLetter(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function parseWorkbook(buffer: ArrayBuffer): Sheet[] {
  // sheetStubs keeps the cells Core writes as a live formula with no cached
  // value: without it SheetJS drops them and the column looks empty.
  const wb = XLSX.read(buffer, {
    type: "array",
    cellFormula: true,
    cellNF: true,
    sheetStubs: true,
  });

  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws["!ref"];
    if (!ref) {
      return { name, rows: [], cols: 0, truncatedRows: 0, truncatedCols: 0 };
    }
    const range = XLSX.utils.decode_range(ref);
    const totalRows = range.e.r - range.s.r + 1;
    const totalCols = range.e.c - range.s.c + 1;
    const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS - 1);
    const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1);

    const rows: Cell[][] = [];
    for (let r = range.s.r; r <= lastRow; r++) {
      const row: Cell[] = [];
      for (let c = range.s.c; c <= lastCol; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as
          | { v?: unknown; w?: string; f?: string; t?: string }
          | undefined;
        if (!cell) {
          row.push({ text: "", numeric: false });
          continue;
        }
        // A stub cell (t === "z") only exists because it carries a formula:
        // its v/w are placeholders, so the formula is what there is to show.
        const stub = cell.t === "z";
        const text =
          stub
            ? ""
            : cell.w !== undefined
              ? cell.w
              : cell.v === undefined || cell.v === null
                ? ""
                : String(cell.v);
        row.push({
          text,
          formula: cell.f ? `=${cell.f}` : undefined,
          numeric: cell.t === "n",
        });
      }
      rows.push(row);
    }

    return {
      name,
      rows,
      cols: lastCol - range.s.c + 1,
      truncatedRows: Math.max(0, totalRows - MAX_ROWS),
      truncatedCols: Math.max(0, totalCols - MAX_COLS),
    };
  });
}

function useWorkbook(jobId: string | undefined, enabled: boolean) {
  return useQuery<Workbook>({
    queryKey: ["job-excel", jobId],
    enabled: enabled && !!jobId,
    staleTime: 10 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const result = await apiClient.downloadExcel(jobId!);
      if (!result.success || !result.blob) {
        throw new Error(result.error || "No se pudo abrir el Excel");
      }
      const filename = result.filename || "reporte.xlsx";
      if (result.blob.size > MAX_PARSE_BYTES) {
        return { sheets: [], filename, blob: result.blob, tooBig: true };
      }
      const buffer = await result.blob.arrayBuffer();
      return { sheets: parseWorkbook(buffer), filename, blob: result.blob };
    },
  });
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface Props {
  jobId: string;
  /** Shown in the title bar until the real file name arrives. */
  fileName?: string;
  /** Inline height in px; the full-screen view always fills the viewport. */
  height?: number;
  /** Start in the full-screen view (used by "Abrir" links in tables). */
  startBig?: boolean;
  /** Called when the full-screen view is closed and it was the only view. */
  onClose?: () => void;
}

export function SpreadsheetWindow({
  jobId,
  fileName,
  height = 420,
  startBig = false,
  onClose,
}: Props) {
  const [big, setBig] = useState(startBig);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [selected, setSelected] = useState<{ r: number; c: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  const { data, isLoading, error } = useWorkbook(jobId, true);
  const sheet = data?.sheets[sheetIndex];

  const closeBig = useCallback(() => {
    if (startBig) {
      onClose?.();
    } else {
      setBig(false);
    }
  }, [startBig, onClose]);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeBig();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [big, closeBig]);

  useEffect(() => {
    setSelected(null);
    gridRef.current?.scrollTo(0, 0);
  }, [sheetIndex]);

  const title = data?.filename || fileName || "Excel";

  const formulaBar = useMemo(() => {
    if (!sheet || !selected) return { ref: "A1", value: "" };
    const cell = sheet.rows[selected.r]?.[selected.c];
    return {
      ref: `${colLetter(selected.c)}${selected.r + 1}`,
      value: cell?.formula || cell?.text || "",
    };
  }, [sheet, selected]);

  const body = () => {
    if (isLoading) {
      return (
        <div className="grid" ref={gridRef}>
          <table>
            <tbody>
              {Array.from({ length: 12 }).map((_, r) => (
                <tr key={r} className="skel">
                  <td className="rn">{r + 1}</td>
                  {Array.from({ length: 8 }).map((__, c) => (
                    <td key={c} style={{ minWidth: 110 }} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (error) {
      return (
        <div className="state">
          <p>
            No se pudo abrir este Excel aquí:{" "}
            {error instanceof Error ? error.message : "error desconocido"}.
          </p>
          <p style={{ marginTop: 12 }}>
            <button
              className="ak-ghost"
              type="button"
              onClick={() => apiClient.downloadExcel(jobId).then((r) =>
                r.success && r.blob ? saveBlob(r.blob, r.filename || title) : undefined,
              )}
            >
              Descargar
            </button>
          </p>
        </div>
      );
    }
    if (data?.tooBig) {
      return (
        <div className="state">
          <p>Este Excel es muy grande para verlo aquí.</p>
          <p style={{ marginTop: 12 }}>
            <button
              className="ak-ghost"
              type="button"
              onClick={() => saveBlob(data.blob, data.filename)}
            >
              Descargar
            </button>
          </p>
        </div>
      );
    }
    if (!sheet || sheet.rows.length === 0) {
      return <div className="state">Esta hoja está vacía.</div>;
    }
    return (
      <div className="grid" ref={gridRef}>
        <table>
          <thead>
            <tr className="cl">
              <th className="rn" />
              {Array.from({ length: sheet.cols }).map((_, c) => (
                <th key={c}>{colLetter(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, r) => (
              <tr key={r}>
                <td className="rn">{r + 1}</td>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    className={[
                      cell.numeric ? "n" : "",
                      !cell.text && cell.formula ? "fm" : "",
                      selected && selected.r === r && selected.c === c ? "sel" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => setSelected({ r, c })}
                    title={cell.formula || cell.text}
                  >
                    {/* Core writes live formulas without a cached value, so a
                        formula cell shows its formula until Excel computes it. */}
                    <span className="cv">{cell.text || cell.formula || ""}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const truncNote = sheet && (sheet.truncatedRows || sheet.truncatedCols)
    ? `vista de las primeras ${MAX_ROWS} filas · descarga el archivo para verlo completo`
    : "← cambia de hoja · desliza →";

  const win = (
    <div className="ak-win" style={big ? undefined : { height }}>
      <div className="tb">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="fnm">{title}</span>
        <button
          type="button"
          onClick={() =>
            data?.blob
              ? saveBlob(data.blob, data.filename)
              : apiClient
                  .downloadExcel(jobId)
                  .then((r) =>
                    r.success && r.blob ? saveBlob(r.blob, r.filename || title) : undefined,
                  )
          }
        >
          Descargar
        </button>
        <button type="button" onClick={() => (big ? closeBig() : setBig(true))}>
          {big ? "Cerrar ✕" : "Abrir en grande ⤢"}
        </button>
      </div>
      <div className="fx">
        <span className="ref">{formulaBar.ref}</span>
        <span className="f">{formulaBar.value || "fx"}</span>
      </div>
      {body()}
      <div className="tabs">
        {(data?.sheets || []).map((s, i) => (
          <span
            key={s.name}
            className={i === sheetIndex ? "on" : ""}
            onClick={() => setSheetIndex(i)}
          >
            {s.name}
          </span>
        ))}
        {data?.sheets?.length ? <span className="st">{truncNote}</span> : null}
      </div>
    </div>
  );

  if (big) {
    if (!mounted) return null;
    return createPortal(
      <div
        className="ak-ov"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeBig();
        }}
      >
        {win}
      </div>,
      document.body,
    );
  }

  return win;
}
