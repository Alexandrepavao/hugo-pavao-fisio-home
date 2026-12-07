import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AlunoShell, Detalhe, EmBreve, Formacoes, Inicio, MinhaClinica, Sala } from "./Aluno";
import Landing from "./Landing";
import { BASE } from "./parts";
import "./academy.css";

/** PRÉVIA da HP Group Academy (somente fora de produção; dados fictícios; nenhum acesso, matrícula ou cobrança é criado). */
export default function Previa() {
  const loc = useLocation(); const [aberto, setAberto] = useState(false);
  useEffect(() => { setAberto(false); }, [loc.pathname, loc.search]);
  const em = (p: string): "page" | undefined => (loc.pathname + loc.search === p ? "page" : undefined);
  const telas = [[BASE, "Landing"], [`${BASE}/app`, "Início do aluno"], [`${BASE}/app/formacao/raciocinio-clinico`, "Formação"], [`${BASE}/app/aula/raciocinio-clinico/rc2`, "Sala de aula"], [`${BASE}/app/minha-clinica`, "Minha clínica"], [`${BASE}?sem=1`, "Parceiro sem compra"], [`${BASE}/anterior`, "Landing anterior"]];
  return (
    <>
      <Routes>
        <Route index element={<Landing />} />
        <Route path="anterior" element={<Landing imersiva={false} />} />
        <Route path="abertura" element={<Navigate to={BASE} replace />} />
        <Route path="app" element={<AlunoShell />}>
          <Route index element={<Inicio />} />
          <Route path="formacoes" element={<Formacoes />} />
          <Route path="formacao/:slug" element={<Detalhe />} />
          <Route path="aula/:slug/:aula" element={<Sala />} />
          <Route path="minha-clinica" element={<MinhaClinica />} />
          <Route path="materiais" element={<EmBreve titulo="Materiais" texto="Reúne os materiais das formações liberadas. Na prévia, veja-os em cada formação." />} />
          <Route path="ferramentas" element={<EmBreve titulo="Ferramentas" texto="Só aparecerão as ferramentas que a HP vincular ao plano. Nenhuma está vinculada na prévia." />} />
          <Route path="acompanhamento" element={<EmBreve titulo="Acompanhamento de Gestão" texto="Visível apenas para quem contratar o acompanhamento. As atividades e encontros são os que a HP cadastrar." />} />
          <Route path="conta" element={<EmBreve titulo="Minha conta e acessos" texto="Mostrará produtos contratados, validade e situação. Mesmo e-mail e senha do Portal HP." />} />
        </Route>
      </Routes>
      <div className="acx-previa" role="navigation" aria-label="Telas da prévia">
        {aberto && <div>{telas.map(([to, l]) => <Link key={to} to={to} aria-current={em(to)}>{l}</Link>)}</div>}
        <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}><b>Prévia</b> · dados fictícios {aberto ? "▾" : "▴"}</button>
      </div>
    </>
  );
}
