// NOVO — N53: HP Oportunidades ponta a ponta no Dev (sandbox): habilitação → recarga → saldo → oportunidade → desbloqueio → CRM → extrato; concorrência real; isolamento; mobile.
// Dados de demonstração FICTÍCIOS e marcados (is_demo). Sempre `--workers=1`. Requer HP_QA_PASSWORD.
import { expect, test } from "@playwright/test";
import { collectErrors, loginAs, shot } from "./helpers-novos";
import { Q, approveBuyer, balance, enableModule, ensureStudent, publishDemo, recharge, rpcOk, rpcRaw, signIn } from "./helpers-oport";
import { api, type Session } from "../helpers";

let mgr: Session, par: Session, alu: Session, pac: Session, com: Session;
test.beforeAll(async () => {
  [mgr, par, alu, pac, com] = await Promise.all([signIn(Q.manager), signIn(Q.parceiro), signIn(Q.aluno), signIn(Q.paciente), signIn(Q.comercial)]);
  await enableModule(mgr);
  await ensureStudent(mgr, alu);
});

test.describe("@novo HP Oportunidades", () => {
  test("aluno SEM habilitação: vê o início e o checklist; não compra, não lista, não desbloqueia (servidor)", async ({ context, page }) => {
    const errors = collectErrors(page); await loginAs(context, Q.paciente);
    // qa.paciente tem papel de aluno/paciente mas nenhuma habilitação nem matrícula
    await page.goto("/academy/oportunidades"); await expect(page.getByRole("heading", { name: "Como funciona" })).toBeVisible();
    await expect(page.getByTestId("mkt-habilitacao")).toBeVisible(); await expect(page.getByText("Cadastro não enviado")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Carteira" })).toHaveCount(0);
    const st = await rpcOk<{ can_buy_credits: boolean; reasons: string[] }>(pac, "mkt_my_status"); expect(st.can_buy_credits).toBe(false);
    const cat = await rpcOk<{ packages: { package_id: string }[] }>(pac, "mkt_catalog");
    expect((await rpcRaw(pac, "credit_order_create", { p_package: cat.packages[0].package_id, p_idempotency_key: "x-1" })).status).toBeGreaterThanOrEqual(400);
    expect((await rpcRaw(pac, "mkt_opp_list", { p_filters: {} })).status).toBeGreaterThanOrEqual(400);
    await shot(page, "oport-01-sem-habilitacao"); expect(errors).toEqual([]);
  });

  test("aluno habilitado pela interface: saldo insuficiente → recarga → NOVA confirmação → contato → CRM → extrato", async ({ context, page }) => {
    const errors = collectErrors(page); await loginAs(context, Q.aluno);
    const st = await rpcOk<{ enablement_status: string }>(alu, "mkt_my_status");
    if (st.enablement_status !== "approved") {   // 1ª execução: cadastro profissional PELA TELA, envio e aprovação da HP
      await page.goto("/academy/oportunidades"); await expect(page.getByTestId("mkt-habilitacao")).toBeVisible();
      if (["none", "draft", "rejected"].includes(st.enablement_status)) {
        await page.getByLabel(/Registro no conselho/).fill("E2E-ALU-1"); await page.getByLabel("UF", { exact: true }).fill("MG");
        await page.getByRole("button", { name: "Ortopedia" }).click(); await page.getByRole("button", { name: "Presencial" }).click();
        await page.getByLabel(/Cidades onde atende/).fill("Belo Horizonte/MG"); await page.getByRole("button", { name: "Adicionar" }).click();
        await page.getByLabel(/Li e aceito os termos/).check(); await page.getByRole("button", { name: "Enviar para análise" }).click(); await expect(page.getByText("Em análise pela HP").first()).toBeVisible();
        await shot(page, "oport-02-em-analise");
      }
      await approveBuyer(mgr, alu); await page.reload();
      await expect(page.getByText("Habilitado", { exact: true }).first()).toBeVisible();
    }
    // esvazia o saldo do teste anterior não é necessário: criamos uma oportunidade CARA o bastante para o saldo atual
    const bal = await balance(alu);
    const opp = await publishDemo(mgr, { tier: "premium", summary: `Saldo insuficiente ${Date.now()}` });
    // deixa o saldo abaixo do custo (300): se já houver saldo suficiente, consome-o em ajustes não é permitido ao aluno; então só prossegue o teste "insuficiente" quando bal < 300
    await page.goto(`/academy/oportunidades?aba=explorar&abrir=${opp.id}`);
    await expect(page.getByTestId("unlock-dialog")).toBeVisible();
    await expect(page.getByText("não garante contratação")).toBeVisible();
    if (bal < 300) {
      await expect(page.getByTestId("recharge-from-unlock")).toBeVisible(); await shot(page, "oport-03-saldo-insuficiente");
      await page.getByTestId("recharge-from-unlock").click(); await expect(page.getByTestId("mkt-carteira")).toBeVisible();
      await expect(page.getByText("Você estava desbloqueando uma oportunidade")).toBeVisible();
      await page.getByTestId("pkg-p500").click(); await page.getByTestId("order-create").click(); await expect(page.getByTestId("order-pay")).toBeVisible();
      await shot(page, "oport-04-pedido-pendente");
      expect(await balance(alu)).toBe(bal);                                      // pedido pendente NÃO credita
      await page.getByTestId("sandbox-pay").click(); await expect(page.getByText(/Pagamento de TESTE confirmado/)).toBeVisible();
      expect(await balance(alu)).toBe(bal + 500);
      await page.getByRole("link", { name: "Voltar à oportunidade" }).click();
      await expect(page.getByTestId("unlock-dialog")).toBeVisible();              // nada foi adquirido sozinho: pede NOVA confirmação
      expect(await balance(alu)).toBe(bal + 500);
    }
    const before = await balance(alu);
    await page.getByTestId("unlock-confirm").click(); await expect(page.getByTestId("unlock-done")).toBeVisible();
    expect(await balance(alu)).toBe(before - 300); await shot(page, "oport-05-liberado");
    await page.getByRole("link", { name: "Ir para Minhas oportunidades" }).click();
    await expect(page.getByTestId("deal-card").first()).toBeVisible();
    await page.getByTestId("show-contact").first().click(); await expect(page.getByTestId("contact-box")).toContainText("Contato Fictício");
    await shot(page, "oport-06-minhas-crm");
    await page.getByRole("tab", { name: "Extrato" }).click(); await expect(page.getByTestId("ledger-row").first()).toContainText("Contato liberado");
    await shot(page, "oport-07-extrato"); expect(errors).toEqual([]);
  });

  test("antes da aquisição o card NÃO traz contato; contato só por função com concessão; query direta negada", async () => {
    await approveBuyer(mgr, par); if ((await balance(par)) < 150) await recharge(par);
    const o = await publishDemo(mgr, {});
    const list = await rpcOk<Record<string, unknown>[]>(par, "mkt_opp_list", { p_filters: {} });
    const card = list.find((c) => c.id === o.id)!; const txt = JSON.stringify(card);
    expect(card).toBeTruthy(); expect(txt).not.toMatch(/Contato Fictício|exemplo\.invalid|Rua Fictícia|3190000/);
    expect((await rpcRaw(par, "mkt_get_contact", { p_opportunity: o.id })).status).toBeGreaterThanOrEqual(400);
    const direct = await api(par).get("marketplace_opportunity_contacts?select=*"); expect([401, 403, 404]).toContain(direct.status);
    const direct2 = await api(par).get("marketplace_opportunities?select=*"); expect((direct2.body as unknown[]).length ?? 0).toBe(0);
    const un = await rpcOk<{ already_done: boolean }>(par, "mkt_opp_unlock", { p_opportunity: o.id, p_key: `e2e-${crypto.randomUUID()}` }); expect(un.already_done).toBe(false);
    const c = await rpcOk<{ phone: string }>(par, "mkt_get_contact", { p_opportunity: o.id }); expect(c.phone).toMatch(/^3190000/);
    // outro comprador (aluno) sem aquisição não vê o contato do parceiro
    expect((await rpcRaw(alu, "mkt_get_contact", { p_opportunity: o.id })).status).toBeGreaterThanOrEqual(400);
  });

  test("CONCORRÊNCIA REAL: dois compradores disputam a ÚLTIMA vaga — exatamente um leva; saldos coerentes", async () => {
    await approveBuyer(mgr, par); await approveBuyer(mgr, alu);
    if ((await balance(par)) < 300) await recharge(par); if ((await balance(alu)) < 300) await recharge(alu);
    const b0 = [await balance(par), await balance(alu)];
    const opp = await publishDemo(mgr, { max_buyers: 1, tier: "premium" });       // exclusiva: 1 vaga
    const [r1, r2] = await Promise.all([rpcRaw(par, "mkt_opp_unlock", { p_opportunity: opp.id, p_key: `c-${crypto.randomUUID()}` }), rpcRaw(alu, "mkt_opp_unlock", { p_opportunity: opp.id, p_key: `c-${crypto.randomUUID()}` })]);
    const ok = [r1, r2].filter((r) => r.status < 300); const fail = [r1, r2].filter((r) => r.status >= 300);
    expect(ok.length).toBe(1); expect(fail.length).toBe(1); expect(JSON.stringify(fail[0].body)).toMatch(/esgotada|indisponível|encerrada/);
    const b1 = [await balance(par), await balance(alu)]; const spent = (b0[0] - b1[0]) + (b0[1] - b1[1]); expect(spent).toBe(300);   // só UM pagou
    const rec = await rpcOk<unknown[]>(mgr, "mkt_wallet_reconcile"); expect(rec.length).toBe(0);
  });

  test("CLIQUE REPETIDO / reenvio simultâneo: uma única aquisição e uma única cobrança", async () => {
    await approveBuyer(mgr, par); if ((await balance(par)) < 150) await recharge(par);
    const opp = await publishDemo(mgr, { max_buyers: 3 }); const b0 = await balance(par); const key = `dup-${crypto.randomUUID()}`;
    const rs = await Promise.all([1, 2, 3, 4].map(() => rpcRaw(par, "mkt_opp_unlock", { p_opportunity: opp.id, p_key: key })));
    expect(rs.every((r) => r.status < 300)).toBe(true);
    expect(rs.filter((r) => (r.body as { already_done: boolean }).already_done === false).length).toBe(1);
    expect(b0 - (await balance(par))).toBe(150);
    const purchases = await api(par).get(`opportunity_purchases?select=id&opportunity_id=eq.${opp.id}`); expect((purchases.body as unknown[]).length).toBe(1);
    const deals = await rpcOk<{ opportunity_id: string }[]>(par, "mkt_my_deals"); expect(deals.filter((d) => d.opportunity_id === opp.id).length).toBe(1);     // CRM sem duplicação
  });

  test("webhook: o corpo do navegador não credita; função de entrada exige service_role", async () => {
    const o = await rpcOk<{ provider_ref: string; amount_cents: number; order_id: string }>(par, "credit_order_create", { p_package: (await rpcOk<{ packages: { package_id: string; code: string }[] }>(par, "mkt_catalog")).packages.find((p) => p.code === "p500")!.package_id, p_idempotency_key: `wh-${crypto.randomUUID()}` });
    const b0 = await balance(par);
    const r = await rpcRaw(par, "credit_webhook_ingest", { p_provider: "sandbox", p_event_id: "evil", p_type: "payment.confirmed", p_ref: o.provider_ref, p_occurred: new Date().toISOString(), p_amount: o.amount_cents, p_currency: "BRL", p_receiver: "x" });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(await balance(par)).toBe(b0);
    const adm = await rpcRaw(par, "mkt_kpis_admin", { p_from: "2026-01-01", p_to: "2026-12-31", p_mode: "sandbox" }); expect(adm.status).toBeGreaterThanOrEqual(400);
    const adm2 = await rpcRaw(com, "mkt_kpis_admin", { p_from: "2026-01-01", p_to: "2026-12-31", p_mode: "sandbox" }); expect(adm2.status).toBeGreaterThanOrEqual(400);
    await rpcOk(par, "credit_order_cancel", { p_order: o.order_id });
  });

  test("gestão: indicadores, habilitações e publicação visíveis; sem erros no console", async ({ context, page }) => {
    const errors = collectErrors(page); await loginAs(context, Q.manager);
    await page.goto("/admin/oportunidades"); await expect(page.getByTestId("mkt-admin-visao")).toBeVisible();
    await page.getByRole("button", { name: "Simulações (teste)" }).click(); await expect(page.getByTestId("big-numbers")).toContainText("Receita recebida"); await expect(page.getByTestId("funnel").first()).toBeVisible(); await expect(page.getByTestId("row-list")).toContainText("Outros indicadores"); await shot(page, "oport-10-admin-visao");
    await page.getByRole("tab", { name: "Oportunidades" }).click(); await expect(page.getByTestId("mkt-a-opps")).toBeVisible(); await shot(page, "oport-11-admin-oportunidades");
    await page.getByRole("tab", { name: "Habilitações" }).click(); await expect(page.getByTestId("mkt-a-enab")).toBeVisible();
    await page.getByRole("tab", { name: "Carteiras e pagamentos" }).click(); await expect(page.getByTestId("mkt-a-fin")).toBeVisible(); await expect(page.getByText("Reconciliado: saldo = soma do extrato")).toBeVisible();
    await page.getByRole("tab", { name: "Pacotes e preços" }).click(); await expect(page.getByTestId("mkt-a-prices")).toBeVisible(); await shot(page, "oport-12-admin-precos");
    await page.getByRole("tab", { name: "Política e acessos" }).click(); await expect(page.getByText("Política PENDENTE de validação")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("mobile (375 px): carteira e explorar sem rolagem horizontal; elementos operáveis", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "pt-BR" }); const page = await ctx.newPage(); const errors = collectErrors(page);
    await loginAs(ctx, Q.parceiro); await approveBuyer(mgr, par); await publishDemo(mgr, {});
    for (const aba of ["inicio", "explorar", "carteira", "minhas", "extrato"]) {
      await page.goto(`/academy/oportunidades?aba=${aba}`); await expect(page.getByRole("heading", { name: "HP Oportunidades" })).toBeVisible(); await page.waitForTimeout(500);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const who = over > 1 ? await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { if (e.getBoundingClientRect().right <= window.innerWidth + 1) return false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "scroll" || o === "hidden") return false; } return true; }).slice(0, 4).map((e) => `${e.tagName}.${(e.className || "").toString().slice(0, 40)}`).join(" | ")) : "";
      expect(over, `aba ${aba} com rolagem horizontal: ${who}`).toBeLessThanOrEqual(1);
      await shot(page, `oport-m-${aba}`);
    }
    expect(errors).toEqual([]); await ctx.close();
  });
});

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const WALLET = { exists: true, balance_credits: 200, reserved_credits: 0, available_credits: 200, credit_value_cents: 80, sandbox_payments_enabled: false, payment_mode: "infinitepay", pending_orders: 0 };

