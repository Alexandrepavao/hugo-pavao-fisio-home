import { test, expect, type Page } from "@playwright/test";
import { PASSWORD } from "../helpers";
import { QA, createConfirmedUser, deleteAuthUser, devSql, loginAs } from "../release/helpers-release";

// @novo — ACESSOS POR ÁREA em /admin/equipe (Dev): o gestor cadastra um administrador (sem função de gestor) ou uma pessoa com áreas combinadas, e depois altera os acessos de quem já tem conta.
// REAL: tela, banco (convites por acesso, papéis, revogação, RLS) e o que cada pessoa realmente enxerga. SIMULADO (declarado): a criação da conta e a confirmação do e-mail (createConfirmedUser);
// o teste nunca envia mensagem.
const RUN = Date.now().toString(36); const EMAIL = (k: string) => `n45.${k}.${RUN}@hp-test.dev`;
const NOME_ADM = `Administradora N45 ${RUN}`; const NOME_MIX = `Mista N45 ${RUN}`;
const S: Record<string, string> = {}; const users: string[] = [];
const q1 = async <T,>(sql: string) => ((await devSql(sql)) as T[])[0];
const abrir = async (p: Page) => { await p.goto("/admin/equipe"); await expect(p.getByTestId("team-register")).toBeVisible({ timeout: 45_000 }); };
const cadastrar = async (p: Page, nome: string, email: string, areas: string[], unidade?: string) => {
  await p.locator("#in").fill(nome); await p.locator("#ie").fill(email);
  for (const a of areas) await p.getByTestId(`area-${a}`).check();
  if (unidade) await p.locator("#iu").selectOption({ value: unidade });
  await p.getByTestId("team-register-btn").click(); await expect(p.getByText(new RegExp(`Cadastro de ${nome} criado`))).toBeVisible({ timeout: 30_000 });
};
const linha = (p: Page, nome: string) => p.getByTestId("team-row").filter({ hasText: nome });

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000, trace: "off" });
test.describe.serial("@novo HP — acessos por área (gestão)", () => {
  test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
  test.setTimeout(240_000);

  test.beforeAll(async () => {
    Object.assign(S, await q1<{ unit: string }>(`select (select id::text from public.units where slug = 'sao-paulo') unit`));
  });
  test.afterAll(async () => {
    const ems = [EMAIL("adm"), EMAIL("mix")].map((e) => `'${e}'`).join(",");
    await devSql(`delete from public.invitations where email in (${ems}); delete from public.role_assignments where user_id in (select id from auth.users where email in (${ems}));
      delete from public.org_memberships where user_id in (select id from auth.users where email in (${ems})); delete from public.user_accounts where email in (${ems});
      delete from public.people where full_name in ('${NOME_ADM}', '${NOME_MIX}')`).catch(() => null);
    for (const u of users) await deleteAuthUser(u).catch(() => null);
  });

  test("1. o gestor cadastra um administrador: ele abre a gestão, mas não concede acessos nem cria gestores", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage(); await abrir(p);
    await expect(p.getByTestId("area-ops_admin")).toBeVisible();   // só o gestor vê esta opção
    await cadastrar(p, NOME_ADM, EMAIL("adm"), ["ops_admin"]);
    const d = await q1<{ n: number; manager: number }>(`select (select count(*)::int from public.invitations where email = '${EMAIL("adm")}' and role = 'ops_admin' and accepted_at is null) n,
      (select count(*)::int from public.invitations where email = '${EMAIL("adm")}' and role = 'manager') manager`);
    expect(d).toEqual({ n: 1, manager: 0 });
    await c.close();
    S.uAdm = await createConfirmedUser(EMAIL("adm"), PASSWORD); users.push(S.uAdm);   // SIMULADO: criou a conta e confirmou
    expect((await q1<{ n: number }>(`select count(*)::int n from public.role_assignments where user_id = '${S.uAdm}' and role = 'ops_admin' and revoked_at is null`)).n).toBe(1);
    expect((await q1<{ n: number }>(`select count(*)::int n from public.role_assignments where user_id = '${S.uAdm}' and role = 'manager'`)).n, "não tem função de gestor").toBe(0);
    await devSql(`update public.role_assignments set valid_from = now() - interval '5 minutes' where user_id = '${S.uAdm}'`);   // relógio do navegador pode estar atrás do banco
    const a = await browser.newContext(); await loginAs(a, EMAIL("adm")); const q = await a.newPage(); await abrir(q);
    await expect(q.getByTestId("area-manager")).toHaveCount(0); await expect(q.getByTestId("area-ops_admin")).toHaveCount(0);   // não concede Gestor nem Administrador
    await expect(q.getByTestId("area-sales")).toBeVisible(); await a.close();
  });

  test("2. áreas combinadas: um convite por acesso e a pessoa só abre o que foi marcado", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage(); await abrir(p);
    await cadastrar(p, NOME_MIX, EMAIL("mix"), ["sales", "finance"], S.unit);
    expect((await q1<{ n: number }>(`select count(*)::int n from public.invitations where email = '${EMAIL("mix")}' and role in ('sales','finance') and accepted_at is null and person_id is not null`)).n).toBe(2);
    await c.close();
    S.uMix = await createConfirmedUser(EMAIL("mix"), PASSWORD); users.push(S.uMix);
    const r = await q1<{ papeis: string }>(`select string_agg(role::text, ',' order by role::text) papeis from public.role_assignments where user_id = '${S.uMix}' and revoked_at is null`); expect(r.papeis).toBe("finance,sales");
    await devSql(`update public.role_assignments set valid_from = now() - interval '5 minutes' where user_id = '${S.uMix}'`);
    const m = await browser.newContext(); await loginAs(m, EMAIL("mix")); const q = await m.newPage();
    await q.goto("/admin/academy"); await expect(q.getByRole("alert")).toContainText("Sem permissão", { timeout: 45_000 });   // Academy não foi marcada
    await q.goto("/admin/equipe"); await expect(q.getByRole("alert")).toContainText("Sem permissão", { timeout: 30_000 });   // nem a gestão de acessos
    await q.goto("/admin/financeiro"); await expect(q.getByRole("alert")).toHaveCount(0, { timeout: 30_000 }); await m.close();
  });

  test("3. alterar acessos de quem já tem conta: marcar concede, desmarcar revoga na hora", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage(); await abrir(p);
    await linha(p, NOME_MIX).getByTestId("team-access").click(); const dlg = p.getByTestId("team-access-dialog"); await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId("area-sales")).toBeChecked(); await expect(dlg.getByTestId("area-finance")).toBeChecked(); await expect(dlg.getByTestId("area-teacher")).not.toBeChecked();
    await dlg.getByTestId("area-finance").uncheck(); await dlg.getByTestId("area-teacher").check();
    await dlg.locator("#eu").selectOption({ value: S.unit });   // acesso novo por unidade pede a unidade
    await dlg.getByTestId("team-access-save").click(); await expect(p.getByText(new RegExp(`Acessos de ${NOME_MIX} atualizados`))).toBeVisible({ timeout: 30_000 });
    const r = await q1<{ papeis: string }>(`select string_agg(role::text, ',' order by role::text) papeis from public.role_assignments where user_id = '${S.uMix}' and revoked_at is null`);
    expect(r.papeis).toBe("sales,teacher"); await c.close();
    await devSql(`update public.role_assignments set valid_from = now() - interval '5 minutes' where user_id = '${S.uMix}'`);
    const m = await browser.newContext(); await loginAs(m, EMAIL("mix")); const q = await m.newPage();
    await q.goto("/admin/academy"); await expect(q.getByRole("alert")).toHaveCount(0, { timeout: 45_000 }); await expect(q.getByTestId("sidebar-configuracoes")).toBeVisible({ timeout: 30_000 });   // agora abre a Academy
    await m.close();
  });

  test("4. o gestor não retira o próprio acesso de gestão por aqui", async ({ browser }) => {
    const c = await browser.newContext(); await loginAs(c, QA.manager); const p = await c.newPage(); await abrir(p);
    await linha(p, "qa.manager@hp-test.dev").getByTestId("team-access").click(); const dlg = p.getByTestId("team-access-dialog"); await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId("area-manager")).toBeChecked(); await expect(dlg.getByTestId("area-manager")).toBeDisabled(); await c.close();
  });

  test("5. o administrador não consegue retirar nem mexer no acesso de um gestor", async ({ browser }) => {
    const a = await browser.newContext(); await loginAs(a, EMAIL("adm")); const p = await a.newPage(); await abrir(p);
    await linha(p, "qa.manager@hp-test.dev").getByTestId("team-access").click(); const dlg = p.getByTestId("team-access-dialog"); await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId("area-manager")).toHaveCount(0);   // a opção de gestor nem aparece para ele
    await a.close();
    expect((await q1<{ n: number }>(`select count(*)::int n from public.role_assignments where user_id = (select id from auth.users where email = '${QA.manager}') and role = 'manager' and revoked_at is null`)).n).toBe(1);
  });
});
