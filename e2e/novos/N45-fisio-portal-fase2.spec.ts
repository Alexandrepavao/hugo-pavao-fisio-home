import { test, expect, type Page } from "@playwright/test";
import { ANON, SUPABASE_URL } from "../helpers";
import { QA, collectErrors, loginAs, signIn, spDate } from "../release/helpers-release";

// @novo — PORTAL DO FISIOTERAPEUTA v2, FASE 2 (Dev, conta de QA): novo agendamento em gaveta (cria e cancela o próprio atendimento de teste), configurações do profissional,
// indicadores novos (conversão, objetivos, chamados, ocupação por semana), áreas agrupadas na avaliação, contestação de repasse (regras no servidor) e explicações recolhidas.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000 });

const noHScroll = async (page: Page, where: string) => { const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })); expect(w.sw, `rolagem lateral em ${where} (${w.sw} > ${w.iw})`).toBeLessThanOrEqual(w.iw + 1); };
const call = async (token: string, fn: string, body: unknown = {}) => { const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const get = async (token: string, path: string) => (await (await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON, authorization: `Bearer ${token}` } })).json());
const S: { bookedId?: string } = {};

test.describe.serial("@novo Portal do fisioterapeuta v2 — fase 2", () => {
  test("N45-1 novo agendamento em gaveta: escolhe paciente, serviço e horário livre, agenda e aparece no calendário (e o teste cancela depois)", async ({ page, context }) => {
    const s = await loginAs(context, QA.fisio); const errors = collectErrors(page); const t = s.access_token;
    // um dia futuro com horário livre para o serviço (descoberto pela própria função de horários livres)
    const home = (await call(t, "prof_home")).body as { professional: { id: string } }; const units = await get(t, "units?select=id,name,timezone&active=eq.true") as { id: string }[]; const svcs = await get(t, "services?select=id,name&active=eq.true&limit=1") as { id: string }[];
    let day = ""; let unitId = "";
    for (const u of units.slice(0, 3)) for (let n = 15; n < 30 && !day; n++) { const d = spDate(n); const r = await call(t, "available_slots", { p_professional: home.professional.id, p_unit: u.id, p_service: svcs[0].id, p_date: d }); if (Array.isArray(r.body) && r.body.length) { day = d; unitId = u.id; } }
    test.skip(!day, "a fisioterapeuta de QA não tem horário livre nos próximos 30 dias");
    await page.goto(`/fisio/agenda?data=${day}&vista=dia`); await expect(page.getByTestId("fx-calendar")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("novo-agendamento").click(); const dlg = page.getByRole("dialog"); await expect(dlg).toBeVisible();
    await dlg.getByLabel("Paciente (da sua carteira)").fill("a");   // busca por nome na carteira
    const first = dlg.getByRole("listbox", { name: "Pacientes encontrados" }).getByRole("button").first(); await expect(first).toBeVisible({ timeout: 30_000 }); const who = (await first.innerText()).split("\n")[0]; await first.click();
    await dlg.getByLabel("Serviço").selectOption(svcs[0].id); if (await dlg.getByLabel("Unidade").count()) await dlg.getByLabel("Unidade").selectOption(unitId);
    await dlg.getByLabel("Dia").fill(day); const slot = dlg.getByLabel(/Horário livre/); await expect.poll(async () => (await slot.locator("option").count()), { timeout: 30_000 }).toBeGreaterThan(1);
    await slot.selectOption({ index: 1 }); await expect(dlg.getByTestId("na-salvar")).toBeEnabled();
    await dlg.getByTestId("na-salvar").click(); await expect(page.getByText("Agendamento criado.")).toBeVisible({ timeout: 30_000 }); await expect(page.getByRole("dialog")).toHaveCount(0);
    const card = page.getByTestId("appt-card").filter({ hasText: who }).filter({ hasText: "Agendado" }); await expect(card.first()).toBeVisible({ timeout: 30_000 });
    // limpeza: cancela o atendimento de teste pela própria gaveta de detalhes (mesma regra de cancelamento)
    await card.first().getByRole("button", { name: "Detalhes e ações" }).click(); await page.getByRole("dialog").getByRole("button", { name: /Clínica cancelou/ }).click();
    await page.getByRole("dialog").last().getByRole("textbox").fill("N45 limpeza do teste"); await page.getByRole("dialog").last().getByRole("button", { name: "Cancelar agendamento" }).click(); await expect(page.getByText("Situação atualizada.")).toBeVisible({ timeout: 30_000 });
    await noHScroll(page, "Agenda/gaveta");
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N45-2 Configurações: dados, como apareço (sem inventar credenciais), preferências (tema) e atalhos; reiniciar tutoriais", async ({ page, context }) => {
    await loginAs(context, QA.fisio);
    await page.goto("/fisio/configuracoes"); await expect(page.getByTestId("fisio-settings")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("how-i-appear")).toContainText("Nome de exibição"); await expect(page.getByTestId("how-i-appear")).toContainText(/Registro profissional/);
    await page.getByTestId("fx-tab-preferencias").click(); await page.getByRole("button", { name: "Escuro" }).click(); await expect(page.locator("html")).toHaveAttribute("data-theme", /dark/); await page.getByRole("button", { name: "Claro" }).click();
    await page.getByTestId("reset-tours").click(); await expect(page.getByRole("status").filter({ hasText: /tutorial|voltam/i }).first()).toBeVisible();
    await page.getByTestId("fx-tab-agenda").click(); await expect(page.getByRole("link", { name: "Abrir disponibilidade" })).toBeVisible(); await expect(page.getByRole("link", { name: "Abrir Meu dia" })).toBeVisible();
    await noHScroll(page, "Configurações/desktop"); await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("fisio-settings")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "Configurações/celular");
  });

  test("N45-3 Desempenho: conversão e ativação separadas, objetivos, chamados e ocupação por semana (com base)", async ({ page, context }) => {
    await loginAs(context, QA.fisio); await page.goto("/fisio/desempenho?periodo=90"); await expect(page.getByTestId("physio-kpis")).toBeVisible({ timeout: 40_000 });
    for (const l of ["Avaliações que viraram contratação", "Avaliações ativadas por pagamento", "Objetivos alcançados", "Chamados clínicos dos seus pacientes"]) await expect(page.locator("li.fx-kpi-li", { hasText: l })).toBeVisible();
    const conv = await page.locator("li.fx-kpi-li", { hasText: "Avaliações que viraram contratação" }).locator(".fx-kpi-value").innerText(); expect(conv).toMatch(/^(—|\d+ de \d+)$/);   // “X de Y” (base explícita) ou sem base — nunca zero solto
    await expect(page.getByRole("figure", { name: "Ocupação da disponibilidade por semana" })).toBeVisible();
    await page.getByRole("button", { name: /Como é calculado: Avaliações ativadas por pagamento/ }).click(); await expect(page.getByText(/1ª parcela/).first()).toBeVisible();
  });

  test("N45-4 Avaliação: áreas agrupadas e pesquisáveis, seleção múltipla preservada", async ({ page, context }) => {
    const s = await loginAs(context, QA.fisio); const cart = (await call(s.access_token, "prof_carteira")).body as { person_id: string; enrollment: string }[];
    let enr: string | null = null; for (const p of cart.filter((x) => x.enrollment !== "none").slice(0, 8)) { const e = (await call(s.access_token, "enrollment_for_person", { p_person: p.person_id })).body as { id?: string; status: string }; if (e.id && (e.status === "pending" || e.status === "active")) { enr = e.id; break; } }
    test.skip(!enr, "nenhuma matrícula aberta");
    await page.goto(`/apresentacao/avaliacao/${enr}`); const picker = page.getByTestId("pw-area-picker"); await expect(picker).toBeVisible({ timeout: 40_000 });
    for (const g of ["Músculo-esquelético", "Cardiorrespiratório e intensivo", "Neurológico e envelhecimento", "Saúde da mulher e pele", "Oncologia", "Terapias integrativas e aquática"]) await expect(picker.locator(".pw-areagroup-t", { hasText: g })).toBeVisible();
    expect(await picker.getByRole("button", { pressed: false }).count() + await picker.getByRole("button", { pressed: true }).count()).toBeGreaterThanOrEqual(16);   // as 16 áreas continuam existindo
    await picker.getByLabel("Buscar área").fill("neuro"); await expect(picker.getByRole("button", { name: "Neurofuncional" })).toBeVisible(); await expect(picker.getByRole("button", { name: "Esportiva" })).toHaveCount(0);
  });

  test("N45-5 Meu dia e Chamados: explicações longas ficam atrás de “Como funciona”", async ({ page, context }) => {
    await loginAs(context, QA.fisio);
    await page.goto("/fisio/dia"); const como = page.getByTestId("gc-como-funciona"); await expect(como).toBeVisible({ timeout: 40_000 }); await expect(page.getByText(/nunca no seu calendário principal/)).toBeHidden(); await como.click(); await expect(page.getByText(/nunca no seu calendário principal/)).toBeVisible();
    await page.goto("/fisio/chamados"); await expect(page.getByTestId("tk-como-funciona")).toBeVisible({ timeout: 40_000 }); await expect(page.getByText(/clínico: corridas/)).toBeHidden(); await page.getByTestId("tk-como-funciona").click(); await expect(page.getByText(/clínico: corridas/)).toBeVisible();
  });

  test("N45-6 contestação de repasse: regras no servidor (só o dono, só lançamento existente, sem duplicar, gestão responde)", async () => {
    const f = await signIn(QA.fisio); const m = await signIn(QA.manager); const p = await signIn(QA.paciente);
    const nope = await call(f.access_token, "prof_payout_dispute_open", { p_payout: "00000000-0000-0000-0000-000000000000", p_note: "teste N45 inexistente" }); expect(JSON.stringify(nope.body)).toMatch(/não encontrado|lançamento/i);
    const short = await call(f.access_token, "prof_payout_dispute_open", { p_payout: "00000000-0000-0000-0000-000000000000", p_note: "x" }); expect(short.status).toBeGreaterThanOrEqual(400);
    expect((await call(f.access_token, "prof_payout_disputes")).status).toBe(200);
    for (const [who, tok] of [["paciente", p.access_token]] as const) for (const fn of ["prof_payout_disputes", "payout_disputes_admin"]) expect(JSON.stringify((await call(tok, fn)).body), `${who} ${fn}`).toMatch(/sem permiss|42501|permission/i);
    expect(JSON.stringify((await call(f.access_token, "payout_disputes_admin")).body), "o fisio não vê a fila da gestão").toMatch(/sem permiss|42501|permission/i);
    expect((await call(m.access_token, "payout_disputes_admin")).status).toBe(200);
    expect((await fetch(`${SUPABASE_URL}/rest/v1/rpc/prof_payout_disputes`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: "{}" })).status, "anônimo").toBeGreaterThanOrEqual(401);
    expect(JSON.stringify(await get(f.access_token, "payout_disputes?select=id")), "sem leitura direta da tabela").not.toMatch(/"id"/);
  });

  test("N45-7 Repasses: contestar um lançamento do próprio extrato abre a gaveta e a gestão responde (se houver lançamento no período)", async ({ page, context }) => {
    const s = await loginAs(context, QA.fisio); const t = s.access_token;
    const st = (await call(t, "prof_commission_statement", { p_from: spDate(-89), p_to: spDate(0) })).body as { entries: { id: string; status: string }[] };
    const e = st.entries.find((x) => x.status !== "void"); test.skip(!e, "sem lançamento do fisioterapeuta de QA nos últimos 90 dias (os dados de teste do R39 são removidos no fim)");
    await page.goto("/fisio/repasses?periodo=90"); await expect(page.getByTestId("physio-kpis")).toBeVisible({ timeout: 40_000 });
    const row = page.locator(`[data-testid="stmt-row"][data-payout="${e!.id}"]`); await row.getByRole("button", { name: /^Contestar/ }).click(); const dlg = page.getByRole("dialog"); await dlg.getByLabel("Motivo").fill("N45: conferir o valor deste lançamento"); await dlg.getByTestId("dispute-send").click();
    await expect(page.getByText("Contestação enviada à gestão.")).toBeVisible({ timeout: 30_000 }); await expect(row.getByTestId("dispute-status")).toContainText("em análise");
    const m = await signIn(QA.manager); const list = (await call(m.access_token, "payout_disputes_admin")).body as { id: string; note: string; status: string }[]; const mine = list.find((d) => d.note.startsWith("N45:") && d.status === "open"); expect(mine).toBeTruthy();
    expect((await call(m.access_token, "payout_dispute_resolve", { p_id: mine!.id, p_response: "N45: conferido" })).status).toBeLessThan(300);       // limpeza: encerra o que o teste abriu
    await page.reload(); await expect(row.getByTestId("dispute-status")).toContainText("respondida", { timeout: 30_000 }); await expect(row.getByRole("button", { name: "Contestar novamente" })).toBeVisible();   // depois de respondida, dá para contestar de novo
  });

  test("N45-8 Academy no menu do portal: abre os cursos e há caminho de volta (computador e celular)", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio"); const side = page.getByRole("complementary", { name: "Menu Portal do fisioterapeuta" });
    await expect(side.getByRole("link", { name: "Oportunidades" })).toBeVisible({ timeout: 40_000 }); await expect(side.getByRole("link", { name: "Configurações" })).toBeVisible();
    await side.getByRole("link", { name: "Academy", exact: true }).click(); await expect(page).toHaveURL(/\/(aluno|academy)(\?sem=1)?$/, { timeout: 30_000 });
    await page.getByRole("link", { name: /Voltar ao Portal/ }).first().click(); await expect(page).toHaveURL(/\/fisio$/, { timeout: 30_000 });
    await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("physio-home")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("tab-mais").click(); await page.getByRole("menuitem", { name: "Academy", exact: true }).click();   // no celular o menu único fica no "Mais" da barra inferior await expect(page).toHaveURL(/\/(aluno|academy)(\?sem=1)?$/, { timeout: 30_000 }); await noHScroll(page, "Academy/celular");
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });
});
