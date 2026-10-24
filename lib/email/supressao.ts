import { supabaseService } from '@/lib/supabase/service';

/**
 * Quem não pode receber e-mail.
 *
 * A tabela guarda `email` (minúsculo) e `product_id` (NULL = vale para todos os
 * produtos). Bounce temporário tem `expires_at`; o permanente não.
 *
 * Atenção ao motivo `unsubscribe`: quem sai de um produto continua podendo
 * receber o aviso de acesso de OUTRO. Só `complaint`, `hard_bounce` e `invalid`
 * são sempre globais na prática, porque são gravados com `product_id` nulo.
 */

interface Linha {
  email: string;
  product_id: string | null;
  reason: string;
  expires_at: string | null;
}

/** Subconjunto de `emails` suprimido para este produto (comparação em minúsculas). */
export async function suprimidos(emails: string[], productId: string | null): Promise<Map<string, string>> {
  const alvo = new Set(emails.map((e) => e.trim().toLowerCase()));
  const achados = new Map<string, string>();
  const lista = [...alvo];
  const agora = Date.now();

  // Em lotes: o `in` vai na querystring e 200 endereços passam do limite do proxy.
  for (let i = 0; i < lista.length; i += 50) {
    const { data, error } = await supabaseService
      .from('email_suppressions')
      .select('email, product_id, reason, expires_at')
      .in('email', lista.slice(i, i + 50));
    // Falhar alto: engolir o erro faz o envio seguir como se ninguém estivesse
    // suprimido, que é exatamente o contrário do que esta função existe para garantir.
    if (error) throw new Error(`Falha ao consultar a supressão: ${error.message}`);

    for (const l of (data ?? []) as Linha[]) {
      if (l.product_id && l.product_id !== productId) continue;
      if (l.expires_at && Date.parse(l.expires_at) <= agora) continue;
      achados.set(l.email.toLowerCase(), l.reason);
    }
  }
  return achados;
}

export async function motivoDeSupressao(email: string, productId: string | null): Promise<string | null> {
  return (await suprimidos([email], productId)).get(email.trim().toLowerCase()) ?? null;
}
