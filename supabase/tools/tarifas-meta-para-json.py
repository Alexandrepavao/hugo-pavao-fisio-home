#!/usr/bin/env python3
"""HP Chat · 02.6.1 — converte as planilhas OFICIAIS de tarifas da Meta (.xlsx; a Meta as publica com a extensão .csv) no JSON aceito por public.chat_rates_import(p_source, p_rows).

Uso (só biblioteca padrão; rode com -I):
  python -I supabase/tools/tarifas-meta-para-json.py ARQUIVO.xlsx --vigencia-inicio 2027-01-01 [--mercado Brazil] [--moeda BRL] [--titulo "Tarifas ..."] > tarifas.json

Saída: {"source": {...com o SHA-256 do arquivo...}, "rows": [{currency, market, category, rate_type, tier_from, tier_to, unit_price_micros}]}
 - planilha "List rates"  -> linhas rate_type "list"  (tier_from 0, sem teto), uma por categoria com valor numérico (marketing, utility, authentication, authentication_international, service);
 - planilha "Volume tiers" -> linhas rate_type "tier" só das linhas "Tier rate" (utility, authentication, authentication_international), com a faixa mensal.
Preço em micros: R$ 1 = 1.000.000 (0,035 -> 35000). Nada é gravado aqui: quem importa é a tela/RPC, com conferência humana do JSON. O hash único impede importar o mesmo arquivo duas vezes.
"""
import argparse, hashlib, html, json, re, sys, zipfile

CATS = {"marketing": "marketing", "utility": "utility", "authentication": "authentication", "authentication-\ninternational": "authentication_international",
        "authentication-international": "authentication_international", "service": "service"}


def col_n(c):
    n = 0
    for ch in c: n = n * 26 + ord(ch) - 64
    return n


def col_s(n):
    s = ""
    while n: n, r = divmod(n - 1, 26); s = chr(65 + r) + s
    return s


def sheets(path):
    z = zipfile.ZipFile(path)
    ss = [html.unescape(re.sub(r"<[^>]+>", "", s)) for s in re.findall(r"<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode("utf-8"), re.S)]
    out = []
    for name in sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n)):
        g = {}
        for row in re.findall(r"<row [^>]*>(.*?)</row>", z.read(name).decode("utf-8"), re.S):
            for attrs, body in re.findall(r"<c ([^>]*?)(?:/>|>(.*?)</c>)", row, re.S):
                ref = re.search(r'r="([A-Z]+)(\d+)"', attrs); v = re.search(r"<v>(.*?)</v>", body or ""); t = re.search(r't="(\w+)"', attrs)
                if ref and v: g[(int(ref.group(2)), ref.group(1))] = ss[int(v.group(1))] if t and t.group(1) == "s" else v.group(1)
        out.append(g)
    return out


def micros(x):
    try: return int(round(float(x) * 1_000_000))
    except (TypeError, ValueError): return None


def lista(g, moeda, mercado):
    hdr = next((r for (r, c), v in g.items() if c == "A" and v == "Market"), None)
    if hdr is None: return None
    cols = {c: CATS[v.strip().lower() if v.strip().lower() in CATS else v.lower()] for (r, c), v in g.items() if r == hdr and (v.lower() in CATS or v.strip().lower() in CATS)}
    rows = []
    for r in sorted({r for r, _ in g if r > hdr}):
        m, cur = g.get((r, "A")), g.get((r, "B"))
        if not m or cur != moeda or (mercado and m != mercado): continue
        for c, cat in cols.items():
            p = micros(g.get((r, c)))
            if p is not None: rows.append({"currency": moeda, "market": m, "category": cat, "rate_type": "list", "tier_from": 0, "tier_to": None, "unit_price_micros": p})
    return rows


def faixas(g, moeda, mercado):
    hdr = next((r for (r, c), v in g.items() if c == "A" and v.startswith("Market")), None)
    if hdr is None: return None
    grupos = {c: CATS[v.lower()] for (r, c), v in g.items() if r == hdr and v.lower() in CATS}
    rows, atual = [], None
    for r in sorted({r for r, _ in g if r > hdr + 2}):
        if g.get((r, "A")): atual = g[(r, "A")]
        if not atual or g.get((r, "B")) != moeda or (mercado and atual != mercado): continue
        for c, cat in grupos.items():
            n = col_n(c); de, ate, tipo, taxa = (g.get((r, col_s(n + i))) for i in range(4))
            if tipo != "Tier rate" or micros(taxa) is None: continue
            rows.append({"currency": moeda, "market": atual, "category": cat, "rate_type": "tier", "tier_from": int(float(de)), "tier_to": None if ate in (None, "--") else int(float(ate)), "unit_price_micros": micros(taxa)})
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("arquivo"); ap.add_argument("--vigencia-inicio", required=True, help="AAAA-MM-DD em que a tabela passa a valer")
    ap.add_argument("--moeda", default="BRL"); ap.add_argument("--mercado"); ap.add_argument("--titulo"); ap.add_argument("--origem", default="https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/")
    ap.add_argument("--baixado-em"); a = ap.parse_args()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", a.vigencia_inicio): sys.exit("--vigencia-inicio deve ser AAAA-MM-DD")
    raw = open(a.arquivo, "rb").read(); rows, tipos = [], set()
    for g in sheets(a.arquivo):
        l = lista(g, a.moeda, a.mercado)
        if l: rows += l; tipos.add("lista")
        f = faixas(g, a.moeda, a.mercado)
        if f: rows += f; tipos.add("faixas")
    if not rows: sys.exit("Nenhuma tarifa encontrada: confira o arquivo, a moeda e o mercado.")
    kind = "lista_e_faixas" if len(tipos) == 2 else next(iter(tipos))
    src = {"kind": kind, "currency": a.moeda, "file_name": a.titulo or a.arquivo.replace("\\", "/").split("/")[-1], "file_sha256": hashlib.sha256(raw).hexdigest(), "origin_url": a.origem,
           "effective_from": a.vigencia_inicio, "retrieved_on": a.baixado_em, "note": f"{len(rows)} tarifas convertidas de {a.arquivo.replace(chr(92), '/').split('/')[-1]}" + (f" (mercado {a.mercado})" if a.mercado else "")}
    json.dump({"source": src, "rows": rows}, sys.stdout, ensure_ascii=False, indent=1); print()


if __name__ == "__main__":
    main()
