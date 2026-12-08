/**
 * xl/styles.xml from the spec's xlsxwriter format properties.
 *
 * Fonts, fills, borders and number formats are deduplicated by their XML;
 * a cell style (xf) is created only for the formats cells actually use.
 */

import { escapeAttr } from "./xml";

type Props = Record<string, unknown>;

const BORDER_STYLES: Record<number, string> = {
  1: "thin",
  2: "medium",
  3: "dashed",
  4: "dotted",
  5: "thick",
  6: "double",
  7: "hair",
};

const H_ALIGN: Record<string, string> = {
  left: "left",
  center: "center",
  right: "right",
  fill: "fill",
  justify: "justify",
  center_across: "centerContinuous",
  distributed: "distributed",
};

const V_ALIGN: Record<string, string> = {
  top: "top",
  vcenter: "center",
  vjustify: "justify",
  bottom: "bottom",
  vdistributed: "distributed",
};

// Built-in number formats whose code is unambiguous across locales.
const BUILTIN_NUM_FMTS: Record<string, number> = {
  General: 0,
  "0": 1,
  "0.00": 2,
  "#,##0": 3,
  "#,##0.00": 4,
  "0%": 9,
  "0.00%": 10,
  "0.00E+00": 11,
  "@": 49,
};

const DEFAULT_FONT =
  '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>';

function argb(hex: unknown): string {
  return "FF" + String(hex).replace("#", "").toUpperCase();
}

class Pool {
  readonly items: string[] = [];
  private readonly ids = new Map<string, number>();

  constructor(initial: string[]) {
    for (const xml of initial) this.add(xml);
  }

  add(xml: string): number {
    let id = this.ids.get(xml);
    if (id === undefined) {
      id = this.items.length;
      this.items.push(xml);
      this.ids.set(xml, id);
    }
    return id;
  }
}

