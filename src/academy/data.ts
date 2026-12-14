/** Dados da HP Group Academy: tudo vem do banco (o RLS decide o que cada pessoa enxerga). As fotos de tema são as que a HP já publica no próprio site e
 *  só ilustram quando o curso não tem capa; nenhum curso, professor, preço ou número é inventado aqui. */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import fisio from "@/assets/hero-fisioterapia.jpg";
import atendimento from "@/assets/hero-atendimento.jpg";
import homecare from "@/assets/hero-home-care.jpg";
import manual from "@/assets/terapia-manual.jpg";
import idoso from "@/assets/reabilitacao-idoso.jpg";
import hugo from "@/assets/ebook-capa-hp.jpg";   // foto real do Hugo (a mesma da apresentação)

export type Area = "clinica" | "gestao";
export type Tom = "azul" | "petroleo" | "noite" | "indigo" | "ambar";
export const AREA_LABEL: Record<Area, string> = { clinica: "Academy Clínica", gestao: "Academy Gestão" };
export const PRODUTO_LABEL = { clinica: "Academy Clínica", gestao: "Academy Gestão", acompanhamento: "Acompanhamento de Gestão" } as const;

/** O que um cartão precisa para ser desenhado (curso real ou tema da formação). */
export interface Visual { chave: string; titulo: string; area: Area | null; foto: string; foco: string; tom: Tom }

const TEMA_FOTOS: Record<Area, [string, string, Tom][]> = {
  clinica: [[fisio, "60% 30%", "azul"], [homecare, "50% 20%", "petroleo"], [manual, "50% 50%", "indigo"], [idoso, "50% 40%", "noite"]],
  gestao: [[hugo, "72% 20%", "azul"], [atendimento, "50% 30%", "ambar"], [homecare, "70% 60%", "petroleo"], [fisio, "20% 50%", "noite"]],
};
const soma = (s: string) => [...s].reduce((t, c) => t + c.charCodeAt(0), 0);
export const capaUrl = (path: string | null | undefined) => (path ? supabase.storage.from("academy-covers").getPublicUrl(path).data.publicUrl : null);
export const visualDe = (c: { slug: string; title: string; area: Area | null; cover_path: string | null }): Visual => {
  const [foto, foco, tom] = TEMA_FOTOS[c.area ?? "clinica"][soma(c.slug) % 4];
  const capa = capaUrl(c.cover_path);
  return { chave: c.slug, titulo: c.title, area: c.area, foto: capa ?? foto, foco: capa ? "50% 50%" : foco, tom };
};

/** Temas das duas formações (a proposta, não cursos). Aparecem na página pública enquanto não há curso publicado marcado para ela. */
export const TEMAS: Visual[] = ([
  ["clinica", "Avaliação e raciocínio clínico"], ["clinica", "Planejamento do cuidado"], ["clinica", "Atualização profissional"], ["clinica", "Discussão de casos"],
  ["gestao", "Planejamento e posicionamento"], ["gestao", "Precificação e financeiro"], ["gestao", "Captação e relacionamento"], ["gestao", "Equipe, processos e indicadores"],
] as [Area, string][]).map(([area, titulo], i) => { const [foto, foco, tom] = TEMA_FOTOS[area][i % 4]; return { chave: `tema-${i}`, titulo, area, foto, foco, tom }; });

// ------------------------------------------------------------------ vitrine pública
export interface Vitrine { slug: string; title: string; area: Area; tagline: string | null; cover_path: string | null; instructor: string | null; modules: number; lessons: number }
export const useVitrine = () => useQuery({ queryKey: ["academy-vitrine"], staleTime: 5 * 60_000, retry: 1, queryFn: async () => { const { data, error } = await supabase.rpc("academy_showcase"); if (error) throw error; return (data ?? []) as Vitrine[]; } });

// ------------------------------------------------------------------ situação da pessoa
export interface MeuAcesso { state: "active" | "suspended" | "expired" | "none"; person: string | null; courses: number; areas: { area: "clinica" | "gestao" | "acompanhamento"; status: "active" | "suspended" | "expired" | "revoked" | "scheduled"; valid_until: string | null }[] }
export const useMeuAcesso = () => {
  const { user } = useAuth();
  return useQuery({ queryKey: ["academy-acesso", user?.id], enabled: !!user, queryFn: async () => { const { data, error } = await supabase.rpc("academy_my_access"); if (error) throw error; return data as MeuAcesso; } });
};
/** Equipe que administra a Academy entra no app do aluno para conferir, mesmo sem produto. */
export const useEquipe = () => useAuth().hasRole("manager", "ops_admin", "teacher");
/** Para onde "voltar ao Portal HP" leva, conforme o papel. */
export const usePortal = () => {
  const { hasRole } = useAuth();
  return hasRole("physio") ? "/fisio" : hasRole("partner") ? "/parceiro" : hasRole("manager", "ops_admin", "unit_manager", "sales", "finance", "teacher") ? "/admin" : "/paciente";
};

