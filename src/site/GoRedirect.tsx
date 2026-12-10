// Mesmo papel da função de borda /go/*, para o ambiente local e para o caso de a borda não estar publicada.
import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { supabase, backendConfigured } from "@/lib/supabase";

export default function GoRedirect() {
  const { code = "" } = useParams();
  useEffect(() => {
    const go = (to: string) => window.location.replace(to);
    if (!backendConfigured) return go("/");
    supabase.rpc("site_go_resolve", { p_code: code.toLowerCase() }).then(({ data }) => {
      const url = (data as { url?: string } | null)?.url;
      go(url && (url.startsWith("/") && !url.startsWith("//") || /^https:\/\/([a-z0-9-]+\.)?hpfisioterapia\.com\.br(\/|\?|$)/.test(url)) ? url : "/");
    }, () => go("/"));
  }, [code]);
  return <p className="p-8 text-center text-muted-foreground">Abrindo…</p>;
}
