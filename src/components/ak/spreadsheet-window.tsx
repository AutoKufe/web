"use client";

/**
 * Spreadsheet window: renders the Excel a job produced, inside the page.
 *
 * The file is fetched through the same authenticated download the rest of the
 * app uses (`/storage/download-excel/{job_id}`) and parsed in the browser with
 * ExcelJS (loaded only when a window opens), so the preview keeps the file's
 * fills, fonts, merged cells, column widths, number formats, borders and
 * frozen header rows. SheetJS is the fallback reader when ExcelJS cannot read
 * a file. Sheets are tabs, the formula bar shows the real formula of the
 * selected cell when the file has one, and "Descargar" is always in the title
 * bar.
 *
 * Core writes the reports' totals as live formulas with no cached value, so the
 * cells arrive empty. Their values are computed here, after the sheets are on
 * screen, by the preview's own engine (`@/lib/ak/formula-eval`) over the
 * workbook's full data -- not the capped view -- and rendered with the cell's
 * own number format. A formula the engine cannot compute keeps showing its
 * formula text, as it did before.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { apiClient } from "@/lib/api/client";
import type { EvalSource } from "@/lib/ak/formula-eval";
import {
  LETTER_ROW_PX,
  MAX_COLS,
  MAX_PARSE_BYTES,
  MAX_ROWS,
  colLetter,
  computeFormulaValues,
  computedKey,
  linkHref,
  readWorkbookStyled,
  sheetFromRows,
  type Cell,
  type ComputedCell,
  type Sheet,
} from "@/lib/ak/sheet-model";

export {
  computeFormulaValues,
  computedKey,
  linkHref,
  parseWorkbookStyled,
  readWorkbookStyled,
} from "@/lib/ak/sheet-model";
export type { Cell, ComputedCell, FormulaStats, Sheet } from "@/lib/ak/sheet-model";

interface Workbook {
  sheets: Sheet[];
  filename: string;
  blob: Blob;
  tooBig?: boolean;
  /**
   * Every sheet's full, uncapped data plus the workbook's table definitions,
   * for the formula evaluator. Absent when the file was read by SheetJS, which
   * does not give the engine what it needs.
   */
  evalSource?: EvalSource;
}

/** SheetJS reading: values and formulas only. Used when ExcelJS cannot read the file. */
function parseWorkbookPlain(buffer: ArrayBuffer): Sheet[] {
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
      return sheetFromRows({ name, cols: 0, truncatedRows: 0, truncatedCols: 0 }, []);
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
          | { v?: unknown; w?: string; f?: string; t?: string; l?: { Target?: string } }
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
          href: linkHref(cell.l?.Target),
        });
      }
      rows.push(row);
    }

    return sheetFromRows(
      {
        name,
        cols: lastCol - range.s.c + 1,
        truncatedRows: Math.max(0, totalRows - MAX_ROWS),
        truncatedCols: Math.max(0, totalCols - MAX_COLS),
      },
      rows,
    );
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
      try {
        const { sheets, evalSource } = await readWorkbookStyled(buffer);
        return { sheets, filename, blob: result.blob, evalSource };
      } catch (err) {
        console.error("ExcelJS could not read the workbook; falling back to SheetJS", err);
        // Without ExcelJS there is no full data and no table definitions, so
        // formulas keep showing their text.
        return { sheets: parseWorkbookPlain(buffer), filename, blob: result.blob };
      }
    },
  });
}

/**
 * The computed value of the formula cells, filled in after the sheets are on
 * screen: the preview never waits for the engine, so a workbook with a
 * thousand formulas opens as fast as it did before.
 */
