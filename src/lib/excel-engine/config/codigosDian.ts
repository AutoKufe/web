// Port of core/excel_engine/config/codigos_dian.py (the tables the Excel assembly uses).

export const TIPOS_IMPUESTOS: Record<string, string> = {
  "01": "IVA",
  "02": "IC",
  "03": "ICA",
  "04": "INC",
  "08": "IC Porcentual",
  "20": "FtoHorticultura",
  "21": "Timbre",
  "22": "INC Bolsas",
  "23": "INCarbono",
  "24": "INCombustibles",
  "25": "Sobretasa Combustibles",
  "26": "Sordicom",
  "30": "IC Datos",
  "32": "ICL",
  "34": "IBUA",
  "35": "ICUI",
  "36": "ADV",
  "05": "ReteICA",
  "06": "ReteFuente",
  "07": "ReteIVA"
};

export const ORDEN_IMPUESTOS: string[] = [
  "IVA",
  "IC",
  "IC Porcentual",
  "ICA",
  "INC",
  "FtoHorticultura",
  "Timbre",
  "INC Bolsas",
  "INCarbono",
  "INCombustibles",
  "Sobretasa Combustibles",
  "Sordicom",
  "IC Datos",
  "ICL",
  "IBUA",
  "ICUI",
  "ADV",
  "ReteFuente",
  "ReteIVA",
  "ReteICA"
];
