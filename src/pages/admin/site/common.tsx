// Peças comuns da administração de eventos e captação do site.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { Badge, btnGhost, errText, State, Table, Td, useMsg, Msg, type Tone } from "@/lib/ui";
import { ALL_INTERESTS, DETAIL_OPTIONS, type CaptureMode, type EventContent, type EventSettings } from "@/site/data";

export interface Campaign {
  id: string; unit_id: string; slug: string; name: string; status: "draft" | "published" | "closed"; capture_mode: CaptureMode;
  starts_on: string | null; ends_on: string | null; location: string | null; channel: string | null; partner_name: string | null;
  content: EventContent; settings: EventSettings; published_at: string | null; created_at: string;
}
export const STATUS: Record<Campaign["status"], [string, Tone]> = { draft: ["Rascunho", "warning"], published: ["Publicado", "success"], closed: ["Encerrado", "neutral"] };
export const publicUrl = (slug: string, code?: string) =>
  `${window.location.origin}${slug === "heart" ? "/go/heart" : `/eventos/${slug}`}${code ? `?p=${code}&utm_source=${code}&utm_medium=qr&utm_campaign=${slug}` : ""}`;
export const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const interestLabel = (id: string) => ALL_INTERESTS.find((i) => i.id === id)?.label ?? id;
const detailLabel = (key: string, value: string) => (DETAIL_OPTIONS as Record<string, [string, string][]>)[key]?.find(([v]) => v === value)?.[1] ?? value;
const phoneFmt = (p: string) => p.replace(/^\+?55(?=\d{10,11}$)/, "");

interface Submission {
  id: string; created_at: string; full_name: string; email: string | null; phone: string; city: string | null; state_uf: string | null; interests: string[];
  details: Record<string, string>; marketing_consent: boolean; link_code: string | null; utm: Record<string, string>; crm_status: "pending" | "done" | "error";
  crm_error: string | null; new_contact: boolean | null; needs_review: boolean; resubmissions: number;
  campaign: { name: string; slug: string } | null;
  opps: { front: string; created: boolean; opportunity: { id: string; pipeline_id: string } | null }[];
}
const FRONT: Record<string, string> = { care: "HP Care", performance: "Performance", academy: "Academy", parceria: "Parceria", group: "HP Group" };

/** Envios do formulário: quem chegou, de onde, com quais interesses e se entrou no CRM. */
export const Submissions = ({ campaignId }: { campaignId?: string }) => {
  const qc = useQueryClient();
  const [onlyPending, setOnlyPending] = useState(false);
  const [msg, m] = useMsg();
  const key = ["site-submissions", campaignId ?? "all", onlyPending];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      let q = supabase.from("site_submissions")
        .select("id, created_at, full_name, email, phone, city, state_uf, interests, details, marketing_consent, link_code, utm, crm_status, crm_error, new_contact, needs_review, resubmissions, campaign:site_campaigns(name, slug), opps:site_submission_opportunities(front, created, opportunity:opportunities(id, pipeline_id))")
        .order("created_at", { ascending: false }).limit(200);
      if (campaignId) q = q.eq("campaign_id", campaignId);
      if (onlyPending) q = q.neq("crm_status", "done");
      const { data, error } = await q; if (error) throw error;
      return data as unknown as Submission[];
    },
  });
  const retry = async (id: string) => {
    const { data, error } = await supabase.rpc("site_submission_retry", { p_id: id });
    if (error) m.err(errText(error)); else if (data === "done") m.ok("Contato registrado no CRM."); else m.err("Ainda não foi possível registrar no CRM. Veja o motivo na linha.");
    void qc.invalidateQueries({ queryKey: ["site-submissions"] });
  };
  return (
    <div>
      <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />Mostrar só o que ainda não entrou no CRM</label>
      <Msg m={msg} />
      <State loading={list.isLoading} error={list.error} empty={list.data?.length === 0} emptyText={onlyPending ? "Nenhuma pendência de integração." : "Nenhum contato recebido ainda."} />
      {!!list.data?.length && (
        <Table head={["Quando", "Contato", "Interesses", "Origem", "CRM"]}>
          {list.data.map((s) => (
            <tr key={s.id}>
              <Td className="whitespace-nowrap">{when(s.created_at)}{s.resubmissions > 0 && <span className="block text-xs text-muted-foreground">reenviado {s.resubmissions}×</span>}</Td>
              <Td>
                <span className="block font-medium">{s.full_name}</span>
                <span className="block text-xs text-muted-foreground">{phoneFmt(s.phone)}{s.email ? ` · ${s.email}` : ""}</span>
                <span className="block text-xs text-muted-foreground">{[s.city, s.state_uf].filter(Boolean).join("/")}</span>
              </Td>
              <Td>
                <span className="flex flex-wrap gap-1">{s.interests.map((i) => <Badge key={i} tone="info">{interestLabel(i)}</Badge>)}</span>
                {Object.entries(s.details).map(([k, v]) => <span key={k} className="block text-xs text-muted-foreground mt-1">{detailLabel(k, v)}</span>)}
                <span className="block text-xs text-muted-foreground mt-1">{s.marketing_consent ? "Aceitou novidades e ofertas" : "Sem consentimento promocional"}</span>
              </Td>
              <Td>
                <span className="block">{s.campaign?.name ?? "Site"}</span>
                <span className="block text-xs text-muted-foreground">{[s.link_code && `ponto: ${s.link_code}`, s.utm?.utm_source && `origem: ${s.utm.utm_source}`].filter(Boolean).join(" · ")}</span>
              </Td>
              <Td>
                {s.crm_status === "done"
                  ? <Badge tone="success">{s.new_contact ? "Contato novo" : "Contato existente"}</Badge>
                  : <Badge tone="danger">{s.crm_status === "error" ? "Falhou" : "Pendente"}</Badge>}
                {s.needs_review && <span className="block text-xs text-muted-foreground mt-1">Conferir possível duplicidade</span>}
                {s.crm_status !== "done" && <>
                  {s.crm_error && <span className="block text-xs text-destructive mt-1 max-w-[16rem]">{s.crm_error}</span>}
                  <button type="button" className={`${btnGhost} hp-btn-sm mt-1`} onClick={() => retry(s.id)}>Tentar de novo</button>
                </>}
                <span className="block mt-1">
                  {s.opps.filter((o) => o.opportunity).map((o) => (
                    <Link key={o.opportunity!.id} className="block text-xs text-accent hover:underline" to={`/admin/crm/oportunidades?funil=${o.opportunity!.pipeline_id}&abrir=${o.opportunity!.id}`}>
                      Oportunidade {FRONT[o.front] ?? o.front}{o.created ? "" : " (já aberta)"}
                    </Link>
                  ))}
                </span>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};
