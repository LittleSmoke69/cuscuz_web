import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { handleAuthError, requireCapability } from '@/lib/middleware/auth';
import { supabaseService } from '@/lib/supabase/service';
import { enviar, trocarSenhaDaConta } from '@/lib/email/smtp';
import { montarLayout, type Marca } from '@/lib/email/layout';
import { withAudit } from '@/lib/audit/with-audit';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

const Acao = z.object({
  acao: z.enum(['senha', 'ativar', 'desativar', 'teste']),
  senha: z.string().min(1).optional(),
  para: z.string().email().optional(),
});

/** PATCH — trocar senha, ativar/desativar, ou mandar um e-mail de teste. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireCapability(req, 'email.write');
    const { id } = await params;

    let body: z.infer<typeof Acao>;
    try {
      body = Acao.parse(await req.json());
    } catch (e) {
      const msg = e instanceof z.ZodError ? (e.issues[0]?.message ?? 'Dados inválidos') : 'Dados inválidos';
      return fail(400, msg);
    }

    const { data } = await supabaseService
      .from('smtp_accounts')
      .select('id, name, product_id, from_email, from_name')
      .eq('id', id)
      .maybeSingle();
    if (!data) return fail(404, 'Conta não encontrada');
    const conta = data as {
      id: string;
      name: string;
      product_id: string | null;
      from_email: string;
      from_name: string | null;
    };

    if (body.acao === 'teste') {
      if (!body.para) return fail(400, 'Informe o destinatário do teste');

      const marca: Marca = {
        name: conta.from_name ?? 'Cuscuz',
        logo_url: null, logo_width: 200, logo_height: 40, site_url: null,
        tokens: {}, from_name: conta.from_name ?? 'Cuscuz',
        from_email: conta.from_email, footer_html: null, support_email: null,
      };

      const r = await enviar({
        productId: conta.product_id,
        // Transacional: o teste tem que sair mesmo com a cota do dia estourada,
        // senão não dá para diagnosticar justamente quando mais se precisa.
        estrito: false,
        purpose: 'transactional',
        envio: {
          para: body.para,
          assunto: `Teste de envio — ${conta.name}`,
          html: montarLayout(marca, '<p>Se você está lendo isto, a conta SMTP está funcionando.</p>'),
          texto: 'Se você está lendo isto, a conta SMTP está funcionando.',
          fromName: conta.from_name,
          fromEmail: conta.from_email,
        },
      });

      if (!r.enviado) return fail(502, r.motivo ?? 'Falha no envio');
      return ok({ enviado: true, conta_usada: r.contaId });
    }

    const resultado = await withAudit(
      ctx,
      { action: `smtp_account.${body.acao}`, targetKind: 'smtp_account', targetId: conta.id },
      async () => {
        if (body.acao === 'senha') {
          if (!body.senha) throw new Error('Informe a senha');
          // Testa a conexão antes de gravar, como no cadastro.
          await trocarSenhaDaConta(conta.id, body.senha);
          return { id: conta.id, senha_atualizada: true };
        }

        const ativa = body.acao === 'ativar';
        const { error } = await supabaseService
          .from('smtp_accounts')
          .update({
            is_active: ativa,
            // Reativar limpa o disjuntor: o operador está dizendo que resolveu.
            ...(ativa ? { consecutive_errors: 0, disabled_until: null, last_error: null } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', conta.id);

        if (error) throw new Error(error.message);
        return { id: conta.id, ativa };
      },
    );

    return ok(resultado);
  } catch (err) {
    return handleAuthError(err);
  }
}
