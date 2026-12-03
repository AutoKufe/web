/**
 * Sample Excel shown on the landing page.
 *
 * Static data, ported from the approved prototype
 * (~/.claude/pages/autokufe-f3.html): the same sheet names, section bands and
 * column headers the core writer produces, so what the visitor explores is the
 * shape of the real output.
 */

export interface SampleSheet {
  sec: Array<[string, number]>;
  hd: string[];
  body: Array<Array<string | number>>;
  tot: Array<string | number> | null;
  num: Set<number>;
  sumcols?: Record<number, string>;
  formulas?: Record<string, string>;
  exo?: boolean;
  gen?: Set<number>;
}

type DocRow = [string, string, string | number, string, string, number, number];

const ING: DocRow[] = [
  ["02/11/2026", "FE", 1021, "Obras Medina SAS", "901.234.567", 3250000, 1],
  ["05/11/2026", "FE", 1022, "Juan P. Rojas", "80.145.902", 148000, 0],
  ["09/11/2026", "FE", 1023, "Constructora Ávila", "900.876.115", 5900000, 1],
  ["16/11/2026", "FE", 1024, "Hogar y Más", "901.552.008", 610400, 0],
  ["18/11/2026", "NC", 12, "Obras Medina SAS", "901.234.567", -250000, 1],
  ["21/11/2026", "FE", 1025, "Taller El Pistón", "71.334.210", 890000, 0],
  ["24/11/2026", "FE", 1026, "Constructora Ávila", "900.876.115", 4120000, 1],
  ["28/11/2026", "FE", 1027, "Hogar y Más", "901.552.008", 1375000, 0],
];

const EGR: DocRow[] = [
  ["03/11/2026", "FE", "8812", "Distribuidora Acerías", "900.112.884", 12400000, 1],
  ["07/11/2026", "FE", "A-551", "Pinturas del Valle", "805.023.117", 2180000, 1],
  ["10/11/2026", "DS", "DS-3", "Carlos Mena (flete)", "16.789.002", 350000, 0],
  ["14/11/2026", "FE", "9120", "Distribuidora Acerías", "900.112.884", 8760000, 1],
  ["20/11/2026", "FE", "E-77", "Emcali", "890.399.003", 412300, 0],
  ["26/11/2026", "FE", "3305", "Ferreléctricos SAS", "901.448.120", 3925000, 1],
];

const DOC_TYPE: Record<string, string> = {
  FE: "Factura electrónica",
  NC: "Nota crédito",
  DS: "Documento soporte",
};

/** Stable pseudo-CUFE so the server and the client render the same markup. */
function cufe(seed: number): string {
  let value = (seed * 2654435761 + 97) >>> 0;
  let out = "";
  for (let i = 0; i < 12; i++) {
    value = (Math.imul(value, 1103515245) + 12345) >>> 0;
    out += "0123456789abcdef"[(value >>> 16) & 15];
  }
  return `${out}…`;
}

function docSheet(rows: DocRow[], third: "RECEPTOR" | "EMISOR"): SampleSheet {
  const sec: Array<[string, number]> = [
    ["DOCUMENTO", 5],
    [third, 2],
    ["VALORES", 1],
    ["IMPUESTOS", 2],
    ["RETENCIONES", 2],
    ["TOTALES", 1],
  ];
  const who = third === "RECEPTOR" ? "Receptor" : "Emisor";
  const hd = [
    "Tipo de Documento",
    "CUFE/CUDE",
    "Prefijo",
    "Folio",
    "Fecha Emisión",
    `NIT ${who}`,
    `Nombre ${who}`,
    "Total Bruto Factura",
    "IVA 19%",
    "Total Impuestos",
    "Rete Fuente",
    "Rete ICA",
    "Total Documento",
  ];
  const num = new Set([7, 8, 9, 10, 11, 12]);
  const body = rows.map(([date, type, folio, name, nit, base, ica], i) => {
    const iva = Math.round(base * 0.19);
    const rf = type === "DS" ? 0 : Math.round(base * 0.025);
    const ri = ica ? Math.round(base * 0.00966) : 0;
    return [
      DOC_TYPE[type],
      cufe(i + (third === "RECEPTOR" ? 1 : 100)),
      type === "FE" ? "FV" : type,
      String(folio),
      date,
      nit,
      name,
      base,
      iva,
      iva,
      rf,
      ri,
      base + iva,
    ] as Array<string | number>;
  });
  const tot: Array<string | number> = [
    "Total noviembre",
    "",
    "",
    "",
    "",
    "",
    "",
    ...[7, 8, 9, 10, 11, 12].map((i) =>
      body.reduce((a, r) => a + (r[i] as number), 0),
    ),
  ];
  return {
    sec,
    hd,
    body,
    tot,
    num,
    sumcols: {
      7: "Total Bruto Factura",
      8: "IVA 19%",
      9: "Total Impuestos",
      10: "Rete Fuente",
      11: "Rete ICA",
      12: "Total Documento",
    },
  };
}

