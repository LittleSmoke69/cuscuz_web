import { supabaseService } from '@/lib/supabase/service';
import type { Marca } from '@/lib/email/layout';

/**
 * Marca usada para renderizar prévias.
 *
 * Sem marca cadastrada a prévia usa uma genérica em vez de falhar: ver o texto
 * com o layout padrão é melhor do que não ver nada enquanto a marca não existe.
 */
export async function marcaDoProduto(productId: string | null): Promise<Marca> {
  if (productId) {
    const { data } = await supabaseService
      .from('email_brands')
      .select('name, logo_url, logo_width, logo_height, site_url, tokens, from_name, from_email, footer_html, support_email')
      .eq('product_id', productId)
      .eq('slug', 'padrao')
      .maybeSingle();
    if (data) return data as unknown as Marca;
  }
  return {
    name: 'Cuscuz',
    logo_url: null,
    logo_width: 200,
    logo_height: 40,
    site_url: null,
    tokens: {},
    from_name: 'Cuscuz',
    from_email: 'contato@cuscuzcommarketing.com.br',
    footer_html: null,
    support_email: null,
  };
}
