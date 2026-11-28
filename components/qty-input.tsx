"use client";

import { useState } from "react";
import { formatQty, normalizeQty } from "@/lib/store-data";

/** Lee lo que escribió el cliente: acepta "40", "2.5" o "2,5". */
function parseQty(text: string): number | null {
  const n = parseFloat(text.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Cantidad editable: el cliente puede tocar el número y escribir "40" en vez
 * de apretar "+" cuarenta veces. Cada valor válido se aplica mientras escribe
 * (redondeado a caja entera o media caja); al salir del campo se muestra el
 * valor final.
 */
export function QtyInput({
  value,
  step,
  onChange,
  className,
}: {
  value: number;
  /** 0.5 si el producto admite media caja, 1 si no. */
  step: number;
  onChange: (qty: number) => void;
  className: string;
}) {
  // null = no se está editando: se muestra el valor real.
  const [text, setText] = useState<string | null>(null);
  const [prevValue, setPrevValue] = useState(value);

  // Si la cantidad cambió por otra vía mientras el campo sigue con foco
  // ("Añadir al carrito" la vuelve a 1, o se tocó "+"/"–"), se muestra la
  // real. Pasa en iPhone: tocar un botón no le quita el foco al campo.
  if (value !== prevValue) {
    setPrevValue(value);
    const typed = text === null ? null : parseQty(text);
    if (text !== null && (typed === null || normalizeQty(step, typed) !== value)) {
      setText(null);
    }
  }

  return (
    <input
      type="text"
      inputMode={step < 1 ? "decimal" : "numeric"}
      enterKeyHint="done"
      aria-label="Cantidad"
      value={text ?? formatQty(value)}
      onFocus={(e) => {
        setText(formatQty(value));
        e.currentTarget.select();
      }}
      onChange={(e) => {
        // Se acepta el separador decimal siempre: si el producto no admite
        // media caja, "2.5" se redondea a 3 (borrar el punto daría 25).
        const t = e.target.value.replace(/[^\d.,]/g, "");
        setText(t);
        const n = parseQty(t);
        if (n != null) onChange(n);
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      // 16px: en iPhone un campo con letra más chica hace zoom al tocarlo.
      className={`rounded-[8px] border border-stepper bg-white text-center text-[16px] font-bold text-ink outline-none focus:border-navy ${className}`}
    />
  );
}