const SI = docSheet(ING, "RECEPTOR");
const SE = docSheet(EGR, "EMISOR");

const NOM: SampleSheet = (() => {
  const workers: Array<[string, string, number]> = [
    ["1.144.220.381", "Luisa F. Cárdenas", 1750905],
    ["94.512.770", "Hernán Ospina", 2100000],
    ["1.107.845.006", "Daniela Rivas", 1750905],
    ["16.920.334", "Jorge E. Muñoz", 3200000],
  ];
  const body = workers.map(([nit, name, salary]) => {
    const aux = salary <= 3501810 ? 249095 : 0;
    const dev = salary + aux;
    const ded = Math.round(salary * 0.08);
    return [
      "Nómina individual",
      "30/11/2026",
      nit,
      name,
      salary,
      aux,
      dev,
      ded,
      dev - ded,
    ] as Array<string | number>;
  });
  return {
    sec: [
      ["DOCUMENTO", 2],
      ["TRABAJADOR", 2],
      ["DEVENGADOS", 3],
      ["DEDUCCIONES", 1],
      ["TOTALES", 1],
    ],
    hd: [
      "Tipo de Documento",
      "Fecha Pago",
      "NIT Trabajador",
      "Nombre Trabajador",
      "Salario",
      "Auxilio Transporte",
      "Total Devengado",
      "Total Deducido",
      "Total Neto A Pagar",
    ],
    body,
    num: new Set([4, 5, 6, 7, 8]),
    tot: [
      "Total noviembre",
      "",
      "",
      "",
      ...[4, 5, 6, 7, 8].map((i) => body.reduce((a, r) => a + (r[i] as number), 0)),
    ],
    sumcols: {
      4: "Salario",
      6: "Total Devengado",
      7: "Total Deducido",
      8: "Total Neto A Pagar",
    },
  };
})();

const CON: SampleSheet = (() => {
  const g = (s: SampleSheet, i: number) => s.tot![i] as number;
  const rows: Array<Array<string | number>> = [
    ["Ingresos", g(SI, 7), g(SI, 8), g(SI, 12)],
    ["Egresos", g(SE, 7), g(SE, 8), g(SE, 12)],
  ];
  rows.push([
    "Diferencia",
    (rows[0][1] as number) - (rows[1][1] as number),
    (rows[0][2] as number) - (rows[1][2] as number),
    (rows[0][3] as number) - (rows[1][3] as number),
  ]);
  rows.push(["Rete Practicadas", "", "", g(SI, 10) + g(SI, 11)]);
  rows.push(["Rete a Favor", "", "", g(SE, 10) + g(SE, 11)]);
  return {
    sec: [["NOVIEMBRE 2026", 4]],
    hd: ["Concepto", "Base", "IVA", "Total"],
    body: rows,
    num: new Set([1, 2, 3]),
    tot: null,
    formulas: {
      Ingresos: "=SUMA(Ingresos[Total Bruto Factura])",
      Egresos: "=SUMA(Egresos[Total Bruto Factura])",
      Diferencia: "=B3-B4",
      "Rete Practicadas":
        "=SUMA(Ingresos[Rete Fuente])+SUMA(Ingresos[Rete ICA])",
      "Rete a Favor": "=SUMA(Egresos[Rete Fuente])+SUMA(Egresos[Rete ICA])",
    },
  };
})();

const PERSONS: Record<string, string[] | null> = {
  "Juan P. Rojas": ["Rojas", "", "Juan", "P."],
  "Taller El Pistón": null,
  "Carlos Mena (flete)": ["Mena", "", "Carlos", ""],
};

const ADDRESSES: Record<string, [string, string, string]> = {
  "901.234.567": ["Cl 10 # 43-12", "11", "001"],
  "80.145.902": ["Kr 7 # 22-40", "11", "001"],
  "900.876.115": ["Av 68 # 13-90", "11", "001"],
  "901.552.008": ["Cl 80 # 70-05", "11", "001"],
  "71.334.210": ["Cl 30 # 65-11", "05", "001"],
  "900.112.884": ["Cl 13 # 32-60", "11", "001"],
  "805.023.117": ["Cl 5 # 38-21", "76", "001"],
  "16.789.002": ["Kr 1 # 45-08", "76", "001"],
  "890.399.003": ["Av 2N # 10-70", "76", "001"],
  "901.448.120": ["Cl 17 # 68-44", "11", "001"],
};

function identity(nit: string, name: string): string[] {
  const person = PERSONS[name];
  const id = nit.replace(/\./g, "");
  return person
    ? ["13", id, ...person, ""]
    : ["31", id, "", "", "", "", name.replace(/ \(.*\)/, "")];
}