// ------------------------------------------------------------------ conteúdo do aluno
export interface Curso { id: string; slug: string; title: string; description: string | null; area: Area | null; tagline: string | null; instructor: string | null; cover_path: string | null; position: number }
export interface Aula { id: string; course_id: string; module_id: string | null; title: string; kind: "video" | "text" | "file" | "live"; body: string | null; external_url: string | null; storage_path: string | null; position: number; starts_at: string | null }
export interface Andamento { lesson_id: string; course_id: string; completed_at: string | null; last_viewed_at: string; position_seconds: number }
export const TIPO_AULA: Record<Aula["kind"], string> = { video: "Vídeo", text: "Leitura", file: "Material", live: "Ao vivo" };

const ler = async <T,>(q: PromiseLike<{ data: unknown; error: unknown }>) => { const { data, error } = await q; if (error) throw error; return (data ?? []) as T[]; };
const CURSO_COLS = "id, slug, title, description, area, tagline, instructor, cover_path, position";
export const useCursos = () => useQuery({ queryKey: ["academy-cursos"], queryFn: () => ler<Curso>(supabase.from("courses").select(CURSO_COLS).eq("status", "published").order("position").order("title")) });
export const useAulas = () => useQuery({ queryKey: ["academy-aulas"], queryFn: () => ler<Aula>(supabase.from("lessons").select("id, course_id, module_id, title, kind, body, external_url, storage_path, position, starts_at").eq("published", true).order("position")) });
/** Sempre filtrado pela própria pessoa: a equipe enxerga o progresso de todos pelo RLS e não pode misturar com o seu. */
export const useAndamento = (person: string | null | undefined) => useQuery({ queryKey: ["academy-andamento", person], enabled: !!person, queryFn: () => ler<Andamento>(supabase.from("lesson_progress").select("lesson_id, course_id, completed_at, last_viewed_at, position_seconds").eq("person_id", person!)) });

/** Junta cursos, aulas e o andamento da pessoa. */
export const useBiblioteca = () => {
  const acesso = useMeuAcesso(); const cursos = useCursos(); const aulas = useAulas(); const and = useAndamento(acesso.data?.person);
  const lista = cursos.data ?? []; const todas = aulas.data ?? []; const feito = and.data ?? [];
  const aulasDe = (id: string) => todas.filter((a) => a.course_id === id);
  const concluida = (id: string) => feito.some((p) => p.lesson_id === id && p.completed_at);
  const posicao = (id: string) => feito.find((p) => p.lesson_id === id)?.position_seconds ?? 0;
  const contagem = (id: string) => { const t = aulasDe(id).filter((a) => a.kind !== "live"); return { total: t.length, feitas: t.filter((a) => concluida(a.id)).length }; };
  const pct = (id: string) => { const c = contagem(id); return c.total ? Math.round((c.feitas * 100) / c.total) : 0; };
  const visto = (id: string) => feito.filter((p) => p.course_id === id).reduce((m, p) => (p.last_viewed_at > m ? p.last_viewed_at : m), "");
  /** aula para retomar: a última aberta e não concluída; senão a primeira pendente; senão a primeira. */
  const retomar = (id: string) => {
    const t = aulasDe(id);
    const ultima = feito.filter((p) => p.course_id === id && !p.completed_at).sort((a, b) => b.last_viewed_at.localeCompare(a.last_viewed_at))[0];
    return t.find((a) => a.id === ultima?.lesson_id) ?? t.find((a) => a.kind !== "live" && !concluida(a.id)) ?? t[0];
  };
  const emAndamento = lista.filter((c) => visto(c.id) && pct(c.id) < 100).sort((a, b) => visto(b.id).localeCompare(visto(a.id)));
  return {
    acesso: acesso.data, cursos: lista, aulas: todas, aulasDe, concluida, posicao, contagem, pct, retomar, emAndamento,
    carregando: acesso.isLoading || cursos.isLoading || aulas.isLoading, erro: acesso.error || cursos.error || aulas.error || and.error,
  };
};
export type Biblioteca = ReturnType<typeof useBiblioteca>;
