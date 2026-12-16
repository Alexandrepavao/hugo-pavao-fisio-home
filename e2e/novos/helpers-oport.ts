// Auxiliares do módulo HP Oportunidades (somente Dev/sandbox): chamam as MESMAS funções do banco que a interface usa, com a sessão de cada conta de QA.
import { api, signIn, type Session } from "../helpers";

export const Q = { manager: "qa.manager@hp-test.dev", financeiro: "qa.financeiro@hp-test.dev", parceiro: "qa.parceiro@hp-test.dev", aluno: "qa.aluno@hp-test.dev", paciente: "qa.paciente@hp-test.dev", comercial: "qa.comercial@hp-test.dev", fisio: "qa.fisio@hp-test.dev" };

export async function rpcOk<T = unknown>(s: Session, fn: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await api(s).rpc(fn, body); if (r.status >= 300) throw new Error(`${fn}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body as T;
}
export const rpcRaw = (s: Session, fn: string, body: Record<string, unknown> = {}) => api(s).rpc(fn, body);

/** Liga o módulo e o pagamento SANDBOX no Dev (nunca habilita pagamento real: a trava é do banco). */
export async function enableModule(mgr: Session) {
  await rpcOk(mgr, "mkt_settings_update", { p_module_enabled: true, p_sandbox: true, p_max_buyers: null, p_validity_days: null, p_policy_text: null, p_policy_validated: null });
}

/** Cadastra e aprova a habilitação de uma conta (checklist completo), pelo mesmo caminho da administração. */
export async function approveBuyer(mgr: Session, buyer: Session, data?: Record<string, unknown>) {
  const st = await rpcOk<{ enablement_status: string }>(buyer, "mkt_my_status");
  if (st.enablement_status === "approved") return;
  if (["none", "draft", "rejected"].includes(st.enablement_status)) {
    await rpcOk(buyer, "mkt_enablement_save", { p_data: data ?? { council_number: "E2E-1", council_uf: "MG", areas: ["Ortopedia", "Neurologia"], service_cities: ["Belo Horizonte/MG"], modalities: ["presencial", "domiciliar"], availability: ["manha", "tarde"] } });
    await rpcOk(buyer, "mkt_enablement_submit", { p_accept_terms: true });
  }
  const list = await api(mgr).get("marketplace_enablements?select=id,person_id,status&status=eq.submitted");
  const mine = await rpcOk<{ person_id: string }>(buyer, "mkt_my_status");
  const e = (list.body as { id: string; person_id: string }[]).find((x) => x.person_id === mine.person_id); if (!e) throw new Error("cadastro enviado não encontrado");
  await rpcOk(mgr, "mkt_enablement_check_set", { p_enablement: e.id, p_code: "council_registration", p_status: "ok", p_note: "e2e" });
  await rpcOk(mgr, "mkt_enablement_check_set", { p_enablement: e.id, p_code: "identity", p_status: "ok", p_note: null });
  await rpcOk(mgr, "mkt_enablement_decide", { p_enablement: e.id, p_decision: "approve", p_note: "e2e" });
}

/** Recarrega via pedido + pagamento SANDBOX (mesmo caminho do botão de teste). */
export async function recharge(buyer: Session, code = "p500") {
  const cat = await rpcOk<{ packages: { package_id: string; code: string }[] }>(buyer, "mkt_catalog");
  const pkg = cat.packages.find((p) => p.code === code)!;
  const o = await rpcOk<{ order_id: string }>(buyer, "credit_order_create", { p_package: pkg.package_id, p_idempotency_key: `e2e-${crypto.randomUUID()}` });
  return rpcOk<{ status: string }>(buyer, "credit_sandbox_pay", { p_order: o.order_id });
}
export const balance = async (s: Session) => (await rpcOk<{ balance_credits: number | null }>(s, "mkt_my_wallet")).balance_credits ?? 0;

/** Cria, autoriza e PUBLICA uma oportunidade de DEMONSTRAÇÃO (dados fictícios; nunca entram nos indicadores reais). */
export async function publishDemo(mgr: Session, o: Partial<{ area: string; city: string; state: string; max_buyers: number; tier: string; audience: string; modality: string; summary: string }> = {}) {
  const tag = Math.random().toString(36).slice(2, 7);
  const id = await rpcOk<string>(mgr, "mkt_opp_save", { p_id: null, p: { area: o.area ?? "Ortopedia", modality: o.modality ?? "presencial", city: o.city ?? "Belo Horizonte", state: o.state ?? "MG", region_label: "Região Centro-Sul", summary: o.summary ?? `Demonstração ${tag}: dor ao caminhar`,
    availability_pref: "manhã", publishable: ["summary", "region", "availability"], cost_tier_code: o.tier ?? "basic", max_buyers: o.max_buyers ?? 3, audience: o.audience ?? "all", contact_name: `Contato Fictício ${tag}`, phone: `3190000${Math.floor(1000 + Math.random() * 8999)}`, email: `demo.${tag}@exemplo.invalid`, address_exact: `Rua Fictícia ${tag}, 100`, is_demo: true } });
  await rpcOk(mgr, "mkt_opp_authorization_record", { p_opportunity: id, p_by_name: "Pessoa fictícia (demonstração)", p_method: "form", p_evidence: `demo-${tag}`, p_allow_contact: true, p_max_partners: Math.max(o.max_buyers ?? 3, 3), p_expires: null });
  await rpcOk(mgr, "mkt_opp_set_status", { p_id: id, p_status: "in_review", p_note: null });
  await rpcOk(mgr, "mkt_opp_set_status", { p_id: id, p_status: "approved", p_note: "Demonstração conferida (dados fictícios)" });
  await rpcOk(mgr, "mkt_opp_set_status", { p_id: id, p_status: "published", p_note: null });
  return { id, tag };
}
/** Garante que a conta é aluna VIGENTE da Academy (acesso por produto, concedido pela gestão); se já existe, o banco recusa e seguimos. */
export async function ensureStudent(mgr: Session, buyer: Session) {
  const me = await rpcOk<{ person_id: string; enrollment_active: boolean }>(buyer, "mkt_my_status");
  if (!me.enrollment_active) await rpcRaw(mgr, "academy_grant", { p_person: me.person_id, p_area: "clinica", p_valid_until: null, p_reason: "teste automatizado do HP Oportunidades" });
  const after = await rpcOk<{ enrollment_active: boolean }>(buyer, "mkt_my_status"); if (!after.enrollment_active) throw new Error("aluno de teste sem matrícula vigente");
}
export { signIn };
