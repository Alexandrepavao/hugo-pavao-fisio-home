import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { deflateSync, crc32 } from "node:zlib";
import { ANON, SUPABASE_URL } from "../helpers";
import { QA, collectErrors, loginAs, signIn } from "../release/helpers-release";

// @novo — HP AVALIAÇÃO POSTURAL (Dev; migration 158). Paciente 100% fictício ("Paciente QA Portal"), imagens sintéticas geradas aqui (nenhuma foto de pessoa).
// Cobre: consentimento bloqueia a foto, envio e confirmação, marcação de ângulo e reta com valor calculado, achados, resumo, finalizar, publicar, o paciente vê só o publicado
// (sem anotação interna nem achados), PDF (relatório montado), comparação com diferença, retirar da área do paciente e telas de computador e celular sem rolagem lateral.
test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000 });

const SECRET = "NOTA-INTERNA-E2E-NAO-PUBLICAR";
const SUMMARY = "Resumo em linguagem simples para o paciente, escrito pelo teste automatizado. ".repeat(5).trim();
const png = (w: number, h: number): Buffer => {
  const chunk = (t: string, d: Buffer) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, "ascii"); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 60 + ((x * 120) / w) | 0; raw[o + 1] = 90 + ((y * 100) / h) | 0; raw[o + 2] = 150; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};
const rpc = async (token: string, fn: string, body: unknown = {}) => { const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
const noHScroll = async (page: Page, where: string) => { const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })); expect(w.sw, `rolagem lateral em ${where} (${w.sw} > ${w.iw})`).toBeLessThanOrEqual(w.iw + 1); };
const setConsent = async (granted: boolean) => { const s = await signIn(QA.paciente); const r = await rpc(s.access_token, "consent_set", { p_kind: "imagem_video", p_granted: granted, p_version: "v0-minuta" }); expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); };
const fichaUrl = async () => { const s = await signIn(QA.fisio); const c = (await rpc(s.access_token, "prof_carteira")).body as { person_id: string; name: string }[]; const p = c.find((x) => x.name === "Paciente QA Portal"); expect(p, "paciente fictício na carteira da fisioterapeuta").toBeTruthy(); return `/fisio/pacientes?pessoa=${p!.person_id}&aba=postura`; };

const upload = async (page: Page, view: string) => {
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId(`upload-${view}`).click()]);
  await fc.setFiles({ name: `${view}.png`, mimeType: "image/png", buffer: png(400, 600) });
  await expect(page.getByTestId(`slot-${view}`).getByTestId("px-image")).toBeVisible({ timeout: 40_000 });
};
/** Toca na foto do editor em frações da imagem. */
const tap = async (page: Page, pts: [number, number][]) => { const st = page.getByTestId("px-marker").getByTestId("px-stage"); const box = await st.boundingBox(); expect(box).toBeTruthy(); for (const [fx, fy] of pts) await st.click({ position: { x: box!.width * fx, y: box!.height * fy } }); };
const newAssessment = async (page: Page) => { await page.goto(await fichaUrl()); await expect(page.getByTestId("posture-list")).toBeVisible({ timeout: 40_000 }); await page.getByTestId("posture-new").click(); await expect(page.getByTestId("posture-editor")).toBeVisible({ timeout: 30_000 }); };

let editorUrl = ""; let patientCtx: BrowserContext;

