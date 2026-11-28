import { supabaseService } from '@/lib/supabase/service';

/**
 * Ids dos produtos hospedados (products.hosted = true).
 *
 * Consulta à parte, e não uma coluna a mais nas listagens, de propósito: o
 * deploy do main é automático e pode chegar antes da migration 0029. Com a
 * coluna ainda inexistente esta consulta falha e devolve vazio — tudo se
 * comporta como antes — em vez de derrubar a tela de Produtos e os crons de
 * sincronização junto.
 */
export async function idsHospedados(): Promise<Set<string>> {
  const { data, error } = await supabaseService.from('products').select('id').eq('hosted', true);
  if (error) return new Set();
  return new Set(((data ?? []) as { id: string }[]).map((p) => p.id));
}
