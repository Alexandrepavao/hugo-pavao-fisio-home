// Mockups grandes com capturas REAIS dos aplicativos (banco de teste, nomes fictícios). A legenda diz isso na tela.
import paciente from "@/assets/site/app/paciente.webp";
import treino from "@/assets/site/app/paciente-treino.webp";
import fisio from "@/assets/site/app/fisio.webp";
import aluno from "@/assets/site/app/aluno.webp";
import "./devices.css";

export const SHOTS = {
  paciente: { src: paciente, alt: "Tela inicial do aplicativo do paciente, com a próxima consulta e o que fazer agora" },
  treino: { src: treino, alt: "Tela de treinos em casa do aplicativo do paciente, com o treino do dia" },
  fisio: { src: fisio, alt: "Agenda da semana no portal do fisioterapeuta" },
  aluno: { src: aluno, alt: "Início da área do aluno da HP Academy, com a formação em destaque" },
} as const;

export const Phone = ({ shot, className = "" }: { shot: keyof typeof SHOTS; className?: string }) => (
  <div className={`dv-phone ${className}`}><img src={SHOTS[shot].src} alt={SHOTS[shot].alt} width={640} height={1280} loading="lazy" /></div>
);

export const Laptop = ({ shot = "aluno", className = "" }: { shot?: keyof typeof SHOTS; className?: string }) => (
  <div className={`dv-laptop ${className}`}>
    <div className="dv-screen"><img src={SHOTS[shot].src} alt={SHOTS[shot].alt} width={1600} height={1000} loading="lazy" /></div>
    <div className="dv-base" aria-hidden />
  </div>
);

export const DemoLabel = ({ children = "Telas reais dos aplicativos, com nomes e dados fictícios. O que cada pessoa vê depende do seu acesso e do serviço contratado." }) => (
  <p className="dv-label">{children}</p>
);
