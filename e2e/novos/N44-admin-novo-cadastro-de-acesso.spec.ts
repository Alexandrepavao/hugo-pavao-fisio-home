import { test, expect } from "@playwright/test";
import { PASSWORD } from "../helpers";
import { QA, createConfirmedUser, deleteAuthUser, devSql, loginAs } from "../release/helpers-release";

// @novo — NOVO CADASTRO DE ACESSO NO /admin/equipe (Dev): gestor cadastra uma pessoa da equipe (nome, e-mail, telefone, papel, unidade) e ela recebe o convite;
// a pessoa cria a própria senha. REAL: tela, banco (create_person, convite, gatilho de conta) e papéis. SIMULADO (declarado): a criação da conta e a confirmação do e-mail
// pela pessoa (createConfirmedUser) e o envio do e-mail (o ambiente local não tem a função de envio; o teste nunca envia mensagem).
const RUN = Date.now().toString(36); const EMAIL = (k: string) => `n44.${k}.${RUN}@hp-test.dev`;
const NOME_COM = `Camila Duarte N44 ${RUN}`; const NOME_FIS = `Renato Lima N44 ${RUN}`; const FONE = "(11) 98877-6655";
const S: Record<string, string> = {}; const users: string[] = [];
const q1 = async <T,>(sql: string) => ((await devSql(sql)) as T[])[0];

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000, trace: "off" });
test.describe.serial("@novo HP — novo cadastro de acesso (gestão)", () => {
  test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    const o = await q1<{ org: string; unit: string }>(`select (select id::text from public.organizations where slug = 'hp-group') org, (select id::text from public.units where slug = 'sao-paulo') unit`);
    Object.assign(S, o);
  });
  test.afterAll(async () => {
    const ems = [EMAIL("com"), EMAIL("fis"), EMAIL("ops")].map((e) => `'${e}'`).join(",");
    await devSql(`delete from public.professional_units where professional_id in (select id from public.professionals where display_name in ('${NOME_FIS}'));
      delete from public.invitations where email in (${ems}); delete from public.role_assignments where user_id in (select id from auth.users where email in (${ems}));
      delete from public.org_memberships where user_id in (select id from auth.users where email in (${ems}));
      delete from public.professionals where display_name in ('${NOME_FIS}'); delete from public.user_accounts where email in (${ems});
      delete from public.people where full_name in ('${NOME_COM}', '${NOME_FIS}')`).catch(() => null);
    for (const u of users) await deleteAuthUser(u).catch(() => null);
  });

  test("1. o gestor cadastra uma pessoa da equipe e o convite fica ligado ao cadastro", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage();
    await p.goto("/admin/equipe"); await expect(p.getByTestId("team-register")).toBeVisible({ timeout: 30_000 });
    const papeis = await p.locator("#ir option").allTextContents(); expect(papeis).not.toContain("Paciente/aluno"); expect(papeis).not.toContain("Parceiro");   // pacientes e parceiros entram por Pessoas
    await p.locator("#in").fill(NOME_COM); await p.locator("#ie").fill(EMAIL("com")); await p.locator("#ip").fill(FONE);
    await p.locator("#ir").selectOption("sales"); await p.locator("#iu").selectOption({ value: S.unit });
    await p.getByTestId("team-register-btn").click();
    await expect(p.getByText(new RegExp(`Cadastro de ${NOME_COM} criado`))).toBeVisible({ timeout: 30_000 });
    const d = await q1<{ pessoas: number; staff: number; email: number; fone: number; convite: number; ligado: number }>(`select
      (select count(*)::int from public.people where full_name = '${NOME_COM}') pessoas,
      (select count(*)::int from public.person_kinds k join public.people p on p.id = k.person_id where p.full_name = '${NOME_COM}' and k.kind = 'staff') staff,
      (select count(*)::int from public.person_contacts c join public.people p on p.id = c.person_id where p.full_name = '${NOME_COM}' and c.type = 'email' and lower(c.value) = '${EMAIL("com")}') email,
      (select count(*)::int from public.person_contacts c join public.people p on p.id = c.person_id where p.full_name = '${NOME_COM}' and c.type = 'phone') fone,
      (select count(*)::int from public.invitations where email = '${EMAIL("com")}' and role = 'sales' and accepted_at is null) convite,
      (select count(*)::int from public.invitations i join public.people p on p.id = i.person_id where i.email = '${EMAIL("com")}' and p.full_name = '${NOME_COM}') ligado`);
    expect(d).toEqual({ pessoas: 1, staff: 1, email: 1, fone: 1, convite: 1, ligado: 1 });
    await expect(p.getByRole("row").filter({ hasText: NOME_COM }).filter({ hasText: EMAIL("com") })).toBeVisible();   // aparece em "Convites abertos" com o nome
    await c.close();
  });

  test("2. cadastro parecido pede confirmação e cancelar não cria nada", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage();
    await p.goto("/admin/equipe"); await expect(p.getByTestId("team-register")).toBeVisible({ timeout: 30_000 });
    await p.locator("#in").fill(NOME_COM); await p.locator("#ie").fill(EMAIL("com")); await p.locator("#ir").selectOption("sales"); await p.locator("#iu").selectOption({ value: S.unit });
    await p.getByTestId("team-register-btn").click();
    const dlg = p.getByRole("dialog"); await expect(dlg).toContainText("Já existe um cadastro parecido", { timeout: 30_000 }); await dlg.getByRole("button", { name: /cancelar/i }).click();
    await expect(p.getByText("Nada foi criado.")).toBeVisible();
    expect((await q1<{ n: number }>(`select count(*)::int n from public.people where full_name = '${NOME_COM}'`)).n).toBe(1);
    await c.close();
  });

  test("3. a pessoa cria a conta: nome, cadastro e papel já chegam certos, e ela não abre a gestão de acessos", async ({ browser }) => {
    S.uCom = await createConfirmedUser(EMAIL("com"), PASSWORD); users.push(S.uCom);   // SIMULADO: criou a conta e confirmou o e-mail
    const a = await q1<{ nome: string | null; pessoa: boolean; papel: number; aceito: number }>(`select
      (select display_name from public.user_accounts where user_id = '${S.uCom}') nome,
      (select person_id is not null from public.user_accounts where user_id = '${S.uCom}') pessoa,
      (select count(*)::int from public.role_assignments where user_id = '${S.uCom}' and role = 'sales' and revoked_at is null) papel,
      (select count(*)::int from public.invitations where email = '${EMAIL("com")}' and accepted_at is not null) aceito`);
    expect(a).toEqual({ nome: NOME_COM, pessoa: true, papel: 1, aceito: 1 });
    const c = await browser.newContext(); await loginAs(c, EMAIL("com")); const p = await c.newPage();
    await p.goto("/admin"); await expect(p.getByTestId("sidebar-configuracoes")).toBeVisible({ timeout: 45_000 });
    await p.goto("/admin/equipe"); await expect(p.getByRole("alert")).toContainText("Sem permissão", { timeout: 30_000 });
    await c.close();
  });

  test("4. fisioterapeuta nasce com cadastro de profissional e o portal abre", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage();
    await p.goto("/admin/equipe"); await expect(p.getByTestId("team-register")).toBeVisible({ timeout: 30_000 });
    await p.locator("#in").fill(NOME_FIS); await p.locator("#ie").fill(EMAIL("fis")); await p.locator("#ir").selectOption("physio"); await p.locator("#iu").selectOption({ value: S.unit });
    await p.getByTestId("team-register-btn").click(); await expect(p.getByText(new RegExp(`Cadastro de ${NOME_FIS} criado`))).toBeVisible({ timeout: 30_000 });
    const pr = await q1<{ n: number; un: number; conv: number }>(`select (select count(*)::int from public.professionals pr join public.people pe on pe.id = pr.person_id where pr.display_name = '${NOME_FIS}' and pe.full_name = '${NOME_FIS}') n,
      (select count(*)::int from public.professional_units pu join public.professionals pr on pr.id = pu.professional_id where pr.display_name = '${NOME_FIS}' and pu.unit_id = '${S.unit}') un,
      (select count(*)::int from public.invitations where email = '${EMAIL("fis")}' and role = 'physio' and professional_id is not null) conv`);
    expect(pr).toEqual({ n: 1, un: 1, conv: 1 });
    await c.close();
    S.uFis = await createConfirmedUser(EMAIL("fis"), PASSWORD); users.push(S.uFis);   // SIMULADO: criou a conta e confirmou
    expect((await q1<{ n: number }>(`select count(*)::int n from public.professionals where display_name = '${NOME_FIS}' and user_id = '${S.uFis}' and active`)).n).toBe(1);
    const f = await browser.newContext(); await loginAs(f, EMAIL("fis")); const q = await f.newPage();
    await q.goto("/fisio"); await expect(q.getByText(/(Bom dia|Boa tarde|Boa noite), Renato/)).toBeVisible({ timeout: 45_000 });   // o nome do cadastro chega à saudação
    await expect(q.getByText(/Sem permissão ou falha ao carregar/)).toHaveCount(0, { timeout: 30_000 }); await f.close();
  });

  test("5. administrador operacional não vê Gestor nem Administrador operacional entre os papéis", async ({ browser }) => {
    S.uOps = await createConfirmedUser(EMAIL("ops"), PASSWORD); users.push(S.uOps);
    await devSql(`insert into public.user_accounts (user_id, org_id, email, display_name) values ('${S.uOps}', '${S.org}', '${EMAIL("ops")}', 'Admin N44') on conflict (user_id) do nothing;
      insert into public.org_memberships (user_id, org_id, status, is_default) values ('${S.uOps}', '${S.org}', 'active', true) on conflict (user_id, org_id) do update set status = 'active';
      insert into public.role_assignments (org_id, user_id, role, unit_id, valid_from) values ('${S.org}', '${S.uOps}', 'ops_admin', null, now() - interval '5 minutes') on conflict do nothing   -- vigência no passado: o relógio do navegador pode estar alguns instantes atrás do banco`);
    const c = await browser.newContext(); await loginAs(c, EMAIL("ops")); const p = await c.newPage();
    await p.goto("/admin/equipe"); await expect(p.getByTestId("team-register")).toBeVisible({ timeout: 45_000 });
    const papeis = await p.locator("#ir option").allTextContents(); expect(papeis).not.toContain("Gestor"); expect(papeis).not.toContain("Administrador operacional"); expect(papeis).toContain("Comercial");
    await c.close();
  });
});