function useFormulaValues(jobId: string | undefined, workbook: Workbook | undefined) {
  const source = workbook?.evalSource;
  const sheets = workbook?.sheets;
  return useQuery<Map<string, ComputedCell>>({
    queryKey: ["job-excel-formulas", jobId],
    enabled: !!jobId && !!source && !!sheets,
    staleTime: Infinity,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      try {
        const { values } = await computeFormulaValues(sheets!, source!);
        return values;
      } catch (err) {
        console.error("the formula engine failed; formulas keep showing their text", err);
        return new Map<string, ComputedCell>();
      }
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

// ---------------------------------------------------------------------------
// Cell contents
// ---------------------------------------------------------------------------

/**
 * The visible content of one cell.
 *
 * Core writes live formulas without a cached value. `computed` is the value the
 * preview's own engine worked out for such a cell; without one the cell shows
 * its formula, as it did before the engine existed. `unclipped` is set when the
 * sheet gave real column widths: the column is then as wide as the file says,
 * so the text is not ellipsised into it.
 *
 * A cell whose hyperlink the browser can follow renders as an anchor, in the
 * colour and underline the file gives the cell, and opens in a new tab so the
 * preview stays where it is.
 */
export function CellContent({
  cell,
  unclipped,
  computed,
}: {
  cell: Cell;
  unclipped: boolean;
  computed?: ComputedCell;
}) {
  const style: CSSProperties | undefined = unclipped
    ? { maxWidth: "none", textOverflow: "clip", whiteSpace: cell.style?.whiteSpace }
    : undefined;
  const shown = cell.text || (computed ? computed.text : cell.formula) || "";
  if (cell.href) {
    return (
      <a className="cv" style={style} href={cell.href} target="_blank" rel="noopener noreferrer">
        {shown}
      </a>
    );
  }
  return (
    <span className="cv" style={style}>
      {shown}
    </span>
  );
}

const OVERSCAN_PX = 600;

/** Top edge of every row in px from the sheet's top, plus its total height at index rowCount. */
function rowOffsets(sheet: Sheet): Float64Array {
  const n = sheet.rowCount;
  const offsets = new Float64Array(n + 1);
  for (let r = 0; r < n; r++) offsets[r + 1] = offsets[r] + (sheet.rowHeights?.[r] ?? 20);
  return offsets;
}

/** The first row whose bottom edge is below `y`; rowCount when there is none. */
function rowAt(offsets: Float64Array, y: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The rows the grid renders: the frozen rows plus those near the viewport,
 * with the height of the rows left out above and below. A merged range that
 * crosses the window's edge is rendered whole, so its master cell is there.
 */
function visibleRows(
  sheet: Sheet,
  offsets: Float64Array,
  frozen: number,
  scrollTop: number,
  viewHeight: number,
) {
  const n = sheet.rowCount;
  const top = Math.max(0, scrollTop - OVERSCAN_PX);
  const bottom = scrollTop + viewHeight + OVERSCAN_PX;

  let from = Math.min(n, Math.max(frozen, rowAt(offsets, top)));
  let to = Math.min(n, Math.max(from, rowAt(offsets, bottom) + 1));

  // Widen the window to whole merged ranges.
  for (const [r, last] of sheet.rowSpans) {
    if (r < from && last >= from && r >= frozen) from = r;
    if (r < to && last >= to) to = Math.min(n, last + 1);
  }

  return {
    from,
    to,
    padTop: offsets[from] - offsets[frozen],
    padBottom: offsets[n] - offsets[to],
  };
}

/**
 * One sheet as a grid: the column letters, the row numbers, the file's own
 * widths, heights, frozen rows and merged cells.
 *
 * A formula cell shows the value `computed` holds for it, formatted by the
 * cell's own number format; without one it keeps the grey italic formula text
 * (class "fm"), which is what the preview showed before it could compute.
 */
export function SheetGridTable({
  sheet,
  computed,
  selected,
  onSelect,
  gridRef,
}: {
  sheet: Sheet;
  computed?: Map<string, ComputedCell>;
  selected?: { r: number; c: number } | null;
  onSelect?: (at: { r: number; c: number }) => void;
  gridRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const widths = sheet.colWidths;
  // Row-number gutter: 38px fits three digits; each further digit of the last
  // row number adds 7px (12px tabular digits).
  const gutter = 38 + Math.max(0, String(sheet.rowCount).length - 3) * 7;
  const tableWidth = widths ? widths.reduce((a, b) => a + b, 0) + gutter : undefined;
  const frozen = sheet.frozenRows ?? 0;
  const frozenTop: number[] = [];
  for (let r = 0, top = LETTER_ROW_PX; r < frozen; r++) {
    frozenTop.push(top);
    top += sheet.rowHeights?.[r] ?? 20;
  }

  const [viewport, setViewport] = useState({ top: 0, height: 900 });
  const ownRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = gridRef ?? ownRef;
  const frame = useRef(0);
  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const node = event.currentTarget;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setViewport({ top: node.scrollTop, height: node.clientHeight || 900 });
    });
  };
  // The grid's height changes with the full-screen view; observing it also
  // gives the first measurement.
  useEffect(() => {
    const node = scrollerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setViewport({ top: node.scrollTop, height: node.clientHeight || 900 }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [scrollerRef]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const offsets = useMemo(() => rowOffsets(sheet), [sheet]);
  const { from, to, padTop, padBottom } = useMemo(
    () => visibleRows(sheet, offsets, frozen, viewport.top, viewport.height),
    [sheet, offsets, frozen, viewport.top, viewport.height],
  );
  const rows: number[] = [];
  for (let r = 0; r < Math.min(frozen, sheet.rowCount); r++) rows.push(r);
  const pinned = rows.length;
  for (let r = from; r < to; r++) rows.push(r);

  const renderRow = (row: Cell[], r: number) => {
    const sticky: CSSProperties | undefined =
      r < frozen ? { position: "sticky", top: frozenTop[r], zIndex: 2 } : undefined;
    return (
      <tr key={r} style={sheet.rowHeights ? { height: sheet.rowHeights[r] } : undefined}>
        <td className="rn" style={sticky ? { ...sticky, zIndex: 3, left: 0 } : undefined}>
          {r + 1}
        </td>
        {row.map((cell, c) => {
          if (cell.covered) return null;
          const value =
            cell.formula && !cell.text
              ? computed?.get(computedKey(sheet.name, r, c))
              : undefined;
          // A computed number takes the colour its format asks for
          // ("[Red]" on negatives) and the right alignment a literal
          // number gets, which the empty cell could not be given.
          const valueStyle: CSSProperties | undefined = value
            ? {
                ...(value.color ? { color: value.color } : null),
                ...(value.numeric && !cell.style?.textAlign
                  ? { textAlign: "right" as const }
                  : null),
              }
            : undefined;
          return (
            <td
              key={c}
              rowSpan={cell.rowSpan}
              colSpan={cell.colSpan}
              className={[
                cell.numeric || value?.numeric ? "n" : "",
                !cell.text && cell.formula && !value ? "fm" : "",
                selected && selected.r === r && selected.c === c ? "sel" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={
                widths
                  ? {
                      height: "auto",
                      maxWidth: "none",
                      textOverflow: "clip",
                      ...(sticky ? { ...sticky, background: "#fff" } : null),
                      ...cell.style,
                      ...valueStyle,
                    }
                  : valueStyle
              }
              onClick={() => onSelect?.({ r, c })}
              title={cell.formula || cell.text}
            >
              <CellContent cell={cell} unclipped={!!widths} computed={value} />
            </td>
          );
        })}
      </tr>
    );
  };

  const spacer = (key: string, height: number) =>
    height > 0 ? (
      <tr key={key} aria-hidden style={{ height }}>
        <td colSpan={sheet.cols + 1} style={{ padding: 0, border: 0, height }} />
      </tr>
    ) : null;

  return (
    <div className="grid" ref={scrollerRef} onScroll={onScroll}>
      {/* "grid" is also Tailwind's display:grid, which would stretch a short
          sheet's rows to fill the window; alignSelf keeps rows at their height. */}
      <table
        style={
          widths
            ? { tableLayout: "fixed", width: tableWidth, minWidth: 0, alignSelf: "start" }
            : { alignSelf: "start" }
        }
      >
        {widths ? (
          <colgroup>
            <col style={{ width: gutter }} />
            {widths.map((w, c) => (
              <col key={c} style={{ width: w }} />
            ))}
          </colgroup>
        ) : null}
        <thead>
          <tr className="cl">
            <th className="rn" style={{ width: gutter, minWidth: gutter }} />
            {Array.from({ length: sheet.cols }).map((_, c) => (
              <th key={c} style={widths ? { maxWidth: "none" } : undefined}>
                {colLetter(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, pinned).map((r) => renderRow(sheet.row(r), r))}
          {spacer("pad-top", padTop)}
          {rows.slice(pinned).map((r) => renderRow(sheet.row(r), r))}
          {spacer("pad-bottom", padBottom)}
        </tbody>
      </table>
    </div>
  );
}

/** A workbook already read into preview sheets (built in the browser). */
export interface PrebuiltWorkbook {
  sheets: Sheet[];
  computed?: Map<string, ComputedCell>;
}

interface CommonProps {
  /** Shown in the title bar until the real file name arrives. */
  fileName?: string;
  /** Inline height in px; the full-screen view always fills the viewport. */
  height?: number;
  /** Start in the full-screen view (used by "Abrir" links in tables). */
  startBig?: boolean;
  /** Called when the full-screen view is closed and it was the only view. */
  onClose?: () => void;
}

/** A finished job's Excel, downloaded and read here. */
interface JobProps extends CommonProps {
  jobId: string;
  workbook?: undefined;
}

/** A workbook the page built; the page also makes the file for "Descargar". */
interface PrebuiltProps extends CommonProps {
  jobId?: undefined;
  workbook: PrebuiltWorkbook;
  onDownload: () => void;
  /** The file for "Descargar" is being made: the button reads "Preparando archivo…" and is disabled. */
  downloading?: boolean;
  /** A newer workbook is being built: the one shown is dimmed until it arrives. */
  updating?: boolean;
}

type Props = JobProps | PrebuiltProps;

export function SpreadsheetWindow(props: Props) {
  const { jobId, fileName, height = 420, startBig = false, onClose } = props;
  const prebuilt = props.workbook ? props : undefined;
  const [big, setBig] = useState(startBig);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [selected, setSelected] = useState<{ r: number; c: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  const job = useWorkbook(jobId, !!jobId);
  const isLoading = prebuilt ? false : job.isLoading;
  const error = prebuilt ? null : job.error;
  const data: (Partial<Workbook> & { sheets: Sheet[] }) | undefined = prebuilt
    ? { sheets: prebuilt.workbook.sheets }
    : job.data;
  const sheetCount = data?.sheets.length ?? 0;
  const safeIndex = sheetIndex < sheetCount ? sheetIndex : 0;
  const sheet = data?.sheets[safeIndex];
  const { data: jobComputed } = useFormulaValues(jobId, job.data);
  const computed = prebuilt ? prebuilt.workbook.computed : jobComputed;

  const download = () => {
    if (prebuilt) {
      prebuilt.onDownload();
    } else if (job.data?.blob) {
      saveBlob(job.data.blob, job.data.filename);
    } else if (jobId) {
      void apiClient
        .downloadExcel(jobId)
        .then((r) => (r.success && r.blob ? saveBlob(r.blob, r.filename || title) : undefined));
    }
  };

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
  const updating = !!prebuilt?.updating;

  const formulaBar = useMemo(() => {
    if (!sheet || !selected) return { ref: "A1", value: "" };
    const cell = selected.r < sheet.rowCount ? sheet.row(selected.r)[selected.c] : undefined;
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
            <button className="ak-ghost" type="button" onClick={download}>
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
              onClick={download}
            >
              Descargar
            </button>
          </p>
        </div>
      );
    }
    if (!sheet || sheet.rowCount === 0) {
      return <div className="state">Esta hoja está vacía.</div>;
    }
    return (
      <SheetGridTable
        sheet={sheet}
        computed={computed}
        selected={selected}
        onSelect={setSelected}
        gridRef={gridRef}
      />
    );
  };

  // Only a job's file read here is capped; a workbook built on this page shows whole.
  const truncNote = sheet?.truncatedRows
    ? `vista de las primeras ${MAX_ROWS} filas · descarga el archivo para verlo completo`
    : sheet?.truncatedCols
      ? `vista de las primeras ${MAX_COLS} columnas · descarga el archivo para verlo completo`
      : "← cambia de hoja · desliza →";

  const win = (
    <div
      className={updating ? "ak-win upd-on" : "ak-win"}
      style={big ? undefined : { height }}
    >
      <div className="tb">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="fnm">{title}</span>
        {updating ? <span className="upd">Actualizando...</span> : null}
        <button type="button" onClick={download} disabled={!!prebuilt?.downloading}>
          {prebuilt?.downloading ? "Preparando archivo…" : "Descargar"}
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
            className={i === safeIndex ? "on" : ""}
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