export class StyleSheet {
  private readonly fonts = new Pool([DEFAULT_FONT]);
  private readonly fills = new Pool([
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ]);
  private readonly borders = new Pool(["<border><left/><right/><top/><bottom/><diagonal/></border>"]);
  private readonly numFmts: string[] = [];
  private readonly numFmtIds = new Map<string, number>();
  private readonly xfs = new Pool(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
  private readonly xfByFormat: (number | undefined)[] = [];
  private readonly dateXfByFormat: (number | undefined)[] = [];
  private defaultDateXf: number | undefined;

  constructor(
    private readonly formats: Props[],
    private readonly defaultDateFormat: string,
  ) {}

  /** Cell style index for a spec cell (date cells always carry a date number format). */
  xfFor(fmtId: number | null, isDate: boolean): number {
    if (fmtId === null) {
      if (!isDate) return 0;
      if (this.defaultDateXf === undefined) {
        this.defaultDateXf = this.buildXf({ num_format: this.defaultDateFormat });
      }
      return this.defaultDateXf;
    }
    const props = this.formats[fmtId];
    if (props === undefined) throw new Error(`unknown format id ${fmtId}`);
    if (isDate && !("num_format" in props)) {
      let xf = this.dateXfByFormat[fmtId];
      if (xf === undefined) {
        xf = this.buildXf({ ...props, num_format: this.defaultDateFormat });
        this.dateXfByFormat[fmtId] = xf;
      }
      return xf;
    }
    let xf = this.xfByFormat[fmtId];
    if (xf === undefined) {
      xf = this.buildXf(props);
      this.xfByFormat[fmtId] = xf;
    }
    return xf;
  }

  private numFmtId(code: string): number {
    const builtin = BUILTIN_NUM_FMTS[code];
    if (builtin !== undefined) return builtin;
    let id = this.numFmtIds.get(code);
    if (id === undefined) {
      id = 164 + this.numFmts.length;
      this.numFmts.push(code);
      this.numFmtIds.set(code, id);
    }
    return id;
  }

  /** xlsxwriter format properties -> xf XML, registered in the pools. Unknown keys throw. */
  private buildXf(props: Props): number {
    let bold = false;
    let italic = false;
    let underline = 0;
    let fontColor: string | undefined;
    let fontSize = 11;
    let fontName = "Calibri";
    let bgColor: string | undefined;
    let border = 0;
    let borderColor: string | undefined;
    let horizontal: string | undefined;
    let vertical: string | undefined;
    let wrap = false;
    let numFmt = 0;

    for (const [key, value] of Object.entries(props)) {
      switch (key) {
        case "bold":
          bold = Boolean(value);
          break;
        case "italic":
          italic = Boolean(value);
          break;
        case "underline":
          underline = value ? Number(value) : 0;
          break;
        case "font_color":
          fontColor = argb(value);
          break;
        case "font_size":
          fontSize = Number(value);
          break;
        case "font_name":
          fontName = String(value);
          break;
        case "bg_color":
          bgColor = argb(value);
          break;
        case "pattern":
          if (Number(value) !== 1) throw new Error(`unsupported pattern ${value}`);
          break;
        case "border":
          border = Number(value);
          break;
        case "border_color":
          borderColor = argb(value);
          break;
        case "align":
          horizontal = H_ALIGN[String(value)];
          break;
        case "valign":
          vertical = V_ALIGN[String(value)];
          break;
        case "text_wrap":
          wrap = Boolean(value);
          break;
        case "num_format":
          numFmt = this.numFmtId(String(value));
          break;
        default:
          throw new Error(`unsupported format property ${key}`);
      }
    }

    let font = "<font>";
    if (bold) font += "<b/>";
    if (italic) font += "<i/>";
    if (underline) font += underline === 2 ? '<u val="double"/>' : "<u/>";
    font += `<sz val="${fontSize}"/>`;
    font += fontColor ? `<color rgb="${fontColor}"/>` : '<color theme="1"/>';
    font += `<name val="${escapeAttr(fontName)}"/><family val="2"/>`;
    if (fontName === "Calibri") font += '<scheme val="minor"/>';
    font += "</font>";
    const fontId = this.fonts.add(font);

    const fillId = bgColor
      ? this.fills.add(
          `<fill><patternFill patternType="solid"><fgColor rgb="${bgColor}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;

    let borderId = 0;
    const borderStyle = BORDER_STYLES[border];
    if (borderStyle) {
      const color = borderColor ? `<color rgb="${borderColor}"/>` : '<color auto="1"/>';
      const side = (tag: string) => `<${tag} style="${borderStyle}">${color}</${tag}>`;
      borderId = this.borders.add(
        `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`,
      );
    }

    let alignment = "";
    if (horizontal || vertical || wrap) {
      alignment = "<alignment";
      if (horizontal) alignment += ` horizontal="${horizontal}"`;
      if (vertical) alignment += ` vertical="${vertical}"`;
      if (wrap) alignment += ' wrapText="1"';
      alignment += "/>";
    }

    let xf = `<xf numFmtId="${numFmt}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"`;
    if (numFmt) xf += ' applyNumberFormat="1"';
    if (fontId) xf += ' applyFont="1"';
    if (fillId) xf += ' applyFill="1"';
    if (borderId) xf += ' applyBorder="1"';
    xf += alignment ? ` applyAlignment="1">${alignment}</xf>` : "/>";
    return this.xfs.add(xf);
  }

  toXml(): string {
    let xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (this.numFmts.length) {
      xml += `<numFmts count="${this.numFmts.length}">`;
      this.numFmts.forEach((code, i) => {
        xml += `<numFmt numFmtId="${164 + i}" formatCode="${escapeAttr(code)}"/>`;
      });
      xml += "</numFmts>";
    }
    xml += `<fonts count="${this.fonts.items.length}">${this.fonts.items.join("")}</fonts>`;
    xml += `<fills count="${this.fills.items.length}">${this.fills.items.join("")}</fills>`;
    xml += `<borders count="${this.borders.items.length}">${this.borders.items.join("")}</borders>`;
    xml += '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>';
    xml += `<cellXfs count="${this.xfs.items.length}">${this.xfs.items.join("")}</cellXfs>`;
    xml += '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>';
    xml += '<dxfs count="0"/>';
    xml += '<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>';
    xml += "</styleSheet>";
    return xml;
  }
}
