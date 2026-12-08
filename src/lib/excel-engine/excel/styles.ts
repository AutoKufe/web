// Port of core/excel_engine/excel/styles.py (XlsxWriterStyleRegistry).
import {
  ALERT_COLOR,
  ALERT_COLORS,
  ALERT_COLORS_ZEBRA,
  CONSOLIDADO_COLORS,
  DISCARD_COLORS,
  DISCARD_COLORS_ALT,
  SECTION_ALERT_COLORS,
  SECTION_COLORS,
  SECTION_WARNING_COLORS,
  WARNING_COLORS_ZEBRA,
} from "./colors";
import { EXCEL_STYLES } from "../config/constants";
import type { Props, SpecFormat, SpecWorkbook } from "./spec";

const BORDER = { border: 1, border_color: "#CCCCCC" };

function hex(color: string): string {
  return color.startsWith("#") ? color : `#${color}`;
}

/** Darken a hex color by a factor (0.0 = unchanged, 1.0 = black). */
export function darkenHex(color: string, factor = 0.08): string {
  const raw = color.replace(/^#+/, "");
  const ch = (i: number) => Math.trunc(parseInt(raw.slice(i, i + 2), 16) * (1 - factor));
  return [ch(0), ch(2), ch(4)].map((v) => v.toString(16).toUpperCase().padStart(2, "0")).join("");
}

export class XlsxWriterStyleRegistry {
  private formats = new Map<string, SpecFormat>();

  constructor(private readonly workbook: SpecWorkbook) {
    this.createSectionFormats();
    this.createAlertFormats();
    this.createDiscardFormats();
    this.createSpecialFormats();
    this.createCombinedFormats();
  }

  private add(name: string, props: Props): void {
    this.formats.set(name, this.workbook.addFormat(props));
  }

  private createSectionFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    for (const [section, colors] of Object.entries(SECTION_COLORS)) {
      this.add(`section_header_${section}`, {
        bg_color: hex(colors.section_header),
        font_color: "#FFFFFF",
        bold: true,
        font_size: 11,
        align: "center",
        valign: "vcenter",
        ...BORDER,
      });
      this.add(`column_header_${section}`, {
        bg_color: hex(colors.column_header),
        bold: true,
        font_size: 11,
        align: "center",
        valign: "vcenter",
        text_wrap: true,
        ...BORDER,
      });
      this.add(`row_even_${section}`, { bg_color: hex(colors.row_even), ...BORDER });
      this.add(`row_odd_${section}`, { bg_color: hex(colors.row_odd), ...BORDER });
      const hl = colors.highlight;
      if (hl !== undefined) {
        const hlOdd = darkenHex(hl, 0.08);
        this.add(`highlight_${section}`, { bg_color: hex(hl), ...BORDER });
        this.add(`highlight_even_${section}`, { bg_color: hex(hl), ...BORDER });
        this.add(`highlight_odd_${section}`, { bg_color: hex(hlOdd), ...BORDER });
      }
      this.add(`row_even_${section}_currency`, { bg_color: hex(colors.row_even), num_format: currency, ...BORDER });
      this.add(`row_odd_${section}_currency`, { bg_color: hex(colors.row_odd), num_format: currency, ...BORDER });
      if (hl !== undefined) {
        const hlOdd = darkenHex(hl, 0.08);
        this.add(`highlight_${section}_currency`, { bg_color: hex(hl), num_format: currency, ...BORDER });
        this.add(`highlight_even_${section}_currency`, { bg_color: hex(hl), num_format: currency, ...BORDER });
        this.add(`highlight_odd_${section}_currency`, { bg_color: hex(hlOdd), num_format: currency, ...BORDER });
      }
      const dateFmt = "dd/mm/yyyy";
      this.add(`row_even_${section}_date`, { bg_color: hex(colors.row_even), num_format: dateFmt, ...BORDER });
      this.add(`row_odd_${section}_date`, { bg_color: hex(colors.row_odd), num_format: dateFmt, ...BORDER });
    }
  }

  private createAlertFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    const white = (bg: string, extra: Props = {}): Props => ({
      bg_color: hex(bg),
      font_color: "#FFFFFF",
      bold: true,
      ...extra,
      ...BORDER,
    });
    for (const [alert, zebra] of Object.entries(ALERT_COLORS_ZEBRA)) {
      this.add(`alert_${alert}_even`, white(zebra.even));
      this.add(`alert_${alert}_even_currency`, white(zebra.even, { num_format: currency }));
      this.add(`alert_${alert}_odd`, white(zebra.odd));
      this.add(`alert_${alert}_odd_currency`, white(zebra.odd, { num_format: currency }));
      this.add(`alert_${alert}_even_date`, white(zebra.even, { num_format: "dd/mm/yyyy" }));
      this.add(`alert_${alert}_odd_date`, white(zebra.odd, { num_format: "dd/mm/yyyy" }));
      this.formats.set(`alert_${alert}`, this.formats.get(`alert_${alert}_even`)!);
      this.formats.set(`alert_${alert}_currency`, this.formats.get(`alert_${alert}_even_currency`)!);
    }
    for (const [section, c] of Object.entries(SECTION_ALERT_COLORS)) {
      for (const alert of ["SOBRA", "FALTA"]) {
        const p = `alert_${alert}_${section}`;
        this.add(`${p}_even`, white(c.alert_even));
        this.add(`${p}_even_currency`, white(c.alert_even, { num_format: currency }));
        this.add(`${p}_odd`, white(c.alert_odd));
        this.add(`${p}_odd_currency`, white(c.alert_odd, { num_format: currency }));
        this.add(`${p}_highlight`, white(c.alert_highlight));
        this.add(`${p}_highlight_currency`, white(c.alert_highlight, { num_format: currency }));
        this.add(`${p}_even_date`, white(c.alert_even, { num_format: "dd/mm/yyyy" }));
        this.add(`${p}_odd_date`, white(c.alert_odd, { num_format: "dd/mm/yyyy" }));
      }
    }
    this.add("lost", white(ALERT_COLOR));
    this.add("legend_lost", {
      bg_color: hex(ALERT_COLOR),
      font_color: "#FFFFFF",
      bold: true,
      border: 1,
      border_color: "#404040",
    });
    const black = (bg: string, extra: Props = {}): Props => ({
      bg_color: hex(bg),
      font_color: "#000000",
      bold: true,
      ...extra,
      ...BORDER,
    });
    for (const rowType of ["even", "odd"]) {
      const color = WARNING_COLORS_ZEBRA[rowType];
      this.add(`warning_${rowType}`, black(color));
      this.add(`warning_${rowType}_currency`, black(color, { num_format: currency }));
      this.add(`warning_${rowType}_date`, black(color, { num_format: "dd/mm/yyyy" }));
    }
    for (const [section, w] of Object.entries(SECTION_WARNING_COLORS)) {
      const p = `warning_${section}`;
      this.add(`${p}_even`, black(w.warning_even));
      this.add(`${p}_even_currency`, black(w.warning_even, { num_format: currency }));
      this.add(`${p}_even_date`, black(w.warning_even, { num_format: "dd/mm/yyyy" }));
      this.add(`${p}_odd`, black(w.warning_odd));
      this.add(`${p}_odd_currency`, black(w.warning_odd, { num_format: currency }));
      this.add(`${p}_odd_date`, black(w.warning_odd, { num_format: "dd/mm/yyyy" }));
      this.add(`${p}_highlight`, black(w.warning_highlight));
      this.add(`${p}_highlight_currency`, black(w.warning_highlight, { num_format: currency }));
    }
    this.add("legend_invoice_alert", {
      bg_color: hex(ALERT_COLOR),
      font_color: "#FFFFFF",
      bold: true,
      border: 1,
      border_color: "#404040",
    });
    this.add("legend_system_alert", {
      bg_color: hex(WARNING_COLORS_ZEBRA.even),
      font_color: "#000000",
      bold: true,
      border: 1,
      border_color: "#404040",
    });
    this.add("legend_valid", { bg_color: "#FFFFFF", border: 1, border_color: "#404040" });
  }

  private createDiscardFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    for (const [reason, color] of Object.entries(DISCARD_COLORS)) {
      this.add(`discard_${reason}`, { bg_color: hex(color), ...BORDER });
      this.add(`discard_${reason}_currency`, { bg_color: hex(color), num_format: currency, ...BORDER });
      this.add(`legend_${reason}`, { bg_color: hex(color), border: 1, border_color: "#404040" });
    }
    for (const [reason, color] of Object.entries(DISCARD_COLORS_ALT)) {
      this.add(`discard_${reason}_alt`, { bg_color: hex(color), ...BORDER });
      this.add(`discard_${reason}_alt_currency`, { bg_color: hex(color), num_format: currency, ...BORDER });
    }
    this.add("section_header_voided_txns", {
      bg_color: "#FF5050",
      font_color: "#FFFFFF",
      bold: true,
      font_size: 11,
      align: "center",
      valign: "vcenter",
      ...BORDER,
    });
    this.add("column_header_voided_txns", {
      bg_color: "#FFCCCC",
      bold: true,
      font_size: 11,
      align: "center",
      valign: "vcenter",
      text_wrap: true,
      ...BORDER,
    });
  }

  private createSpecialFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    const aiu = EXCEL_STYLES.aiu_fill_color;
    this.add("aiu", { bg_color: hex(aiu), ...BORDER });
    this.add("aiu_currency", { bg_color: hex(aiu), num_format: currency, ...BORDER });
    const link = hex(EXCEL_STYLES.hyperlink_color);
    this.add("hyperlink", { font_color: link, underline: true, ...BORDER });
    const doc = SECTION_COLORS.DOCUMENTO;
    this.add("hyperlink_even", { font_color: link, underline: true, bg_color: hex(doc.row_even), ...BORDER });
    this.add("hyperlink_odd", { font_color: link, underline: true, bg_color: hex(doc.row_odd), ...BORDER });
    this.add("hyperlink_warning_even", {
      font_color: "#000000",
      underline: true,
      bold: true,
      bg_color: hex(WARNING_COLORS_ZEBRA.even),
      ...BORDER,
    });
    this.add("hyperlink_warning_odd", {
      font_color: "#000000",
      underline: true,
      bold: true,
      bg_color: hex(WARNING_COLORS_ZEBRA.odd),
      ...BORDER,
    });
    for (const [alert, zebra] of Object.entries(ALERT_COLORS_ZEBRA)) {
      for (const side of ["even", "odd"]) {
        this.add(`hyperlink_alert_${alert}_${side}`, {
          font_color: "#FFFFFF",
          underline: true,
          bold: true,
          bg_color: hex(zebra[side]),
          ...BORDER,
        });
      }
    }
    for (const [alert, zebra] of Object.entries(ALERT_COLORS_ZEBRA)) {
      for (const side of ["even", "odd"]) {
        this.add(`hyperlink_diferencia_${alert}_${side}`, {
          font_color: link,
          underline: true,
          align: "center",
          bg_color: hex(zebra[side]),
          ...BORDER,
        });
      }
    }
    this.add("currency", { num_format: currency, ...BORDER });
    this.add("plain", { ...BORDER });
    this.add("audit_number", { num_format: '$ #,##0.00;-$ #,##0.00;"OK"', ...BORDER });
    this.add("note_row", { bg_color: "#FFE6E6", ...BORDER });
    this.add("note_row_currency", { bg_color: "#FFE6E6", num_format: currency, ...BORDER });
    this.add("note_row_date", { bg_color: "#FFE6E6", num_format: EXCEL_STYLES.date_format, ...BORDER });
    this.add("legend_header", {
      bg_color: "#4472C4",
      font_color: "#FFFFFF",
      bold: true,
      font_size: 12,
      align: "center",
      valign: "vcenter",
      text_wrap: true,
      border: 1,
    });
    this.add("legend_item", { font_size: 11, align: "left", valign: "vcenter", text_wrap: true, border: 1 });
    this.add("legend_red", {
      bg_color: "#FF5050",
      font_size: 11,
      align: "left",
      valign: "vcenter",
      text_wrap: true,
      border: 1,
    });
    this.createConsolidadoFormats();
  }

  private createConsolidadoFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    for (const [section, colors] of Object.entries(CONSOLIDADO_COLORS)) {
      const s = section.toLowerCase();
      const base = { valign: "vcenter" };
      this.add(`consolidado_${s}_title`, {
        bold: true,
        font_size: 12,
        align: "center",
        ...base,
        bg_color: hex(colors.section_title),
        font_color: "#FFFFFF",
        border: 1,
      });
      this.add(`consolidado_${s}_header`, {
        bold: true,
        font_size: 11,
        align: "center",
        ...base,
        bg_color: hex(colors.column_header),
        border: 1,
      });
      this.add(`consolidado_${s}_row_even`, {
        font_size: 11,
        align: "left",
        ...base,
        bg_color: hex(colors.row_even),
        border: 1,
      });
      this.add(`consolidado_${s}_row_odd`, {
        font_size: 11,
        align: "left",
        ...base,
        bg_color: hex(colors.row_odd),
        border: 1,
      });
      this.add(`consolidado_${s}_highlight`, {
        bold: true,
        font_size: 11,
        align: "left",
        ...base,
        bg_color: hex(colors.highlight),
        border: 1,
      });
      this.add(`consolidado_${s}_value_even`, {
        num_format: currency,
        align: "right",
        ...base,
        bg_color: hex(colors.row_even),
        border: 1,
      });
      this.add(`consolidado_${s}_value_odd`, {
        num_format: currency,
        align: "right",
        ...base,
        bg_color: hex(colors.row_odd),
        border: 1,
      });
      this.add(`consolidado_${s}_value_highlight`, {
        bold: true,
        num_format: currency,
        align: "right",
        ...base,
        bg_color: hex(colors.highlight),
        border: 1,
      });
    }
    this.add("consolidado_period_title", {
      bold: true,
      font_size: 14,
      align: "center",
      valign: "vcenter",
      bg_color: "#1F4E79",
      font_color: "#FFFFFF",
      border: 2,
      border_color: "#0D3050",
    });
    this.add("listado_date_title", {
      bold: true,
      font_size: 12,
      align: "center",
      valign: "vcenter",
      bg_color: "#2E75B6",
      font_color: "#FFFFFF",
      border: 1,
      border_color: "#404040",
    });
    this.add("listado_legend_item", {
      font_size: 11,
      align: "left",
      valign: "vcenter",
      border: 1,
      border_color: "#404040",
    });
  }

  private createCombinedFormats(): void {
    const currency = EXCEL_STYLES.currency_format_cop;
    for (const section of Object.keys(SECTION_COLORS)) {
      for (const [alert, color] of Object.entries(ALERT_COLORS)) {
        const props: Props = { bg_color: hex(color), font_color: "#FFFFFF", bold: true };
        this.add(`alert_${alert}_${section}`, { ...props, ...BORDER });
        this.add(`alert_${alert}_${section}_currency`, { ...props, num_format: currency, ...BORDER });
      }
    }
  }

  getFormat(name: string): SpecFormat | undefined {
    return this.formats.get(name);
  }

  has(name: string): boolean {
    return this.formats.has(name);
  }

  private getOr(name: string): SpecFormat {
    return this.formats.get(name) ?? this.formats.get("plain")!;
  }

  getRowFormat(
    section: string,
    isOddRow: boolean,
    isCurrency = false,
    hasAlert: string | null = null,
    isHighlight = false,
    isAiu = false,
    isNoteRow = false,
    isDiscarded: string | null = null,
    isDate = false,
    alertSource = "invoice",
  ): SpecFormat {
    const suffix = isCurrency ? "_currency" : isDate ? "_date" : "";
    if (isDiscarded) return this.getOr(`discard_${isDiscarded}${suffix}`);
    if (hasAlert) {
      const rowType = isOddRow ? "odd" : "even";
      if (alertSource === "system") {
        if (isHighlight && this.formats.has(`warning_${section}_highlight`)) {
          return this.getOr(`warning_${section}_highlight${suffix}`);
        }
        const key = `warning_${section}_${rowType}${suffix}`;
        if (this.formats.has(key)) return this.formats.get(key)!;
        return this.getOr(`warning_${rowType}${suffix}`);
      }
      if (isHighlight && this.formats.has(`alert_${hasAlert}_${section}_highlight`)) {
        return this.getOr(`alert_${hasAlert}_${section}_highlight${suffix}`);
      }
      const key = `alert_${hasAlert}_${section}_${rowType}${suffix}`;
      if (this.formats.has(key)) return this.formats.get(key)!;
      return this.getOr(`alert_${hasAlert}_${rowType}${suffix}`);
    }
    if (isNoteRow) return this.getOr(`note_row${suffix}`);
    if (isAiu) return this.getOr(`aiu${suffix}`);
    if (isHighlight && this.formats.has(`highlight_${section}`)) {
      const hlType = isOddRow ? "highlight_odd" : "highlight_even";
      const key = `${hlType}_${section}${suffix}`;
      if (this.formats.has(key)) return this.formats.get(key)!;
      return this.getOr(`highlight_${section}${suffix}`);
    }
    const rowType = isOddRow ? "row_odd" : "row_even";
    return this.getOr(`${rowType}_${section}${suffix}`);
  }

  getHeaderFormat(section: string, isSectionHeader = false): SpecFormat {
    return this.getOr(isSectionHeader ? `section_header_${section}` : `column_header_${section}`);
  }

  listFormats(): string[] {
    return [...this.formats.keys()].sort();
  }

  /** name -> props, for parity checks against the Python registry. */
  dump(): Record<string, Props> {
    const out: Record<string, Props> = {};
    for (const [k, v] of this.formats) out[k] = v.props;
    return out;
  }
}