test.describe.serial("@novo HP Avaliação Postural", () => {
  test.afterAll(async () => { await patientCtx?.close(); await setConsent(true); });

  test("N54-1 sem consentimento de imagem, a foto fica bloqueada e o restante da avaliação segue disponível", async ({ page, context }) => {
    await setConsent(false); await loginAs(context, QA.fisio); const errors = collectErrors(page);
    await newAssessment(page);
    await expect(page.getByTestId("posture-consent-missing")).toBeVisible(); await expect(page.getByTestId("upload-anterior")).toBeDisabled();
    await expect(page.getByTestId("posture-summary")).toBeEnabled(); editorUrl = page.url();
    // o banco recusa mesmo por fora da tela
    const s = await signIn(QA.fisio); const id = new URL(page.url()).searchParams.get("postura")!;
    const r = await rpc(s.access_token, "posture_photo_register", { p_assessment: id, p_view: "anterior", p_width: 400, p_height: 600 });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(r.body)).toContain("consentimento");
    expect(errors.filter((x) => !/maplibre|tiles|net::|403|400/i.test(x)), errors.join("\n")).toEqual([]);
  });

  test("N54-2 foto, marcação de ângulo e reta (valor calculado), achados, resumo, finalizar e publicar", async ({ page, context }) => {
    await setConsent(true); await loginAs(context, QA.fisio); await page.goto(editorUrl); await expect(page.getByTestId("posture-editor")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("posture-consent-missing")).toHaveCount(0);
    await upload(page, "anterior"); await upload(page, "lateral_d");
    // marcar: ângulo reto (vértice no meio, um ponto acima, outro à direita) e uma reta horizontal
    await page.getByTestId("mark-anterior").click(); await expect(page.getByTestId("px-marker")).toBeVisible();
    await page.getByTestId("px-tool-angle3").click(); await tap(page, [[0.5, 0.2], [0.5, 0.5], [0.8, 0.5]]);
    await expect(page.getByTestId("px-mark-row")).toHaveCount(1); await expect(page.getByTestId("px-mark-value").first()).toHaveText("90,0°");
    await page.getByTestId("px-tool-line-h").click(); await tap(page, [[0.2, 0.7], [0.8, 0.7]]);
    await expect(page.getByTestId("px-mark-row")).toHaveCount(2); await expect(page.getByTestId("px-mark-value").nth(1)).toHaveText("0,0°");
    await page.getByLabel("Nome da marca 2").fill("Ombros"); await page.getByTestId("px-marks-save").click();
    await expect(page.getByText("Marcas salvas.")).toBeVisible({ timeout: 20_000 }); await expect(page.getByTestId("px-mark-value").nth(1)).toHaveText("0,0°");
    // achados, anotações e resumo
    await page.getByTestId("finding-add").click(); await page.getByLabel("Achado", { exact: true }).fill("Achado de teste automatizado"); await page.getByTestId("findings-save").click(); await expect(page.getByText("Achados salvos.")).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Como as fotos foram feitas").fill("1,5 m da parede, câmera na altura do quadril"); await page.getByTestId("posture-summary").fill(SUMMARY); await page.getByTestId("posture-internal").fill(SECRET);
    await page.getByTestId("posture-save").click(); await expect(page.getByText("Anotações salvas.")).toBeVisible({ timeout: 20_000 });
    // só a vista anterior vai ao paciente, com as marcas
    await page.getByTestId("share-anterior").click(); await expect(page.getByTestId("share-anterior")).toBeChecked({ timeout: 20_000 });   // a caixa só muda depois que o banco confirma
    await page.getByTestId("sharemarks-anterior").click(); await expect(page.getByTestId("sharemarks-anterior")).toBeChecked({ timeout: 20_000 });
    await page.getByText("Como o paciente vê").click(); await expect(page.getByTestId("posture-preview")).toBeVisible(); await expect(page.getByTestId("posture-preview").getByTestId("px-image")).toHaveCount(1, { timeout: 30_000 });
    await page.getByTestId("posture-finalize").click(); await expect(page.getByTestId("posture-readonly")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("px-tool-angle3")).toHaveCount(0);                       // finalizada: sem ferramentas
    await page.getByTestId("posture-publish-btn").click(); await page.getByRole("dialog").getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(page.getByText(/Publicada ao paciente \(versão 1\)/)).toBeVisible({ timeout: 20_000 });
    await noHScroll(page, "editor/desktop");
  });

  test("N54-3 o paciente vê só o publicado: resumo, foto marcada e marcas; nunca a anotação interna, os achados nem a vista não liberada", async ({ browser }) => {
    patientCtx = await browser.newContext({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" }); await loginAs(patientCtx, QA.paciente);
    const page = await patientCtx.newPage(); const errors = collectErrors(page);
    await page.goto("/paciente/evolucao"); const panel = page.getByTestId("patient-posture"); await expect(panel).toBeVisible({ timeout: 40_000 });
    const item = panel.getByTestId("patient-posture-item").first(); await expect(item).toContainText("Resumo em linguagem simples"); await expect(item.getByTestId("px-image")).toHaveCount(1, { timeout: 40_000 });
    await expect(item.getByTestId("px-mark")).toHaveCount(2); await expect(item).toContainText("Ombros");
    const html = await page.content(); expect(html).not.toContain(SECRET); expect(html).not.toContain("Achado de teste automatizado");
    // a API de arquivos confirma: só a foto publicada abre; a lateral não foi liberada
    const s = await signIn(QA.paciente); const sess = await signIn(QA.fisio); const id = new URL(editorUrl).searchParams.get("postura")!;
    const open = (await rpc(sess.access_token, "posture_open", { p_id: id })).body as { photos: { id: string; view: string; share_with_patient: boolean }[] };
    const lat = open.photos.find((p) => p.view === "lateral_d")!, ant = open.photos.find((p) => p.view === "anterior")!; expect(lat.share_with_patient).toBe(false);
    const sign = async (photo: string) => (await fetch(`${SUPABASE_URL}/storage/v1/object/sign/posture-private/${photo}/foto.jpg`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${s.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) })).status;
    expect(await sign(ant.id)).toBe(200); expect(await sign(lat.id)).toBeGreaterThanOrEqual(400);
    expect(errors.filter((x) => !/maplibre|tiles|net::|400/i.test(x)), errors.join("\n")).toEqual([]);
    await page.setViewportSize({ width: 375, height: 812 }); await page.reload(); await expect(page.getByTestId("patient-posture")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "paciente/celular");
  });

  test("N54-4 relatório em PDF é montado com as fotos, medidas, achados e resumo (a impressão é interceptada)", async ({ page, context }) => {
    await loginAs(context, QA.fisio);
    await page.addInitScript(() => { (window as unknown as { print: () => void }).print = () => { (window as unknown as { __rep: string }).__rep = document.querySelector('[data-testid="px-report"]')?.textContent ?? ""; window.dispatchEvent(new Event("afterprint")); }; });
    await page.goto(editorUrl); await expect(page.getByTestId("posture-editor")).toBeVisible({ timeout: 40_000 });
    await page.getByText("Relatório em PDF").click(); await page.getByTestId("posture-pdf").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __rep?: string }).__rep ?? ""), { timeout: 40_000 }).toContain("HP Avaliação Postural");
    const rep = await page.evaluate(() => (window as unknown as { __rep: string }).__rep);
    expect(rep).toContain("Paciente QA Portal"); expect(rep).toContain("Ombros"); expect(rep).toContain("Achado de teste automatizado"); expect(rep).toContain("Resumo em linguagem simples"); expect(rep).not.toContain(SECRET);
    await expect(page.getByTestId("px-report")).toHaveCount(0);                            // desmontado depois de imprimir
  });

  test("N54-5 comparação antes/depois mostra as duas fotos e a diferença das marcas de mesmo nome", async ({ page, context }) => {
    await loginAs(context, QA.fisio); await newAssessment(page); await upload(page, "anterior");
    await page.getByTestId("mark-anterior").click(); await page.getByTestId("px-tool-line-h").click(); await tap(page, [[0.2, 0.6], [0.8, 0.64]]);
    await page.getByLabel("Nome da marca 1").fill("Ombros"); await page.getByTestId("px-marks-save").click(); await expect(page.getByText("Marcas salvas.")).toBeVisible({ timeout: 20_000 });
    await page.getByText("Avaliações posturais").first().click(); await expect(page.getByTestId("posture-compare")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("posture-compare").click(); await expect(page.getByTestId("posture-compare-page")).toBeVisible();
    await expect(page.getByTestId("px-pairs")).toBeVisible({ timeout: 40_000 }); await expect(page.getByTestId("px-diff").first()).toContainText("Ombros");
    await expect(page.getByTestId("px-pairs").getByTestId("px-image")).toHaveCount(2, { timeout: 40_000 });
    await noHScroll(page, "comparação/desktop");
  });

  test("N54-6 retirar da área do paciente fecha o acesso; editor e lista cabem no celular com texto longo", async ({ page, context }) => {
    await loginAs(context, QA.fisio); await page.goto(editorUrl); await expect(page.getByTestId("posture-editor")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("posture-unpublish").click(); await page.getByRole("dialog").getByRole("button", { name: "Retirar", exact: true }).click(); await expect(page.getByText("Retirada da área do paciente.")).toBeVisible({ timeout: 20_000 });
    const pp = await patientCtx.newPage(); await pp.goto("/paciente/evolucao"); await expect(pp.getByRole("heading", { name: "Minha evolução" })).toBeVisible({ timeout: 40_000 }); await expect(pp.getByTestId("patient-posture")).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 }); await page.reload(); await expect(page.getByTestId("posture-editor")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "editor/celular");
    await page.getByTestId("mark-anterior").click(); await expect(page.getByTestId("px-marker")).toBeVisible(); await noHScroll(page, "marcação/celular");
    await page.goto(await fichaUrl()); await expect(page.getByTestId("posture-list")).toBeVisible({ timeout: 40_000 }); await noHScroll(page, "lista/celular");
  });
});
