import { useEffect, useState } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";

export function urlFeedback(path) {
  if (!path || !supabaseConfigured) return null;
  return supabase.storage.from("feedbacks").getPublicUrl(path).data.publicUrl;
}

// Feedbacks ativos da página inicial (vazio = seção não aparece)
export function useFeedbacks() {
  const [feedbacks, setFeedbacks] = useState([]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let vivo = true;
    supabase
      .from("feedbacks")
      .select("id, nome, contexto, tipo, texto, foto_path, audio_path")
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) console.error("Erro ao carregar feedbacks:", error);
        setFeedbacks(error ? [] : (data ?? []));
      });
    return () => {
      vivo = false;
    };
  }, []);

  return feedbacks;
}