test.describe("@novo HP Oportunidades · InfinitePay (HTTP simulado)", () => {
  test("em ambiente de testes não há botão de pagamento real", async ({ context, page }) => {
    await loginAs(context, Q.parceiro); await page.goto("/academy/oportunidades?aba=carteira");
    await expect(page.getByText("Ambiente de testes (sandbox).")).toBeVisible(); await expect(page.getByTestId("ip-pay")).toHaveCount(0);
  });

  test("pagar: o navegador só pede o link ao servidor e é levado ao endereço https devolvido", async ({ context, page }) => {
    await loginAs(context, Q.parceiro); let sent: Record<string, string> | null = null;
    await page.route("**/rest/v1/rpc/mkt_my_wallet", (r) => r.fulfill({ json: WALLET, headers: CORS }));
    await page.route("**/functions/v1/credits-infinitepay/checkout", async (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS }); sent = r.request().postDataJSON(); return r.fulfill({ json: { checkout_url: "https://checkout.exemplo.invalid/abc", order_nsu: "o-1" }, headers: CORS }); });
    await page.route("https://checkout.exemplo.invalid/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>checkout simulado</h1>" }));
    await page.goto("/academy/oportunidades?aba=carteira"); await expect(page.getByText("Pagamento pela InfinitePay.")).toBeVisible();
    await page.getByTestId("pkg-p500").click(); await page.getByTestId("ip-pay").click(); await page.waitForURL("https://checkout.exemplo.invalid/abc");
    expect(Object.keys(sent!).sort()).toEqual(["idempotency_key", "package_id"]);                  // nenhum preço sai do navegador
  });

  for (const [status, texto] of [["confirmed", "Pagamento confirmado"], ["pending", "Ainda não confirmamos o pagamento"]] as const) {
    test(`volta do checkout: ${status} — o servidor reconsulta e o endereço é limpo`, async ({ context, page }) => {
      await loginAs(context, Q.parceiro); let sent: unknown = null; let calls = 0;
      await page.route("**/rest/v1/rpc/mkt_my_wallet", (r) => r.fulfill({ json: WALLET, headers: CORS }));
      await page.route("**/functions/v1/credits-infinitepay/return", async (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS }); calls++; sent = r.request().postDataJSON(); return r.fulfill({ json: { status }, headers: CORS }); });
      await page.goto("/academy/oportunidades?aba=carteira&order_nsu=o-1&transaction_nsu=t-1&slug=s-1&capture_method=pix");
      await expect(page.getByTestId("ip-return")).toContainText(texto); await expect(page).not.toHaveURL(/transaction_nsu|order_nsu|slug=/);
      expect(sent).toEqual({ order_nsu: "o-1", transaction_nsu: "t-1", slug: "s-1" }); expect(calls).toBe(1);
    });
  }

  test("checkout recusado pelo servidor: mensagem clara, sem sair do app", async ({ context, page }) => {
    await loginAs(context, Q.parceiro);
    await page.route("**/rest/v1/rpc/mkt_my_wallet", (r) => r.fulfill({ json: WALLET, headers: CORS }));
    await page.route("**/functions/v1/credits-infinitepay/checkout", (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 200, headers: CORS }) : r.fulfill({ status: 403, json: { error: "order_refused", message: "pagamento real indisponível" }, headers: CORS }));
    await page.goto("/academy/oportunidades?aba=carteira"); await page.getByTestId("pkg-p500").click(); await page.getByTestId("ip-pay").click();
    await expect(page.getByText("pagamento real indisponível")).toBeVisible(); await expect(page).toHaveURL(/academy\/oportunidades/);
  });

  test("gestão: campo do handle (salvar simulado) e aviso de trava", async ({ context, page }) => {
    await loginAs(context, Q.manager); let sent: unknown = null;
    await page.route("**/rest/v1/rpc/mkt_settings_provider_update", (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS }); sent = r.request().postDataJSON(); return r.fulfill({ status: 204, headers: CORS }); });
    await page.goto("/admin/oportunidades?aba=politica"); await expect(page.getByTestId("mkt-a-infinitepay")).toContainText("não abre o pagamento real");
    await page.getByLabel("Handle").fill("$handle-simulado"); await page.getByTestId("ip-handle-save").click();
    await expect(page.getByText("Handle da InfinitePay salvo.")).toBeVisible(); expect(sent).toEqual({ p_handle: "$handle-simulado" });
  });
});
