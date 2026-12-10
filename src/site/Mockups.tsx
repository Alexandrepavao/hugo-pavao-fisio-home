// Telas ilustrativas dos aplicativos que já existem (paciente, fisioterapeuta e aluno). Só funções entregues; todos os dados são demonstrativos.

const Phone = ({ title, caption, children, tabs }: { title: string; caption: string; children: React.ReactNode; tabs: string[] }) => (
  <figure className="m-0">
    <div className="hpg-phone" role="img" aria-label={`Tela ilustrativa do aplicativo: ${title}`}>
      <div className="hpg-screen" aria-hidden>
        {children}
        <div className="hpg-tabs">{tabs.map((t) => <span key={t}>{t}</span>)}</div>
      </div>
    </div>
    <figcaption className="text-center mt-6 max-w-[17rem] mx-auto">
      <span className="block font-display font-semibold text-navy-900">{title}</span>
      <span className="block text-[14px] text-navy-400 mt-1">{caption}</span>
    </figcaption>
  </figure>
);

export const PatientPhone = () => (
  <Phone title="Paciente" caption="Agenda, objetivos, orientações e evolução." tabs={["Início", "Evolução", "Treinos", "Agenda"]}>
    <h4>Olá, Ana (exemplo)</h4>
    <div className="hpg-tile"><small>Próximo atendimento</small><b>Quinta-feira, 10h00</b><small>Em casa · fisioterapeuta HP</small></div>
    <div className="hpg-tile"><small>Seu objetivo</small><b>Subir escadas com mais confiança</b></div>
    <div className="hpg-tile"><small>Orientações de hoje</small><b>3 exercícios definidos pelo profissional</b><div className="hpg-bar"><i style={{ width: "66%" }} /></div><small>2 de 3 marcados</small></div>
    <div className="hpg-tile"><small>Evolução registrada</small><div className="flex items-end gap-1 h-12 mt-2">{[28, 36, 34, 48, 55, 63].map((h, i) => <span key={i} className="flex-1 rounded-sm" style={{ height: `${h}px`, maxHeight: "100%", background: "hsl(212 50% 21% / .75)" }} />)}</div></div>
  </Phone>
);

export const PhysioPhone = () => (
  <Phone title="Fisioterapeuta" caption="Organização do dia e registro do acompanhamento." tabs={["Painel", "Pacientes", "Agenda", "Treinos"]}>
    <h4>Seu dia</h4>
    {[["08:30", "Sessão em casa", "Paciente de exemplo A"], ["10:00", "Reavaliação", "Paciente de exemplo B"], ["14:00", "Sessão em casa", "Paciente de exemplo C"]].map(([h, t, n]) => (
      <div key={h} className="hpg-tile flex gap-3"><span className="font-semibold">{h}</span><span><b>{t}</b><small>{n}</small></span></div>
    ))}
    <div className="hpg-tile"><small>Para registrar</small><b>1 evolução pendente</b><small>Anote o que foi feito e o próximo passo</small></div>
  </Phone>
);

export const StudentPhone = () => (
  <Phone title="Aluno da Academy" caption="Cursos, materiais e a continuidade de onde parou." tabs={["Início", "Cursos", "Materiais", "Conta"]}>
    <h4>Continue de onde parou</h4>
    <div className="hpg-tile"><small>Formação (exemplo)</small><b>Avaliação e raciocínio clínico</b><div className="hpg-bar"><i style={{ width: "42%" }} /></div><small>Próxima aula: módulo 2</small></div>
    <div className="hpg-tile"><small>Formação (exemplo)</small><b>Preparar a própria clínica</b><div className="hpg-bar"><i style={{ width: "12%" }} /></div><small>Planejamento e posicionamento</small></div>
    <div className="hpg-tile"><small>Material de apoio</small><b>Roteiro de avaliação</b><small>Disponível na aula</small></div>
  </Phone>
);

export const DemoNote = () => <p className="text-center text-[12px] text-navy-400 mt-10">Telas ilustrativas, com dados demonstrativos. O que cada pessoa vê depende do seu acesso e do serviço contratado.</p>;
