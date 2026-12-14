// Quatro experiências públicas sobre a mesma aplicação (mesmo Supabase, CRM e Hub).
// Cada marca tem um subdomínio próprio. Enquanto o DNS não existir, as rotas do domínio principal fazem o papel (prévia
// equivalente). Quando os subdomínios estiverem apontados, ligar VITE_BRAND_HOSTS=on: os links passam a apontar para eles e
// a função de borda redireciona as rotas antigas, para não haver duas versões indexáveis.

export type Brand = "group" | "care" | "performance" | "academy";

export const APEX = "hpfisioterapia.com.br";
/** Caminho de cada marca no domínio principal (prévia equivalente). */
export const BRAND_PATH: Record<Brand, string> = { group: "/", care: "/care", performance: "/performance", academy: "/academy" };
export const PARTNERSHIP_URL = "https://partners.hpfisioterapia.com.br/performance/tennis/partnership/";

export const HOSTS_LIVE = import.meta.env.VITE_BRAND_HOSTS === "on";

export function brandOfHost(host: string): Brand | null {
  const sub = /^(care|performance|academy)\./.exec(host.toLowerCase())?.[1];
  return (sub as Brand | undefined) ?? null;
}

export const currentHostBrand = () => (typeof window === "undefined" ? null : brandOfHost(window.location.hostname));

/** Só os parâmetros de campanha atravessam de uma marca para outra; nunca nome, telefone ou e-mail. */
const campaignQuery = () => {
  if (typeof window === "undefined") return "";
  const keep = new URLSearchParams([...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith("utm_") || k === "p"));
  const q = keep.toString();
  return q ? `?${q}` : "";
};

/** Endereço de uma marca: subdomínio quando ligado, caminho equivalente no domínio principal caso contrário. */
export function brandHref(brand: Brand, hash = ""): string {
  const onSub = currentHostBrand() !== null;
  if (HOSTS_LIVE || onSub) {
    const host = brand === "group" ? APEX : `${brand}.${APEX}`;
    if (typeof window !== "undefined" && window.location.hostname === host) return `/${hash}`;
    return `https://${host}/${campaignQuery()}${hash}`;
  }
  return `${BRAND_PATH[brand]}${campaignQuery()}${hash}`;
}

/** Áreas com login e fluxos de captação ficam no domínio principal (a sessão não passa de um subdomínio para outro). */
export function appHref(path: string): string {
  return currentHostBrand() ? `https://${APEX}${path}` : path;
}