function byThird(rows: DocRow[]) {
  const map = new Map<string, { nit: string; name: string; rows: DocRow[] }>();
  for (const r of rows) {
    const key = r[4];
    if (!map.has(key)) map.set(key, { nit: key, name: r[3], rows: [] });
    map.get(key)!.rows.push(r);
  }
  return [...map.values()];
}

const F1001: SampleSheet = (() => {
  const hd = [
    "Concepto",
    "Tipo Documento",
    "Numero Identificacion",
    "Primer Apellido",
    "Segundo Apellido",
    "Primer Nombre",
    "Otros Nombres",
    "Razon Social",
    "Direccion",
    "Cod Dpto",
    "Cod Mun",
    "Pais",
    "Pago Deducible",
    "Pago No Deducible",
    "IVA Mayor Valor Deducible",
    "IVA Mayor Valor No Deducible",
    "Retencion Renta Practicada",
    "Retencion Renta Asumida",
    "Retencion IVA Regimen Comun",
    "Retencion IVA No Domiciliados",
  ];
  const body = byThird(EGR).map((g) => {
    const base = g.rows.reduce((a, r) => a + r[5], 0);
    const rf = g.rows.reduce(
      (a, r) => a + (r[1] === "DS" ? 0 : Math.round(r[5] * 0.025)),
      0,
    );
    return [
      "5016",
      ...identity(g.nit, g.name),
      ...ADDRESSES[g.nit],
      "169",
      base,
      0,
      0,
      0,
      rf,
      0,
      0,
      0,
    ] as Array<string | number>;
  });
  const tot: Array<string | number> = [
    "Total",
    ...Array(11).fill(""),
    ...[12, 13, 14, 15, 16, 17, 18, 19].map((i) =>
      body.reduce((a, r) => a + (r[i] as number), 0),
    ),
  ];
  return {
    sec: [["FORMATO 1001 · PAGOS Y RETENCIONES · AÑO GRAVABLE 2026", 20]],
    hd,
    body,
    tot,
    num: new Set([12, 13, 14, 15, 16, 17, 18, 19]),
    exo: true,
    gen: new Set([0, 13, 14, 15, 17, 19]),
    sumcols: { 12: "Pago Deducible", 16: "Retencion Renta Practicada" },
  };
})();

const F1007: SampleSheet = (() => {
  const hd = [
    "Concepto",
    "Tipo Documento",
    "Numero Identificacion",
    "Primer Apellido",
    "Segundo Apellido",
    "Primer Nombre",
    "Otros Nombres",
    "Razon Social",
    "Pais",
    "Ingreso Bruto",
    "Devoluciones Descuentos",
  ];
  const body = byThird(ING).map((g) => {
    const gross = g.rows.filter((r) => r[5] > 0).reduce((a, r) => a + r[5], 0);
    const refunds = -g.rows.filter((r) => r[5] < 0).reduce((a, r) => a + r[5], 0);
    return [
      "4001",
      ...identity(g.nit, g.name),
      "169",
      gross,
      refunds,
    ] as Array<string | number>;
  });
  const tot: Array<string | number> = [
    "Total",
    ...Array(8).fill(""),
    ...[9, 10].map((i) => body.reduce((a, r) => a + (r[i] as number), 0)),
  ];
  return {
    sec: [["FORMATO 1007 · INGRESOS RECIBIDOS · AÑO GRAVABLE 2026", 11]],
    hd,
    body,
    tot,
    num: new Set([9, 10]),
    exo: true,
    gen: new Set([0]),
    sumcols: { 9: "Ingreso Bruto", 10: "Devoluciones Descuentos" },
  };
})();

export const SAMPLE_SHEETS: Record<string, SampleSheet> = {
  Ingresos: SI,
  Egresos: SE,
  Nominas: NOM,
  Consolidado: CON,
  "F1001-Pagos y Retenciones": F1001,
  "F1007-Ingresos": F1007,
};

export const EXOGENA_FORMS: Array<[string, string, string]> = [
  ["1001", "Pagos y retenciones", "pagos a proveedores, por tercero"],
  ["1003", "Retenciones que te practicaron", "lo que tus clientes te retuvieron"],
  ["1005", "IVA descontable", "IVA de tus compras"],
  ["1006", "IVA generado", "IVA de tus ventas"],
  ["1007", "Ingresos recibidos", "ventas por cliente, con devoluciones"],
  ["2276", "Rentas de trabajo y pensiones", "desde la nómina electrónica"],
];

export const PLANS = [
  {
    name: "Básico",
    who: "contador independiente",
    clients: 5,
    docsMonth: 500,
    docsYear: 6000,
    price: 69000,
  },
  {
    name: "Profesional",
    who: "oficina pequeña",
    clients: 15,
    docsMonth: 1700,
    docsYear: 20000,
    price: 199000,
  },
  {
    name: "Firma",
    who: "firma con muchos clientes",
    clients: 50,
    docsMonth: 5000,
    docsYear: 60000,
    price: 449000,
    recommended: true,
  },
];
