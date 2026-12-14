// HP Academy — revisão do conteúdo no painel: o gestor lê a aula, registra, resolve e reabre uma sugestão; o aluno não entra. Somente Dev (usa uma aula fictícia criada pelo teste).
import { expect, test } from "@playwright/test";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });

test.describe.serial("Academy: revisão de conteúdo", () => {
  test.setTimeout(180_000);
  const code = `N54.${runId}`; const titulo = `Aula de teste N54 ${runId}`;
  const limpar = async () => {
    await devSql(`delete from public.academy_review_notes where doc_code = '${code}'; delete from public.academy_review_docs where code = '${code}';`).catch(() => null);
  };
  test.beforeAll(async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar e limpar fixtures");
    await devSql(`insert into public.academy_review_docs (org_id, code, track, module, position, module_title, title, objective, tabs)
      select id, '${code}', 'care', 1, 7, 'Módulo do teste', '${titulo}', 'Objetivo do teste', '[["Material do aluno","<p>Texto do aluno N54</p>"],["Roteiro","<p>Texto do roteiro N54</p>"]]'::jsonb
        from public.organizations where slug = 'hp-group'`);
  });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await limpar(); });

  test("gestor lê a aula e registra, resolve e reabre uma sugestão", async ({ page, context }) => {
    const errors = collectErrors(page);
    await loginAs(context, QA.manager);
    await page.goto("/admin/academy/revisao");
    await page.getByRole("button", { name: new RegExp(titulo) }).click({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`aula=${code.replace(".", "\\.")}`));
    await expect(page.getByTestId("rv-texto")).toContainText("Texto do aluno N54");
    await page.getByRole("tab", { name: "Roteiro" }).click();
    await expect(page.getByTestId("rv-texto")).toContainText("Texto do roteiro N54");
    await page.getByLabel(/Nova sugestão sobre/).fill("Trocar o exemplo da abertura (N54).");
    await page.getByRole("button", { name: "Registrar sugestão" }).click();
    const nota = page.getByTestId("rv-nota");
    await expect(nota).toContainText("Trocar o exemplo da abertura (N54).");
    await expect(nota).toContainText("Roteiro");
    await nota.getByRole("button", { name: "Marcar como resolvida" }).click();
    await expect(nota).toContainText("resolvida por");
    await nota.getByRole("button", { name: "Reabrir" }).click();
    await expect(nota).not.toContainText("resolvida por");
    await page.getByRole("button", { name: "← Todos os módulos" }).click();
    await expect(page.getByRole("button", { name: new RegExp(titulo) })).toContainText("1 sugestão");
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("aluno não abre a tela nem lê o conteúdo", async ({ page, context }) => {
    const aluno = await signIn(QA.aluno);
    const r = await api(aluno).get(`academy_review_docs?select=code&code=eq.${code}`);
    expect(r.body).toEqual([]);
    await loginAs(context, QA.aluno);
    await page.goto("/admin/academy/revisao");
    await expect(page.getByText(titulo)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Revisão de conteúdo" })).toHaveCount(0);
  });
});
