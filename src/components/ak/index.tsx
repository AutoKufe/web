"use client";

/**
 * Shared pieces of the AutoKufe design system (web/DESIGN.md):
 * Post-it, coverage strip, legend, chip button and the pricing ledger.
 */

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  LEGEND,
  MONTHS_SHORT,
  STATUS_LABEL,
  type CoverageMonth,
  monthIndex,
  shortCell,
  statusTitle,
} from "@/lib/ak/coverage";

export interface PostItLine {
  key: string;
  name: string;
  value: string;
  tone: "ok" | "go" | "wt";
  onClick?: () => void;
}

export function PostIt({
  title,
  lines,
  emptyText = "Nada bajando ahora.",
  footer,
}: {
  title: string;
  lines: PostItLine[];
  emptyText?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="ak-postit">
      <h3>{title}</h3>
      {lines.length === 0 ? (
        <p className="empty">{emptyText}</p>
      ) : (
        <ul>
          {lines.map((l) => (
            <li
              key={l.key}
              className={l.onClick ? "click" : undefined}
              onClick={l.onClick}
            >
              <span>{l.name}</span>
              <span className={l.tone}>{l.value}</span>
            </li>
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}

/**
 * 12 squares, one per month of a year. At 390px the stylesheet wraps it into
 * two rows of six, with the month initial still under each square.
 */
export function CoverageStrip({
  months,
  dimOutside,
  style,
}: {
  months: CoverageMonth[];
  dimOutside?: (m: CoverageMonth) => boolean;
  style?: React.CSSProperties;
}) {
  return (
    <div className="ak-cov" style={style}>
      {months.map((m) => (
        <span
          key={m.month}
          className={`c-${m.status}`}
          title={statusTitle(m)}
          style={dimOutside?.(m) ? { opacity: 0.25 } : undefined}
        >
          {MONTHS_SHORT[monthIndex(m.month)].charAt(0).toUpperCase()}
        </span>
      ))}
    </div>
  );
}

export function CoverageLegend() {
  return (
    <div className="ak-legend">
      {LEGEND.map(([status, label]) => (
        <span key={status}>
          <i className={`c-${status}`} />
          {label}
        </span>
      ))}
      <span style={{ color: "var(--mute)" }}>
        según los listados que subiste
      </span>
    </div>
  );
}

/** Chip next to the name of an imported pseudo-entity. */
export function TestDataChip() {
  return (
    <span className="ak-pill test" title="Entidad importada, no es un cliente real">
      datos de prueba
    </span>
  );
}

export function statusText(m: CoverageMonth): string {
  return STATUS_LABEL[m.status];
}

/** Chip button on a dark band that opens a panel over the page. */
export function ChipPanelButton({
  label,
  detail,
  action = "ver cuáles ›",
  children,
  title,
}: {
  label: string;
  detail: string;
  action?: string;
  children: ReactNode;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="ak-chip-dark" type="button" onClick={() => setOpen(true)}>
        <b>{label}</b> · {detail} <span>{action}</span>
      </button>
      {open ? (
        <Overlay onClose={() => setOpen(false)}>
          <div className="ak-panel">
            <button
              className="x"
              type="button"
              aria-label="Cerrar"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
            <h3>{title}</h3>
            {children}
          </div>
        </Overlay>
      ) : null}
    </>
  );
}

export function Overlay({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div
      className="ak-ov"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

export interface Plan {
  name: string;
  who: string;
  clients: number;
  docsMonth: number;
  docsYear: number;
  price: number;
  recommended?: boolean;
}

function money(n: number): string {
  return `$${Math.round(n).toLocaleString("es-CO")}`;
}

/** Pricing ledger: one paper sheet, one row per plan (DESIGN.md). */
export function Ledger({
  plans,
  mode,
  ctaHref,
}: {
  plans: Plan[];
  mode: "m" | "a";
  ctaHref: string;
}) {
  return (
    <div className="ak-ledger">
      <div className="lrow hd">
        <span>Plan</span>
        <span>Clientes</span>
        <span>Documentos</span>
        <span>Precio</span>
        <span />
      </div>
      {plans.map((p) => (
        <div key={p.name} className={`lrow ${p.recommended ? "star" : ""}`}>
          <div className="pl">
            {p.name}
            <small>{p.who}</small>
          </div>
          <div className="cl">
            <b>{p.clients}</b>
            <span>clientes</span>
          </div>
          <div className="dc">
            {mode === "m"
              ? `${p.docsMonth.toLocaleString("es-CO")} docs al mes`
              : `${p.docsYear.toLocaleString("es-CO")} docs al año`}
          </div>
          <div className="pr">
            {mode === "m" ? (
              <>
                <b>{money(p.price)}</b>
                <span>
                  al mes · {money(p.price / p.clients)} por cliente
                </span>
              </>
            ) : (
              <>
                <b>{money(p.price * 10)}</b>
                <span>al año · equivale a {money((p.price * 10) / 12)} al mes</span>
              </>
            )}
          </div>
          <a className="go" href={ctaHref}>
            Empezar
          </a>
        </div>
      ))}
    </div>
  );
}
