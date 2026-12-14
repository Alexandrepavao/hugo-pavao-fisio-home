import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { COLUMNS, proposalUrl, type Proposal } from "./proposals";

/** Parcerias geradas, abaixo das páginas. Quem não tem acesso vê a lista vazia e a seção some. */
export const PartnershipList = () => {
  const [rows, setRows] = useState<Proposal[]>([]);
  useEffect(() => {
    supabase.from("partner_proposals").select(COLUMNS).order("updated_at", { ascending: false }).then(({ data }) => setRows((data ?? []) as Proposal[]));
  }, []);
  if (!rows.length) return null;
  return (
    <section className="mt-10">
      <h2 className="text-xl text-foreground mb-3">Parcerias</h2>
      <div className="overflow-x-auto hp-card">
        <table className="w-full text-[15px]">
          <thead><tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b border-border"><th className="p-3">Empresa</th><th className="p-3">Endereço</th><th className="p-3">Estado</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-b border-border last:border-0">
              <td className="p-3"><Link to={`/admin/paginas/parcerias/${r.id}`} className="text-foreground underline-offset-2 hover:underline">{r.name}</Link></td>
              <td className="p-3 text-muted-foreground">{r.published ? <a href={proposalUrl(r.slug)} target="_blank" rel="noreferrer" className="hover:underline">/performance/parcerias/{r.slug}</a> : `/performance/parcerias/${r.slug}`}</td>
              <td className="p-3">{r.published ? "No ar" : "Desativada"}{r.data?.draft !== false ? " · preliminar" : ""}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
};
