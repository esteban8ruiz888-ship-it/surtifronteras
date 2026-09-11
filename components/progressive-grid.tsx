"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const PAGE_SIZE = 24;

/**
 * Grilla que muestra los productos de a tandas: arranca con 24 y agrega 24
 * más cuando el cliente se acerca al final. Así el celular no tiene que
 * dibujar cientos de tarjetas (y fotos) de golpe al abrir la tienda.
 *
 * Para volver a la primera tanda (al cambiar búsqueda o categoría), quien la
 * usa le pasa una `key` distinta y React la reinicia.
 */
export function ProgressiveGrid<T>({
  items,
  renderItem,
  className,
}: {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  className: string;
}) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const hasMore = items.length > visibleCount;
  const remaining = items.length - visibleCount;

  const loadMore = useCallback(() => {
    setVisibleCount((n) => n + PAGE_SIZE);
  }, []);

  const sentinelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    // Empieza a cargar la siguiente tanda un poco antes de llegar al final.
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // visibleCount: se vuelve a observar después de cada tanda, así si el
    // final sigue a la vista (pantallas altas) se carga la siguiente sola.
  }, [hasMore, loadMore, visibleCount]);

  return (
    <>
      <div className={className}>
        {items.slice(0, visibleCount).map((item, i) => renderItem(item, i))}
      </div>
      {hasMore && (
        // Botón de respaldo: la carga es automática al scrollear, pero si el
        // navegador no la soporta el cliente igual puede ver el resto.
        <button
          ref={sentinelRef}
          type="button"
          onClick={loadMore}
          className="mx-auto mt-5 block cursor-pointer rounded-full border border-warm-border bg-white px-5 py-2.5 text-[13.5px] font-semibold text-navy hover:border-navy"
        >
          Ver más productos ({remaining})
        </button>
      )}
    </>
  );
}
