import Image from "next/image";
import {
  AVAILABILITY_META,
  effectiveUnit,
  formatPrice,
  hasPromo,
  presentationLabel,
  qtyHint,
  qtyStep,
  unitWithCount,
  type Product,
} from "@/lib/store-data";
import { ImageSlot } from "./image-slot";
import { QtyInput } from "./qty-input";

export function ProductCard({
  product,
  categoryLabel,
  categoryColor,
  qty,
  inCart,
  onInc,
  onDec,
  onSetQty,
  onAdd,
  eager = false,
}: {
  product: Product;
  categoryLabel: string;
  categoryColor: string;
  qty: number;
  inCart: boolean;
  /** Cargar la foto de inmediato (solo las primeras tarjetas de la página). */
  eager?: boolean;
  onInc: () => void;
  onDec: () => void;
  /** Cantidad escrita a mano en el campo (sin tener que apretar "+"). */
  onSetQty: (qty: number) => void;
  onAdd: () => void;
}) {
  const av = AVAILABILITY_META[product.availability];
  const addable = product.availability === "available";
  const pres = presentationLabel(product);
  const meta = [pres, product.flavor].filter(Boolean).join(" · ");
  const unitLabel = effectiveUnit(product);
  const priceSuffix = unitWithCount(product);

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-[18px] border border-warm-border bg-white shadow-[0_6px_18px_rgba(10,42,120,0.06)] ${
        addable ? "" : "opacity-95"
      }`}
    >
      <div className="relative aspect-[4/3] w-full bg-slot">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1180px) 33vw, 280px"
            loading={eager ? "eager" : "lazy"}
            className="object-cover"
          />
        ) : (
          <ImageSlot label="Foto del producto" />
        )}
        {product.availability !== "available" && (
          <span
            className="absolute left-2 top-2 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold shadow-sm"
            style={{ color: av.color }}
          >
            {av.emoji} {av.label}
          </span>
        )}
        {hasPromo(product) && (
          <span className="absolute right-2 top-2 rounded-full bg-brand-red px-2.5 py-1 text-[10px] font-extrabold uppercase text-white shadow-sm">
            Promo
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <span
          className="w-fit self-start rounded-full px-[10px] py-1 text-[10.5px] font-extrabold uppercase tracking-[0.04em] text-white"
          style={{ backgroundColor: categoryColor }}
        >
          {categoryLabel}
        </span>
        {product.brand && (
          <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-gold">
            {product.brand}
          </span>
        )}
        <span className="text-[15.5px] font-bold leading-[1.25] text-ink">
          {product.name}
        </span>
        {meta && <span className="text-[12.5px] text-muted">{meta}</span>}
        <span className="font-heading mt-0.5 text-[19px] font-bold text-brand-red">
          {formatPrice(product.price)}
          <span className="ml-1 text-[11px] font-semibold text-muted">/ {priceSuffix}</span>
        </span>

        {addable ? (
          <>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <button
                onClick={onDec}
                aria-label="Disminuir cantidad"
                className="h-[30px] w-[30px] cursor-pointer rounded-[8px] border border-stepper bg-cream text-[16px] font-bold text-navy"
              >
                –
              </button>
              <QtyInput
                value={qty}
                step={qtyStep(product)}
                onChange={onSetQty}
                className="h-[30px] w-11"
              />
              <button
                onClick={onInc}
                aria-label="Aumentar cantidad"
                className="h-[30px] w-[30px] cursor-pointer rounded-[8px] border border-stepper bg-cream text-[16px] font-bold text-navy"
              >
                +
              </button>
              {qtyHint(qty, unitLabel) && (
                <span className="text-[11px] italic text-muted">{qtyHint(qty, unitLabel)}</span>
              )}
            </div>
            <button
              onClick={() => {
                // Cierra el teclado del celular si quedó abierto en la cantidad.
                (document.activeElement as HTMLElement | null)?.blur();
                onAdd();
              }}
              className={`mt-1.5 w-full cursor-pointer rounded-[12px] px-3 py-[11px] text-[13.5px] font-extrabold text-white transition-colors duration-200 ${
                inCart ? "bg-added" : "bg-navy"
              }`}
            >
              {inCart ? "En el carrito ✓" : "Añadir al carrito"}
            </button>
          </>
        ) : (
          <div
            className="mt-auto rounded-[12px] border border-warm-border bg-cream px-3 py-[11px] text-center text-[13px] font-extrabold"
            style={{ color: av.color }}
          >
            {av.emoji} {av.label}
          </div>
        )}
      </div>
    </div>
  );
}
