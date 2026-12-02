import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { brl, fmtDate, parseCents } from "@/lib/format";
import { Badge, errText, Msg, State, Table, Td, useMsg, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { NUM, rpc, useCatalog } from "@/features/oportunidades/data";

interface PV { id: string; version: number; credit_value_cents: number; floor_credit_cents: number; cost_tiers: { code: string; label: string; credits: number }[]; valid_from: string; note: string | null; volume_discount_enabled: boolean }
interface KV { id: string; package_id: string; version: number; credits: number; bonus_credits: number; price_cents: number; valid_from: string; price_version_id: string }

/** Preços e pacotes VERSIONADOS: criar uma versão nova nunca altera compras antigas (cada pedido e cada aquisição guarda o preço da época). Piso comercial do crédito vendido (com bônus) vale para qualquer pacote. */
const Precos = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const cat = useCatalog();
  const pvs = useQuery({ queryKey: ["mkt-a-pv"], queryFn: async () => (await supabase.from("credit_price_versions").select("id, version, credit_value_cents, floor_credit_cents, cost_tiers, valid_from, note, volume_discount_enabled").order("version", { ascending: false })).data as PV[] ?? [] });
  const kvs = useQuery({ queryKey: ["mkt-a-kv"], queryFn: async () => (await supabase.from("credit_package_versions").select("id, package_id, version, credits, bonus_credits, price_cents, valid_from, price_version_id").order("valid_from", { ascending: false })).data as KV[] ?? [] });
  const [pkg, setPkg] = useState(""); const [cr, setCr] = useState(""); const [bonus, setBonus] = useState("0"); const [price, setPrice] = useState("");
  const [vc, setVc] = useState(""); const [fl, setFl] = useState(""); const [tiers, setTiers] = useState(""); const [note, setNote] = useState("");
  const refresh = () => { for (const k of ["mkt-a-pv", "mkt-a-kv", "mkt-catalog"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); m.ok(ok); refresh(); } catch (e) { m.err(errText(e as { message: string })); } };
  const cur = pvs.data?.[0]; const pkgs = cat.data?.packages ?? [];
  const priceCents = parseCents(price); const total = Number(cr) + Number(bonus); const perCredit = priceCents && total > 0 ? priceCents / total : null;
  const belowFloor = perCredit != null && cur && perCredit < cur.floor_credit_cents;
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-a-prices">
      <Msg m={msg} />
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Versão de preços vigente</h2>
        <State loading={pvs.isLoading} error={pvs.error} />
        {cur && <div className="hp-card p-4 grid grid-cols-1 gap-1 text-sm"><p>Versão <strong>{cur.version}</strong> desde {fmtDate(cur.valid_from)} · 1 crédito = <strong>{brl(cur.credit_value_cents)}</strong> · piso do crédito vendido (com bônus): <strong>{brl(cur.floor_credit_cents)}</strong> · desconto por volume: {cur.volume_discount_enabled ? "ligado" : "desligado"}</p>
          <p>Custo por oportunidade: {cur.cost_tiers.map((t) => `${t.label}: ${NUM(t.credits)} créditos (${brl(t.credits * cur.credit_value_cents)})`).join(" · ")}</p>{cur.note && <p className="text-muted-foreground text-xs">{cur.note}</p>}</div>}
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Pacotes</h2>
        {pkgs.length > 0 && <Table head={["Pacote", "Versão", "Créditos", "Bônus", "Preço", "Por crédito", "Situação"]} right={[2, 3, 4, 5]}>{pkgs.map((p) => <tr key={p.package_id}><Td>{p.name}</Td><Td>v{p.version}</Td><Td num>{NUM(p.credits)}</Td><Td num>{NUM(p.bonus_credits)}</Td><Td num>{brl(p.price_cents)}</Td><Td num>{brl(Math.round(p.price_cents / (p.credits + p.bonus_credits)))}</Td>
          <Td><button className="underline text-sm" onClick={() => void act(() => rpc("mkt_package_set_active", { p_package: p.package_id, p_active: !p.active }), p.active ? "Pacote desativado (compras antigas preservadas)." : "Pacote ativado.")}>{p.active ? <Badge tone="info">Ativo</Badge> : <Badge>Inativo</Badge>}</button></Td></tr>)}</Table>}
        <div className="hp-card p-4 grid grid-cols-1 gap-3"><h3 className="text-sm font-semibold">Nova versão de um pacote</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4"><div><label htmlFor="pk" className="block text-xs mb-1">Pacote</label><select id="pk" className={inputCls} value={pkg} onChange={(e) => setPkg(e.target.value)}><option value="">Selecione</option>{pkgs.map((p) => <option key={p.package_id} value={p.package_id}>{p.name}</option>)}</select></div>
            <div><label htmlFor="pc" className="block text-xs mb-1">Créditos</label><input id="pc" className={inputCls} inputMode="numeric" value={cr} onChange={(e) => setCr(e.target.value)} /></div>
            <div><label htmlFor="pb" className="block text-xs mb-1">Bônus (créditos)</label><input id="pb" className={inputCls} inputMode="numeric" value={bonus} onChange={(e) => setBonus(e.target.value)} /></div>
            <div><label htmlFor="pp" className="block text-xs mb-1">Preço (R$)</label><input id="pp" className={inputCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="400,00" /></div></div>
          {perCredit != null && <p className={`text-[13px] ${belowFloor ? "text-destructive" : "text-muted-foreground"}`} role={belowFloor ? "alert" : undefined}>{brl(Math.round(perCredit))} por crédito vendido{belowFloor ? ` — abaixo do piso de ${brl(cur!.floor_credit_cents)}: será recusado` : ""}.</p>}
          <div><button className={btnPrimary} disabled={!pkg || !priceCents || !(Number(cr) > 0)} onClick={() => void act(() => rpc("mkt_package_version_create", { p_package: pkg, p_credits: Number(cr), p_bonus: Number(bonus) || 0, p_price_cents: priceCents }), "Nova versão do pacote criada; vale para as próximas compras.")}>Criar versão</button></div></div>
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Nova versão de preços</h2>
        <div className="hp-card p-4 grid grid-cols-1 gap-3"><p className="text-[13px] text-muted-foreground">Altera o valor do crédito, o piso e os níveis de custo por oportunidade a partir de agora. Compras e aquisições anteriores mantêm as condições que usaram.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><div><label htmlFor="vc" className="block text-xs mb-1">Valor do crédito (R$)</label><input id="vc" className={inputCls} value={vc} onChange={(e) => setVc(e.target.value)} placeholder="0,80" /></div><div><label htmlFor="fl" className="block text-xs mb-1">Piso do crédito vendido (R$)</label><input id="fl" className={inputCls} value={fl} onChange={(e) => setFl(e.target.value)} placeholder="0,64" /></div>
            <div><label htmlFor="ti" className="block text-xs mb-1">Níveis de custo (código:rótulo:créditos, separados por ;)</label><input id="ti" className={inputCls} value={tiers} onChange={(e) => setTiers(e.target.value)} placeholder="basic:Básica:150; standard:Padrão:225" /></div></div>
          <div><label htmlFor="no" className="block text-xs mb-1">Motivo da nova versão (obrigatório)</label><input id="no" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div><button className={btnGhost} onClick={() => { const t = tiers.split(";").map((s) => s.trim().split(":")).filter((a) => a.length === 3).map(([code, label, c]) => ({ code, label, credits: Number(c) })); const v = parseCents(vc); const f = parseCents(fl);
            if (!v || !f || t.length === 0) return m.err("Informe valor do crédito, piso e ao menos um nível no formato código:rótulo:créditos.");
            void act(() => rpc("mkt_price_version_create", { p_credit_value_cents: v, p_floor_cents: f, p_cost_tiers: t, p_note: note }), "Nova versão de preços criada."); }}>Criar versão de preços</button></div></div>
        {pvs.data && pvs.data.length > 1 && <p className="text-xs text-muted-foreground">Histórico: {pvs.data.map((p) => `v${p.version} (${fmtDate(p.valid_from)})`).join(" · ")}. {kvs.data?.length ?? 0} versões de pacote registradas.</p>}
      </section>
    </div>
  );
};
export default Precos;
