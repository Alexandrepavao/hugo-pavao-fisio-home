// HP Chat · Sprint 02.7 — Conciliação financeira com a fatura da Meta. Banco REAL do Dev (nunca produção). Nada é enviado à Meta e nenhum e-mail sai:
// o razão de custos recebe linhas próprias (wamid.N77E2E…), as faturas têm número N77E2E-… e tudo é removido no fim (inclusive o documento no bucket privado e as contas a pagar de teste).
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { ANON, SUPABASE_URL } from "../helpers";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });

const DIR = "docs/hp-chat-sprint-02/img-02-7";
const shot = async (page: Page, name: string, full = true) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const rows = (sql: string) => devSql(sql) as Promise<Record<string, unknown>[]>;
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

// meses (fuso de São Paulo): m1 = mês anterior, m2 = dois meses atrás
const spNow = new Date(Date.now() - 3 * 3600e3);
const pad = (n: number) => String(n).padStart(2, "0");
const firstOf = (back: number) => new Date(Date.UTC(spNow.getUTCFullYear(), spNow.getUTCMonth() - back, 1));
const lastOf = (back: number) => new Date(Date.UTC(spNow.getUTCFullYear(), spNow.getUTCMonth() - back + 1, 0));
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const MON = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const label = (back: number) => `${MON[firstOf(back).getUTCMonth()]}/${firstOf(back).getUTCFullYear()}`;
const brl = (micros: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(micros / 1e6);
const br = (n: number) => n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");

test.describe.serial("@novos Conciliação financeira do HP Chat (Sprint 02.7)", () => {
  test.setTimeout(300_000);
  const ph = `7${String(Date.now()).slice(-14)}`; const num = (n: number) => `N77E2E-${runId}-${n}`; const startedAt = new Date().toISOString();
  let orgId = ""; let unitId = ""; let refM1 = 0; let refM2 = 0; let catExisted = false; let settingsExisted = false; let docPaths: string[] = [];
  const org = () => `(select org_id from public.units where id = '${unitId}')`;
  const clean = async () => {
    if (!unitId) unitId = ((await rows(`select id from public.units where slug = 'sao-paulo'`))[0]?.id as string) ?? "";
    if (!unitId) return;
    const paths = ((await rows(`select document_path from public.chat_invoices where invoice_number like 'N77E2E-${runId}-%' and document_path is not null`).catch(() => [])) as { document_path: string }[]).map((r) => r.document_path); docPaths = [...new Set([...docPaths, ...paths])];
    const inv = `select id from public.chat_invoices where invoice_number like 'N77E2E-${runId}-%'`;
    await devSql(`set session_replication_role = replica; delete from public.payables where supplier = 'Meta Platforms' and description like '%N77E2E-${runId}-%'`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_expense_proposal_lines where proposal_id in (select id from public.chat_expense_proposals where invoice_id in (${inv})); delete from public.chat_expense_proposals where invoice_id in (${inv})`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_recon_events where recon_id in (select id from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}')); delete from public.chat_recon_adjustments where recon_id in (select id from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}'));`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}') and updated_at >= '${startedAt}'::timestamptz - interval '1 minute'`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_invoices where invoice_number like 'N77E2E-${runId}-%'`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_message_cost where provider_message_id like 'wamid.N77E2E${runId}%'`).catch(() => null);
    await devSql(`delete from public.chat_accounts where phone_number_id = '${ph}'`).catch(() => null);
    if (!catExisted) await devSql(`delete from public.finance_categories where org_id = ${org()} and name = 'Tecnologia e comunicação' and not exists (select 1 from public.payables p where p.category_id = finance_categories.id)`).catch(() => null);
    if (settingsExisted) await devSql(`update public.chat_recon_settings set conversion_enabled = false where org_id = ${org()}`).catch(() => null);
    else await devSql(`set session_replication_role = replica; delete from public.chat_recon_settings where org_id = ${org()}`).catch(() => null);
  };
  test.afterAll(async () => {
    if (!process.env.SUPABASE_ACCESS_TOKEN) return;
    await clean();
    // documentos de teste (e restos de execuções interrompidas): removidos pela API de armazenamento, com a sessão do gestor
    const left = ((await rows(`select name from storage.objects where bucket_id = 'chat-finance-docs' and name like '%-fatura-n77.pdf'`).catch(() => [])) as { name: string }[]).map((r) => r.name); docPaths = [...new Set([...docPaths, ...left])];
    if (docPaths.length) { const s = await signIn(QA.manager); for (const p of docPaths) { const r = await fetch(`${SUPABASE_URL}/storage/v1/object/chat-finance-docs/${p.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE", headers: { apikey: ANON, authorization: `Bearer ${s.access_token}` } }).catch(() => null); if (!r?.ok) console.warn(`documento de teste não removido (${r?.status}): ${p}`); } }
  });
  const goConc = async (page: Page, section?: string) => {
    await page.goto("/admin/crm/custos?aba=conciliacao"); await expect(page.getByTestId("custos-conciliacao")).toBeVisible({ timeout: 40_000 });
    if (section) await page.getByTestId(`conc-${section}`).click();
  };

  test("fixture: conta de teste e razão de custos próprio nos dois meses anteriores (só no Dev)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean(); unitId = (await rows(`select id from public.units where slug = 'sao-paulo'`))[0].id as string; orgId = (await rows(`select org_id from public.units where id = '${unitId}'`))[0].org_id as string;
    catExisted = (await rows(`select 1 from public.finance_categories where org_id = '${orgId}' and name = 'Tecnologia e comunicação' and kind = 'expense'`)).length > 0;
    settingsExisted = (await rows(`select 1 from public.chat_recon_settings where org_id = '${orgId}'`)).length > 0;
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values ('${orgId}', '${unitId}', '${ph}', '8${ph.slice(1)}', 'team')`);
    const acc = (await rows(`select id from public.chat_accounts where phone_number_id = '${ph}'`))[0].id as string;
    const ins = (day: string, n: number, k: string) => `insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at)
      select '${orgId}', '${acc}', '${unitId}', 'wamid.N77E2E${runId}${k}' || g, 'classificado', 35000, 'utility', 'utility', 35000, now(), 35000, now(), false, ('${day}'::date + interval '12 hours') at time zone 'America/Sao_Paulo' from generate_series(1, ${n}) g`;
    await devSql(ins(iso(new Date(firstOf(1).getTime() + 3 * 864e5)), 3, "a")); await devSql(ins(iso(new Date(firstOf(2).getTime() + 3 * 864e5)), 2, "b"));
    const ref = async (back: number) => Number((await rows(`select coalesce(sum(amount_micros), 0)::bigint s from public.chat_message_cost where org_id = '${orgId}' and level <> 'nao_cobrada' and bucket_at >= ('${iso(firstOf(back))}'::date)::timestamp at time zone 'America/Sao_Paulo' and bucket_at < ('${iso(firstOf(back - 1))}'::date)::timestamp at time zone 'America/Sao_Paulo'`))[0].s);
    refM1 = await ref(1); refM2 = await ref(2); expect(refM1).toBeGreaterThanOrEqual(105000); expect(refM2).toBeGreaterThanOrEqual(70000);
    const probe = await rows(`select count(*)::int n from public.chat_invoices where org_id = '${orgId}' and competence in ('${iso(firstOf(1))}', '${iso(firstOf(2))}')`); expect(Number(probe[0].n), "o Dev já tem faturas nesses meses: o teste precisa de meses sem fatura").toBe(0);
  });

  test("Fechamento mensal: 12 meses, mês anterior aguardando fatura e detalhe sem números inventados", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager); await goConc(page);
    await expect(page.getByTestId("recon-fechamento")).toBeVisible(); await expect(page.getByTestId("recon-mes")).toHaveCount(12);
    const m1 = page.getByTestId("recon-mes").filter({ hasText: label(1) }); await expect(m1).toHaveAttribute("data-status", "aguardando_fatura");
    await m1.getByTestId("recon-abrir").click(); await expect(page.getByTestId("recon-sem-fatura")).toBeVisible({ timeout: 20_000 }); await expect(page.getByTestId("recon-pendencias")).toContainText("Mês encerrado sem fatura");
    await expect(page.getByTestId("recon-detalhe")).not.toContainText("NaN"); await expect(page.getByTestId("recon-ajuste-form")).toHaveCount(0);       // sem fatura não há ajuste
    await shot(page, "desktop-1-fechamento-sem-fatura", true); expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Faturas: importação manual com documento privado, total calculado, duplicidade e abertura do documento por link temporário", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager); await goConc(page, "faturas");
    await expect(page.getByTestId("fat-secao")).toContainText("Uma fatura importada não muda");
    const original = (refM1 + 5000 + 10000) / 1e6;                              // líquido = original − créditos 0,01 = referência + 0,005 → dentro da tolerância de R$ 0,05
    const fill = async (n: string) => {
      await page.getByTestId("fat-conta").fill(`N77-${runId}`); await page.getByTestId("fat-numero").fill(n); await page.getByTestId("fat-de").fill(iso(firstOf(1))); await page.getByTestId("fat-ate").fill(iso(lastOf(1)));
      await page.getByTestId("fat-original").fill(br(original)); await page.getByTestId("fat-creditos").fill("0,01"); await page.getByTestId("fat-impostos").fill("0,02");
    };
    await fill(num(1)); await expect(page.getByTestId("fat-total")).toHaveValue(br(original - 0.01 + 0.02));
    await page.getByTestId("fat-arquivo").setInputFiles({ name: "fatura-n77.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% fatura de teste N77 ${runId}\n%%EOF\n`) });
    await page.getByTestId("fat-importar").click(); await expect(page.getByTestId("fat-form")).toContainText("Fatura importada", { timeout: 40_000 });
    const linha = page.getByTestId("fat-linha").filter({ hasText: num(1) }); await expect(linha).toBeVisible({ timeout: 20_000 }); await expect(linha.getByTestId("fat-doc")).toBeVisible();
    // a mesma fatura (mesmo número) não entra duas vezes; o arquivo enviado nessa tentativa não fica órfão
    await fill(num(1)); await page.getByTestId("fat-importar").click(); await expect(page.getByTestId("fat-form")).toContainText("já foi importada", { timeout: 30_000 });
    await expect(page.getByTestId("fat-linha").filter({ hasText: num(1) })).toHaveCount(1);
    // documento: link temporário assinado do bucket privado
    const [popup] = await Promise.all([context.waitForEvent("page"), linha.getByTestId("fat-doc").click()]); await popup.waitForLoadState("domcontentloaded").catch(() => null);
    expect(popup.url()).toContain("/storage/v1/object/sign/chat-finance-docs/"); expect(popup.url()).toContain("token="); await popup.close();
    expect(Number((await rows(`select count(*)::int n from public.audit_log where action = 'document_view' and created_at >= '${startedAt}'`))[0].n)).toBeGreaterThanOrEqual(1);
    const anon = await fetch(`${SUPABASE_URL}/storage/v1/object/public/chat-finance-docs/${docPathOf(await rows(`select document_path from public.chat_invoices where invoice_number = '${num(1)}'`))}`); expect(anon.status).toBeGreaterThanOrEqual(400);   // o bucket não é público
    // o documento usado por uma fatura nunca é apagado (nem pelo gestor); um documento solto — envio de importação que falhou — é apagado pelo app
    const sess = await signIn(QA.manager); const del = (path: string) => fetch(`${SUPABASE_URL}/storage/v1/object/chat-finance-docs/${path.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE", headers: { apikey: ANON, authorization: `Bearer ${sess.access_token}` } });
    const used = String((await rows(`select document_path from public.chat_invoices where invoice_number = '${num(1)}'`))[0].document_path); expect((await del(used)).ok).toBe(false);
    expect(Number((await rows(`select count(*)::int n from storage.objects where bucket_id = 'chat-finance-docs' and name = '${used}'`))[0].n)).toBe(1);
    const loose = `${orgId}/${crypto.randomUUID()}-solto-fatura-n77.pdf`; docPaths.push(loose);
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/chat-finance-docs/${loose.split("/").map(encodeURIComponent).join("/")}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${sess.access_token}`, "content-type": "application/pdf" }, body: "%PDF-1.4 solto" }); expect(up.ok).toBe(true);
    expect((await del(loose)).ok).toBe(true); docPaths = docPaths.filter((x) => x !== loose);
    await shot(page, "desktop-2-faturas", true);
    // o mês passou a conciliado e o detalhe mostra a composição
    await goConc(page); const m1 = page.getByTestId("recon-mes").filter({ hasText: label(1) }); await expect(m1).toHaveAttribute("data-status", "conciliado", { timeout: 20_000 });
    await m1.getByTestId("recon-abrir").click(); await expect(page.getByTestId("recon-liquido")).toContainText(brl(refM1 + 5000), { timeout: 20_000 });
    await expect(page.getByTestId("recon-total")).toBeVisible(); await expect(page.getByTestId("recon-diferenca")).toContainText("Dentro da tolerância"); await expect(page.getByTestId("recon-diferenca")).toContainText("nenhuma mensagem individual é marcada como faturada");
    await shot(page, "desktop-3-fechamento-conciliado", true); expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Faturas por CSV: linha válida entra, duplicada é ignorada e linha com erro é mostrada sem entrar", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager); await goConc(page, "faturas");
    const csv = ["conta;numero;periodo_inicio;periodo_fim;emissao;vencimento;moeda;valor;impostos;creditos;ajustes;total",
      `N77-${runId};${num(2)};${iso(firstOf(2))};${iso(lastOf(2))};;;BRL;${br(refM2 / 1e6 + 2).replace(".", ",")};0;0;0;`,
      `N77-${runId};${num(3)};2026-13-45;${iso(lastOf(2))};;;BRL;1,00;0;0;0;1,00`,
      `N77-${runId};${num(1)};${iso(firstOf(1))};${iso(lastOf(1))};;;BRL;${br(original())};0,02;0,01;0;`].join("\r\n");
    await page.getByTestId("fat-csv-arquivo").setInputFiles({ name: "faturas-n77.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(page.getByTestId("fat-csv-linha")).toHaveCount(3); await expect(page.getByTestId("fat-csv-linha").nth(1)).toContainText("data inválida"); await expect(page.getByTestId("fat-csv-importar")).toContainText("Importar 2 fatura(s)");
    await shot(page, "desktop-4-faturas-csv", false);
    await page.getByTestId("fat-csv-importar").click(); await expect(page.getByTestId("fat-csv")).toContainText("1 importada(s), 1 já existente(s)", { timeout: 40_000 });
    await expect(page.getByTestId("fat-linha").filter({ hasText: num(2) })).toBeVisible({ timeout: 20_000 }); await expect(page.getByTestId("fat-linha").filter({ hasText: num(3) })).toHaveCount(0);
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Mês divergente: revisão, ajuste justificado, fechamento e reabertura com histórico", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager); await goConc(page);
    const m2 = page.getByTestId("recon-mes").filter({ hasText: label(2) }); await expect(m2).toHaveAttribute("data-status", "divergente", { timeout: 20_000 });
    await m2.getByTestId("recon-abrir").click(); await expect(page.getByTestId("recon-diferenca")).toContainText("Acima da tolerância", { timeout: 20_000 });
    await page.getByTestId("recon-revisao").click(); await expect(m2).toHaveAttribute("data-status", "em_revisao", { timeout: 20_000 }); await page.getByTestId("recon-revisao").click(); await expect(m2).toHaveAttribute("data-status", "divergente", { timeout: 20_000 });
    // ajuste sem justificativa é recusado; com justificativa fecha a diferença
    await page.getByTestId("recon-aj-valor").fill("2,00"); await page.getByTestId("recon-aj-motivo").fill("x"); await page.getByTestId("recon-aj-salvar").click(); await expect(page.getByTestId("recon-detalhe")).toContainText("justificativa", { timeout: 20_000 }); await expect(page.getByTestId("recon-ajuste")).toHaveCount(0);
    await page.getByTestId("recon-aj-motivo").fill("Crédito promocional da Meta (teste N77)"); await page.getByTestId("recon-aj-salvar").click();
    await expect(page.getByTestId("recon-ajuste")).toHaveCount(1, { timeout: 20_000 }); await expect(page.getByTestId("recon-ajuste")).toContainText("Crédito promocional"); await expect(m2).toHaveAttribute("data-status", "conciliado", { timeout: 20_000 });
    await page.getByTestId("recon-fechar-nota").fill("Conferido com a fatura de teste N77"); await page.getByTestId("recon-fechar").click(); await expect(page.getByTestId("recon-detalhe")).toContainText("Mês fechado", { timeout: 20_000 });
    await expect(page.getByTestId("recon-ajuste-form")).toHaveCount(0); await expect(m2).toContainText("Gestor");
    await shot(page, "desktop-5-mes-fechado", true);
    await page.getByTestId("recon-reabrir-motivo").fill("curto"); await page.getByTestId("recon-reabrir").click(); await expect(page.getByTestId("recon-detalhe")).toContainText("mínimo de 10", { timeout: 20_000 });
    await page.getByTestId("recon-reabrir-motivo").fill("Nova mensagem do mês precisa entrar na conferência"); await page.getByTestId("recon-reabrir").click(); await expect(page.getByTestId("recon-ajuste-form")).toBeVisible({ timeout: 20_000 });
    await page.getByText(/Histórico do mês/).click(); await expect(page.getByTestId("recon-detalhe")).toContainText("Mês fechado"); await expect(page.getByTestId("recon-detalhe")).toContainText("Mês reaberto"); await expect(page.getByTestId("recon-detalhe")).toContainText("Ajuste manual");
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Proposta de lançamento: revisão humana, categoria criada pelo gestor, conversão em conta EM ABERTO sem pagamento", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager); await goConc(page, "faturas");
    await page.getByTestId("fat-linha").filter({ hasText: num(1) }).getByTestId("fat-proposta").click(); await expect(page.getByTestId("fat-secao")).toContainText("Proposta preparada", { timeout: 30_000 });
    await page.getByTestId("conc-propostas").click(); const card = page.getByTestId("prop-card").filter({ hasText: num(1) }); await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("Meta Platforms"); await expect(card).toContainText("Tecnologia e comunicação"); await expect(card).toContainText("WhatsApp Business API"); await expect(card.getByTestId("prop-linha").first()).toContainText("HP Chat ·");
    await expect(card.getByTestId("prop-converter")).toBeDisabled(); await expect(card.getByTestId("prop-pendencias")).toContainText("conversão em conta a pagar está desligada");
    await card.getByTestId("prop-aprovar").click(); await expect(card).toHaveAttribute("data-status", "aprovada", { timeout: 20_000 }); await expect(card.getByTestId("prop-converter")).toBeDisabled();       // aprovada, mas ainda bloqueada pelas pendências
    if (!catExisted) { await expect(card.getByTestId("prop-pendencias")).toContainText("não existe no plano de contas"); await card.getByTestId("prop-categoria").click(); await expect(page.getByTestId("prop-secao")).toContainText("Categoria criada", { timeout: 20_000 }); }
    await shot(page, "desktop-6-proposta", true);
    // a conversão só liga por decisão do gestor, nas configurações
    await page.getByTestId("conc-fechamento").click(); await page.getByTestId("recon-config").locator("summary").click(); await page.getByTestId("recon-conversao").click(); await expect(page.getByTestId("recon-config")).toContainText("Configuração salva", { timeout: 20_000 });
    await page.getByTestId("conc-propostas").click(); const card2 = page.getByTestId("prop-card").filter({ hasText: num(1) }); await expect(card2.getByTestId("prop-converter")).toBeEnabled({ timeout: 20_000 });
    await card2.getByTestId("prop-converter").click(); await expect(page.getByTestId("prop-secao")).toContainText("Nenhum pagamento", { timeout: 30_000 }); await expect(card2).toHaveAttribute("data-status", "convertida"); await expect(card2.getByTestId("prop-convertida")).toContainText("em aberto");
    const pay = await rows(`select count(*)::int n, coalesce(sum(amount_cents), 0)::int cents, bool_and(status = 'open') open_only, bool_and(supplier = 'Meta Platforms') sup, min(competence_month)::text comp from public.payables where description like '%${num(1)}%'`);
    expect(Number(pay[0].n)).toBeGreaterThanOrEqual(1); expect(pay[0].open_only).toBe(true); expect(pay[0].sup).toBe(true); expect(pay[0].comp).toBe(iso(firstOf(1)));
    expect(Number(pay[0].cents)).toBe(Math.round((original() - 0.01 + 0.02) * 100));
    expect(Number((await rows(`select count(*)::int n from public.payables where description like '%${num(1)}%' and (status <> 'open' or paid_at is not null)`))[0].n)).toBe(0);                  // nada pago
    await expect(card2.getByTestId("prop-converter")).toHaveCount(0); expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Permissões: quem não é administrador do HP Chat não acessa nada da conciliação", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    for (const email of [QA.comercial, QA.financeiro, QA.gestorUnidade]) {
      const s = await signIn(email); const g = api(s);
      for (const fn of ["chat_recon_overview", "chat_invoice_list", "chat_expense_proposals_list", "chat_recon_settings_get"]) { const r = await g.rpc(fn, fn === "chat_recon_overview" ? { p_months: 3 } : {}); expect(r.status, `${email} ${fn}`).toBeGreaterThanOrEqual(400); }
    }
    const mgr = api(await signIn(QA.manager)); expect((await mgr.rpc("chat_recon_overview", { p_months: 3 })).status).toBe(200);
  });

  test("Celular (390 px) e tela estreita: as quatro seções sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); const errs = collectErrors(page); await loginAs(context, QA.manager);
    for (const [w, h] of [[390, 844], [1366, 768]] as const) {
      await page.setViewportSize({ width: w, height: h }); await goConc(page);
      for (const s of ["fechamento", "faturas", "propostas", "meta"]) { await page.getByTestId(`conc-${s}`).click(); await page.waitForTimeout(500); await noOverflow(page); if (w === 390) await shot(page, `390-${s}`, false); }
    }
    expect(errs, errs.join("\n")).toEqual([]);
  });

  function original() { return (refM1 + 5000 + 10000) / 1e6; }
  function docPathOf(r: Record<string, unknown>[]) { return String(r[0]?.document_path ?? "inexistente").split("/").map(encodeURIComponent).join("/"); }
});
