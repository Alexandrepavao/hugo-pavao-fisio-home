// NOVO — N64: portal único do fisioterapeuta/parceiro (menu em grupos, Oportunidades/Indicações/Academy/Pesquisas/Tutorial dentro da mesma casca, "Mais" no celular) e isolamento de acesso.
// Somente Dev (contas QA). Sempre `--workers=1`. Requer HP_QA_PASSWORD.
import { expect, test } from "@playwright/test";
import { collectErrors, loginAs } from "./helpers-novos";
import { Q, enableModule, signIn } from "./helpers-oport";

test.use({ locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
test.beforeAll(async () => { await enableModule(await signIn(Q.manager)); });

test.describe("@novo Portal único do fisioterapeuta e parceiro", () => {
  test.setTimeout(120_000);

  test("parceiro entra no portal: /fisio abre a casca única, com grupos e Indicações", async ({ context, page }) => {
    const errors = collectErrors(page); await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(context, Q.parceiro); await page.goto("/app"); await expect(page).toHaveURL(/\/(fisio|boas-vindas)$/, { timeout: 40_000 });   // /app leva ao portal (ou ao tutorial do 1º acesso)
    await page.goto("/fisio"); await expect(page).toHaveURL(/\/fisio$/);
    const side = page.getByRole("complementary", { name: "Menu Portal do fisioterapeuta" }); await expect(side).toBeVisible();
    for (const g of ["Atendimento", "Crescer", "Aprender"]) await expect(side.getByRole("group", { name: g })).toBeVisible();
    for (const n of ["Início", "Pacientes", "Agenda", "Oportunidades", "Indicações", "Academy", "Pesquisas", "Tutorial"]) await expect(side.getByRole("link", { name: n })).toBeVisible();
    await side.getByRole("link", { name: "Indicações" }).click(); await expect(page).toHaveURL(/\/parceiro$/);
    await expect(page.getByTestId("fisio-shell")).toBeVisible(); await expect(page.getByRole("heading", { name: "Minhas indicações" })).toBeVisible({ timeout: 30_000 });
    expect(errors.filter((e) => !/403|permission|42501|Failed to load resource/i.test(e)), errors.join(" | ")).toEqual([]);
  });

  test("Oportunidades, Pesquisas e Tutorial abrem DENTRO da casca do portal (mesmo menu), e Pacientes não quebra para quem não tem vínculos", async ({ context, page }) => {
    const errors = collectErrors(page); await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(context, Q.parceiro); await page.goto("/fisio");
    const side = page.getByRole("complementary", { name: "Menu Portal do fisioterapeuta" });
    await side.getByRole("link", { name: "Oportunidades" }).click(); await expect(page).toHaveURL(/\/academy\/oportunidades/);
    await expect(page.getByTestId("fisio-shell")).toBeVisible(); await expect(page.getByTestId("banner-title")).toHaveText("HP Oportunidades", { timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Oportunidades" }).first()).toHaveAttribute("aria-current", "page");
    await side.getByRole("link", { name: "Pesquisas" }).click(); await expect(page).toHaveURL(/\/pesquisas$/); await expect(page.getByTestId("fisio-shell")).toBeVisible();
    await side.getByRole("link", { name: "Tutorial" }).click(); await expect(page).toHaveURL(/\/boas-vindas$/); await expect(page.getByTestId("fisio-shell")).toBeVisible();
    await side.getByRole("link", { name: "Pacientes" }).click(); await expect(page).toHaveURL(/\/fisio\/pacientes$/); await expect(page.getByTestId("fisio-shell")).toBeVisible();
    await expect(page.getByText("Sem permissão")).toHaveCount(0);
    expect(errors.filter((e) => !/403|permission|42501|Failed to load resource/i.test(e)), errors.join(" | ")).toEqual([]);
  });

  test("fisioterapeuta também vê Oportunidades dentro do portal, mas não vê Indicações (não é parceiro cadastrado)", async ({ context, page }) => {
    await page.setViewportSize({ width: 1280, height: 800 }); await loginAs(context, Q.fisio); await page.goto("/fisio");
    const side = page.getByRole("complementary", { name: "Menu Portal do fisioterapeuta" });
    await expect(side.getByRole("link", { name: "Oportunidades" })).toBeVisible({ timeout: 30_000 }); await expect(side.getByRole("link", { name: "Indicações" })).toHaveCount(0);
    await side.getByRole("link", { name: "Oportunidades" }).click(); await expect(page.getByTestId("fisio-shell")).toBeVisible(); await expect(page.getByTestId("banner-title")).toHaveText("HP Oportunidades", { timeout: 30_000 });
  });

  test("celular: barra com 4 abas e Mais (Indicações, Academy, Pesquisas, Tutorial…), sem rolagem lateral", async ({ context, page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await loginAs(context, Q.parceiro); await page.goto("/fisio");
    const bar = page.getByRole("navigation", { name: "Seções" });
    for (const t of ["Início", "Pacientes", "Agenda", "Oportunidades"]) await expect(bar.getByRole("link", { name: t })).toBeVisible({ timeout: 30_000 });
    await bar.getByTestId("tab-mais").click();
    for (const t of ["Indicações", "Academy", "Pesquisas", "Tutorial", "Repasses"]) await expect(page.getByRole("menuitem", { name: t })).toBeVisible();
    await page.keyboard.press("Escape");
    const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })); expect(w.sw, `rolagem lateral (${w.sw} > ${w.iw})`).toBeLessThanOrEqual(w.iw + 1);
  });

  test("isolamento: paciente e aluno não abrem /fisio nem /parceiro; parceiro não abre /admin", async ({ context, page }) => {
    for (const [who, paths] of [[Q.paciente, ["/fisio", "/parceiro", "/admin"]], [Q.parceiro, ["/admin"]]] as const) {
      await loginAs(context, who);
      for (const p of paths) { await page.goto(p); await expect(page.getByText("Sem permissão").first(), `${who} ${p}`).toBeVisible({ timeout: 30_000 }); }
    }
  });
});
