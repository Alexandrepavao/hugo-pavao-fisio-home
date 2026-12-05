import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { BUCKET, photoPath, prepareJpeg, type Assessment, type PView } from "./model";

export const rpc = async <T,>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T;
};

/** Link assinado de 2 minutos para a foto (o acesso é decidido pela política do bucket: vínculo assistencial ou paciente com a avaliação publicada). */
export const useSignedUrl = (id: string | null | undefined) => useQuery({
  queryKey: ["posture-url", id], enabled: !!id, staleTime: 100_000, gcTime: 110_000, retry: false, refetchOnWindowFocus: false,
  queryFn: async () => { const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(photoPath(id!), 120); if (error || !data) throw error ?? new Error("sem link"); return data.signedUrl; },
});

/** Registrar (o banco confere o consentimento) → enviar o JPEG já reduzido → confirmar. Qualquer falha deixa a vista como estava. */
export async function uploadPhoto(assessmentId: string, view: PView, file: File): Promise<Assessment> {
  const { blob, width, height } = await prepareJpeg(file);
  const reg = await rpc<{ photo_id: string; path: string }>("posture_photo_register", { p_assessment: assessmentId, p_view: view, p_width: width, p_height: height });
  const up = await supabase.storage.from(BUCKET).upload(reg.path, blob, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error("A foto não foi enviada. Confira a conexão e tente de novo.");
  return rpc<Assessment>("posture_photo_confirm", { p_photo: reg.photo_id });
}

export const errCode = (e: unknown) => (e as { code?: string } | null)?.code;
