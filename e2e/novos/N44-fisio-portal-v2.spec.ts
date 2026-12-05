import { test, expect, type Page } from "@playwright/test";
import { ANON, SUPABASE_URL } from "../helpers";
import { QA, collectErrors, loginAs, signIn } from "../release/helpers-release";

// @novo — PORTAL DO FISIOTERAPEUTA v2 (Dev, conta de QA da fisioterapeuta; nenhum dado é criado ou alterado):
// Início (painel do dia), carteira e ficha, avaliação guiada (etapas, seletor de áreas), agenda em calendário, desempenho, repasses, exercícios, tutorial por área, teclado,
// ausência de rolagem lateral em computador/tablet/celular e reconciliação dos números do Início com as funções do banco.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000 });

const noHScroll = async (page: Page, where: string) => {
  const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(w.sw, `rolagem lateral em ${where} (${w.sw} > ${w.iw})`).toBeLessThanOrEqual(w.iw + 1);
};
const rpc = async (token: string, fn: string, body: unknown = {}) => (await (await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) })).json());

test.describe.serial("@novo Portal do fisioterapeuta v2", () => {
  test("N44-1 Início: 4 indicadores com “Como é calculado”, próximo atendimento, alertas agrupados por paciente e sem rolagem lateral", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio"); await expect(page.getByTestId("physio-home")).toBeVisible({ timeout: 40_000 });
    for (const l of ["Atendimentos de hoje", "Ainda a realizar", "Pacientes ativos", "Pendências"]) await expect(page.getByText(l, { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("next-appt")).toBeVisible();
    // “Como é calculado” por teclado
    const info = page.getByRole("button", { name: /Como é calculado: Pendências/ }); await info.focus(); await page.keyboard.press("Enter");
    await expect(page.getByText("Fórmula:", { exact: false }).first()).toBeVisible(); await page.keyboard.press("Escape");
    // um cartão por paciente (nenhum paciente repetido)
    const names = await page.getByTestId("attention-card").locator("b").allTextContents(); expect(new Set(names).size, "um cartão por paciente").toBe(names.length);
    await noHScroll(page, "Início/desktop");
    for (const [w, h] of [[820, 1100], [390, 844]] as const) { await page.setViewportSize({ width: w, height: h }); await page.reload(); await expect(page.getByTestId("physio-home")).toBeVisible({ timeout: 30_000 }); await noHScroll(page, `Início/${w}`); }
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N44-2 números do Início batem com as funções do banco (carteira × painel × pendências)", async ({ page, context }) => {
    const s = await loginAs(context, QA.fisio); const t = s.access_token;
    const [cart, home, rec] = await Promise.all([rpc(t, "prof_carteira"), rpc(t, "prof_home"), rpc(t, "prof_registros_pendentes", { p_days: 14 })]) as [{ person_id: string; enrollment: string }[], { patients_active: number; alerts: { person_id: string }[] }, unknown[]];
    expect(cart.length, "carteira = vínculos ativos do painel").toBe(home.patients_active);
    const ativos = cart.filter((p) => p.enrollment !== "pending").length; const pend = new Set(home.alerts.map((a) => a.person_id)).size + rec.length;
    await page.goto("/fisio"); await expect(page.getByTestId("physio-home")).toBeVisible({ timeout: 40_000 });
    const card = (label: string) => page.locator("li.fx-kpi-li", { hasText: label }).locator(".fx-kpi-value");
    await expect(card("Pacientes ativos")).toHaveText(String(ativos), { timeout: 30_000 }); await expect(card("Pendências")).toHaveText(String(pend));
    await expect(page.getByTestId("physio-alerts").getByTestId("attention-card")).toHaveCount(new Set(home.alerts.map((a) => a.person_id)).size);
  });

  test("N44-3 Pacientes: busca sem acento, filtros com contagem, parâmetros na URL, mostrar mais e ficha com seções por teclado", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio/pacientes"); await expect(page.getByTestId("wallet")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByRole("button", { name: /^Todos/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /^Pendentes de pagamento/ }).click(); await expect(page).toHaveURL(/estado=pendentes/);
    await expect(page.getByTestId("patient-card").first()).toBeVisible({ timeout: 30_000 }); expect(await page.getByTestId("patient-card").count()).toBeGreaterThan(0);
    for (const c of await page.getByTestId("patient-card").all()) await expect(c).toContainText("Pendente");
    await page.getByLabel("Buscar paciente por nome").fill("MARINA"); await expect(page).toHaveURL(/q=MARINA/);
    await page.reload(); await expect(page.getByLabel("Buscar paciente por nome")).toHaveValue("MARINA");       // filtros sobrevivem ao recarregar
    await page.getByRole("button", { name: /^Todos/ }).click(); await page.getByLabel("Buscar paciente por nome").fill("");
    if ((await page.getByRole("button", { name: /Mostrar mais/ }).count()) > 0) { const a = await page.getByTestId("patient-card").count(); await page.getByRole("button", { name: /Mostrar mais/ }).click(); expect(await page.getByTestId("patient-card").count()).toBeGreaterThan(a); }
    await page.getByTestId("patient-card").first().click(); await expect(page).toHaveURL(/pessoa=/); await expect(page.getByTestId("file-head")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("presentation-entry")).toBeVisible();
    // seções: URL ?aba= e navegação pelo teclado
    await page.getByTestId("fx-tab-evolucao").click(); await expect(page).toHaveURL(/aba=evolucao/); await expect(page.getByRole("region", { name: "Evolução do paciente" })).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("fx-tab-plano").focus(); await page.keyboard.press("Enter"); await expect(page.getByRole("region", { name: "Treinos em casa do paciente" })).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("fx-tab-apresentacao").click(); await expect(page.getByTestId("journey-editor")).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId("apresentar")).toBeVisible();
    await page.getByTestId("fx-tab-agenda").click(); await expect(page.getByText("Histórico recente")).toBeVisible({ timeout: 30_000 });
    await noHScroll(page, "Ficha/desktop"); await page.goBack(); await expect(page.getByTestId("wallet")).toBeVisible({ timeout: 30_000 }); await page.goForward(); await expect(page.getByTestId("file-head")).toBeVisible({ timeout: 30_000 });   // retorno entre rotas
    await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("file-head")).toBeVisible({ timeout: 30_000 }); await noHScroll(page, "Ficha/celular");
    expect(errors.filter((x) => !/maplibre|tiles|openfreemap|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N44-4 Avaliação guiada: etapa e progresso, seletor de áreas pesquisável (seleção múltipla) e estado real de salvamento", async ({ page, context }) => {
    const s = await loginAs(context, QA.fisio); const cart = await rpc(s.access_token, "prof_carteira") as { person_id: string; enrollment: string }[];
    let enr: string | null = null; for (const p of cart.filter((x) => x.enrollment !== "none").slice(0, 8)) { const e = await rpc(s.access_token, "enrollment_for_person", { p_person: p.person_id }) as { id?: string; status: string }; if (e.id && (e.status === "pending" || e.status === "active")) { enr = e.id; break; } }
    test.skip(!enr, "nenhuma matrícula aberta para a fisioterapeuta de QA");
    await page.goto(`/apresentacao/avaliacao/${enr}`); await expect(page.getByTestId("presentation-workspace")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByRole("progressbar", { name: "Progresso" })).toHaveAttribute("aria-valuetext", /Etapa 2 de 6/);
    await expect(page.getByTestId("pw-tab-avaliacao")).toHaveAttribute("aria-current", "step");
    await expect(page.getByTestId("pw-save-state")).toHaveAttribute("data-state", "idle");                // nada de “Salvo” antes de salvar de verdade
    const picker = page.getByTestId("pw-area-picker"); await picker.getByLabel("Buscar área").fill("respirat"); await expect(picker.getByRole("button", { name: "Respiratória" })).toBeVisible(); await expect(picker.getByRole("button", { name: "Esportiva" })).toHaveCount(0);
    await expect(page.getByTestId("pw-aside")).toBeVisible();
    await page.getByTestId("pw-tab-dados").click(); await expect(page.getByRole("progressbar", { name: "Progresso" })).toHaveAttribute("aria-valuetext", /Etapa 1 de 6/);
    await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("presentation-workspace")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "Avaliação/celular");
  });

  test("N44-5 Agenda em calendário (dia, semana, mês), detalhes em gaveta com Esc e atalho para agendar", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio/agenda"); await expect(page.getByTestId("fx-calendar")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText(/horários de Brasília/).first()).toBeVisible();
    await page.getByRole("button", { name: "Mês" }).click(); await expect(page).toHaveURL(/vista=mes/); await expect(page.getByRole("grid", { name: "Mês" })).toBeVisible();
    await page.getByRole("button", { name: "Dia" }).click(); await expect(page).toHaveURL(/vista=dia/);
    await page.getByRole("button", { name: "Semana" }).click();
    const first = page.locator(".fx-mini").first();
    if ((await first.count()) > 0) { await first.click(); await expect(page.getByRole("dialog")).toBeVisible(); await expect(page.getByRole("dialog").getByRole("link", { name: "Abrir ficha" })).toBeVisible(); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0); }
    await page.getByRole("tab", { name: "Agendar e gerir" }).click(); await expect(page.getByRole("tab", { name: "Agenda do dia" })).toBeVisible({ timeout: 30_000 });
    await noHScroll(page, "Agenda/desktop");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/fisio/agenda"); await expect(page.getByTestId("fx-calendar")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "Agenda/celular");
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N44-6 Desempenho e Repasses: indicadores por área com base, período na URL, “sem base” em vez de zero e previsto separado do pago", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio/desempenho"); await expect(page.getByTestId("physio-kpis")).toBeVisible({ timeout: 40_000 });
    for (const t of ["Agenda", "Pacientes", "Resultado e qualidade", "Financeiro"]) await expect(page.getByRole("heading", { name: t, exact: true })).toBeVisible();
    await expect(page.getByText(/base: |no período|registro\(s\)/).first()).toBeVisible();
    await expect(page.locator("li.fx-kpi-li", { hasText: "Avaliações que viraram contratação" }).locator(".fx-kpi-value")).toHaveText(/^(—|\d+ de \d+)$/);   // com base explícita (“X de Y”) ou sem base (“—”): nunca zero solto (a fase 2 ligou este cartão ao CRM)
    await page.getByRole("button", { name: "Últimos 7 dias" }).click(); await expect(page).toHaveURL(/periodo=7/);
    await page.getByRole("tab", { name: "Meus atendimentos" }).click(); await expect(page.getByRole("heading", { name: "Meu resumo" }).first()).toBeVisible({ timeout: 30_000 });
    await page.goto("/fisio/repasses"); await expect(page.getByTestId("physio-kpis")).toBeVisible({ timeout: 40_000 });
    for (const l of ["Previsto", "Repasse pendente", "Autorizado", "Pago", "Ajustes e estornos"]) await expect(page.getByText(l, { exact: true }).first()).toBeVisible();
    await expect(page.getByText("não é lançamento").first()).toBeVisible();
    await noHScroll(page, "Repasses/desktop"); await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("physio-kpis")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "Repasses/celular");
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N44-7 Exercícios: busca e filtros na URL, cartões com “Sem mídia”/vídeo e detalhes em gaveta antes de editar", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await page.goto("/fisio/treinos"); await expect(page.getByTestId("exercise-library")).toBeVisible({ timeout: 40_000 });
    const rows = page.getByTestId("exercise-row"); const n = await rows.count();
    if (n > 0) {
      await expect(rows.first()).toContainText(/Sem mídia|Vídeo disponível/);
      await page.getByLabel("Buscar exercício").fill("zzzz-nao-existe"); await expect(page).toHaveURL(/q=zzzz/); await expect(page.getByText("Nenhum exercício com estes filtros")).toBeVisible();
      await page.getByRole("button", { name: "Limpar filtros" }).click(); await expect(rows.first()).toBeVisible();
      await rows.first().getByRole("button").click(); await expect(page.getByRole("dialog")).toContainText("Contraindicações"); await expect(page.getByRole("dialog").getByRole("button", { name: "Editar" })).toBeVisible(); await page.keyboard.press("Escape");
    }
    await noHScroll(page, "Exercícios/desktop"); await page.setViewportSize({ width: 390, height: 844 }); await page.reload(); await expect(page.getByTestId("exercise-library")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "Exercícios/celular");
    expect(errors.filter((x) => !/maplibre|tiles|net::/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N44-8 Tutorial por área: Ajuda → Conhecer esta tela, passos com teclado, Esc fecha, não executa nada e reinicia", async ({ page, context }) => {
    await loginAs(context, QA.fisio);
    const writes: string[] = [];   // escritas de tabela, ou funções que gravam/publicam/enviam: o tutorial nunca pode disparar nenhuma
    page.on("request", (r) => { if (r.method() === "GET" || !/\/rest\/v1\//.test(r.url())) return; const rpcName = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(r.url())?.[1]; if (!rpcName || /(save|add|set_|publish|send|assign|book|cancel|reply|record|approve|archive|invite|start|release|revoke|confirm)/.test(rpcName)) writes.push(`${r.method()} ${r.url()}`); });
    for (const rota of ["/fisio", "/fisio/pacientes", "/fisio/agenda", "/fisio/desempenho", "/fisio/repasses", "/fisio/treinos"]) {
      await page.goto(rota); await page.waitForLoadState("networkidle");
      await page.getByTestId("ajuda-botao").click(); await page.getByTestId("ajuda-conhecer").click();
      await expect(page.getByTestId("tour")).toBeVisible({ timeout: 15_000 }); await expect(page.getByTestId("tour-progresso")).toContainText("Passo 1 de");
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("Escape"); await expect(page.getByTestId("tour")).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(rota.replace(/\//g, "\\/") + "$"));                                // o tour não navega nem age
    }
    expect(writes, "o tutorial não pode gravar nada").toEqual([]);
  });

  test("N44-9 sem verde, contraste do texto principal e foco visível na navegação do portal", async ({ page, context }) => {
    await loginAs(context, QA.fisio);
    await page.goto("/fisio"); await expect(page.getByTestId("physio-home")).toBeVisible({ timeout: 40_000 });
    const green = await page.evaluate(() => { const bad: string[] = []; for (const e of document.querySelectorAll<HTMLElement>(".fx *")) { const cs = getComputedStyle(e); for (const v of [cs.backgroundColor, cs.color, cs.borderTopColor]) { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(v); if (!m || Number(m[4] ?? 1) < 0.2) continue; const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])]; if (g > r + 25 && g > b + 25) bad.push(`${e.tagName}.${String(e.className).slice(0, 30)} ${v}`); } } return bad.slice(0, 5); });
    expect(green, "nenhum elemento do portal pode usar verde").toEqual([]);
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; if (!e) return null; const cs = getComputedStyle(e); return { tag: e.tagName, outline: cs.outlineStyle }; });
    expect(focus?.outline, "foco visível").not.toBe("none");
  });

  test("N44-10 isolamento: o token do paciente não lê a carteira do fisioterapeuta", async () => {
    const p = await signIn(QA.paciente);
    for (const fn of ["prof_carteira", "prof_home", "prof_registros_pendentes"]) { const r = await rpc(p.access_token, fn, fn === "prof_registros_pendentes" ? { p_days: 14 } : {}); expect(JSON.stringify(r), fn).toMatch(/sem permiss|42501|permission/i); }
    const anon = await fetch(`${SUPABASE_URL}/rest/v1/rpc/prof_carteira`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: "{}" }); expect([401, 403]).toContain(anon.status);
  });
});
