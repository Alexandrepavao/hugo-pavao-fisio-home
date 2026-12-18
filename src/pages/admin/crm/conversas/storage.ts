import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export interface StorageOverview {
  limit_bytes: number; used_total_bytes: number; used_chat_bytes: number; percent: number; level: "ok" | "p70" | "p85" | "p95" | "full"; blocked: boolean;
  media_max_bytes: number; retention_days: number; auto_delete: boolean;
  by_status: Record<string, number>; by_type: { type: string; count: number; bytes: number }[]; older_than_retention: { count: number; bytes: number }; pending_uploads_without_send: number;
}
/** Consumo do armazenamento (só administrador; o banco recusa os demais). */
export const useStorageOverview = (enabled = true) => useQuery({
  queryKey: ["chat-storage"], enabled, retry: false, refetchInterval: 5 * 60_000,
  queryFn: async () => { const { data, error } = await supabase.rpc("chat_storage_overview"); if (error) throw error; return data as StorageOverview; },
});

export const STORAGE_ALERT: Record<string, string> = {
  p70: "O armazenamento chegou a 70% do limite. Planeje a limpeza ou a ampliação do plano.",
  p85: "O armazenamento chegou a 85% do limite. Defina o que fazer com arquivos antigos antes de encher.",
  p95: "O armazenamento chegou a 95%: novos arquivos serão recusados em breve.",
  full: "O armazenamento está cheio: novos arquivos estão sendo recusados. Nenhum plano é contratado automaticamente.",
};
