import { Storefront } from "@/components/storefront";
import { getAboutImageUrl, getProducts } from "@/lib/db";

// La portada se sirve cacheada desde el CDN (rápida en celulares con internet
// lento). Los guardados del panel llaman revalidatePath("/"), así que los
// cambios se ven al instante; los 5 minutos son solo una red de seguridad.
export const revalidate = 300;

export default async function Home() {
  const [products, aboutImageUrl] = await Promise.all([
    getProducts(),
    getAboutImageUrl(),
  ]);
  return <Storefront products={products} aboutImageUrl={aboutImageUrl} />;
}
