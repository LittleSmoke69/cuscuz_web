'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import {
  shellInput,
  shellLabel,
  shellPanel,
  shellPrimaryButton,
  shellSecondaryButton,
} from '@/lib/shellStyles';
import { Esqueleto, PageHeader, Pill } from '@/components/ui/painel';

interface Me {
  user: { id: string; email: string; full_name: string | null; role: string; totp_enabled: boolean };
}

type Etapa = 'carregando' | 'ligado' | 'desligado' | 'cadastrando' | 'codigos' | 'desativando';

interface Enroll {
  qr_svg: string;
  secret_base32: string;
}

async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; data?: unknown; error?: string };
  if (!json.ok) throw new Error(json.error || 'Falha na requisição');
  return (json.data ?? {}) as Record<string, unknown>;
}

export default function PerfilView() {
  const [me, setMe] = useState<Me['user'] | null>(null);
  const [etapa, setEtapa] = useState<Etapa>('carregando');
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [codigosRecuperacao, setCodigosRecuperacao] = useState<string[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const res = await fetch('/api/auth/me');
    const json = (await res.json()) as { ok: boolean; data?: Me };
    if (!json.ok || !json.data) return;
    setMe(json.data.user);
    setEtapa(json.data.user.totp_enabled ? 'ligado' : 'desligado');
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function limpar() {
    setErro(null);
    setCodigo('');
    setSenha('');
  }

  async function iniciarCadastro() {
    limpar();
    setOcupado(true);
    try {
      setEnroll((await post('/api/auth/mfa/enroll', {})) as unknown as Enroll);
      setEtapa('cadastrando');
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível iniciar');
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarCodigo(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setOcupado(true);
    try {
      const data = await post('/api/auth/mfa/verify', { code: codigo });
      if (Array.isArray(data.recovery_codes)) {
        setCodigosRecuperacao(data.recovery_codes as string[]);
        setEtapa('codigos');
      } else {
        await carregar();
      }
      setCodigo('');
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Código inválido');
      setCodigo('');
    } finally {
      setOcupado(false);
    }
  }

  async function desativar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setOcupado(true);
    try {
      await post('/api/auth/mfa/disable', { password: senha });
      setSenha('');
      setCodigosRecuperacao(null);
      await carregar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível desativar');
    } finally {
      setOcupado(false);
    }
  }

  const cabecalho = (
    <PageHeader titulo="Perfil e segurança" descricao="Sua conta no painel e como ela é protegida." />
  );

  if (!me) {
    return (
      <>
        {cabecalho}
        <Esqueleto linhas={2} />
      </>
    );
  }

  return (
    <>
    {cabecalho}
    <div className="space-y-6">
      <section className={shellPanel}>
        <h2 className="text-sm font-semibold">Conta</h2>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <dt className={shellLabel}>Nome</dt>
            <dd className="text-sm">{me.full_name || '—'}</dd>
          </div>
          <div>
            <dt className={shellLabel}>E-mail</dt>
            <dd className="truncate text-sm">{me.email}</dd>
          </div>
          <div>
            <dt className={shellLabel}>Perfil</dt>
            <dd className="text-sm uppercase">{me.role}</dd>
          </div>
        </dl>
      </section>

      <section className={shellPanel}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              {me.totp_enabled ? (
                <ShieldCheck size={16} className="text-cz-ok" aria-hidden />
              ) : (
                <ShieldOff size={16} className="text-muted-foreground" aria-hidden />
              )}
              Verificação em duas etapas
              {me.totp_enabled ? <Pill tom="ok" ponto>Ativa</Pill> : <Pill tom="warn" ponto>Desligada</Pill>}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
              {me.totp_enabled
                ? 'Ativa. O login pede um código do seu aplicativo depois da senha.'
                : 'Opcional por enquanto. Sem ela, a senha é o único fator que protege um painel que guarda as credenciais de todos os SaaS.'}
            </p>
          </div>

          {etapa === 'desligado' && (
            <button
              type="button"
              onClick={iniciarCadastro}
              disabled={ocupado}
              className={shellPrimaryButton}
            >
              {ocupado ? 'Gerando…' : 'Ativar'}
            </button>
          )}

          {etapa === 'ligado' && (
            <button
              type="button"
              onClick={() => {
                limpar();
                setEtapa('desativando');
              }}
              className={shellSecondaryButton}
            >
              Desativar
            </button>
          )}
        </div>

        {etapa === 'cadastrando' && enroll && (
          <div className="mt-6 space-y-4 border-t border-[var(--card-border)] pt-6">
            <ol className="space-y-1 text-sm text-muted">
              <li><strong className="text-foreground">1.</strong> Abra um aplicativo de autenticação (Google Authenticator, Authy, 1Password…).</li>
              <li><strong className="text-foreground">2.</strong> Leia o QR abaixo — ou digite a chave, se preferir.</li>
              <li><strong className="text-foreground">3.</strong> Digite o código de 6 dígitos que o aplicativo mostrar.</li>
            </ol>

            <div
              className="w-44 rounded-lg bg-white p-3 [&_svg]:h-full [&_svg]:w-full"
              /* SVG gerado no próprio servidor. Apontar um <img> para um
                 serviço de QR na internet entregaria o segredo TOTP a um
                 terceiro, dentro de uma URL que fica no log de acesso dele. */
              dangerouslySetInnerHTML={{ __html: enroll.qr_svg }}
            />

            <div>
              <p className={shellLabel}>Ou digite esta chave</p>
              <code className="block break-all rounded-lg bg-surface-hover px-3 py-2 font-mono text-xs">
                {enroll.secret_base32}
              </code>
            </div>

            <form onSubmit={confirmarCodigo} className="max-w-xs space-y-3">
              <div>
                <label htmlFor="codigo" className={shellLabel}>
                  Código do aplicativo
                </label>
                <input
                  id="codigo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={codigo}
                  onChange={(ev) => setCodigo(ev.target.value)}
                  className={`${shellInput} text-center font-mono text-lg tracking-[0.4em]`}
                />
              </div>
              {erro && <p className="text-sm text-cz-danger">{erro}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
                  {ocupado ? 'Confirmando…' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    limpar();
                    setEtapa('desligado');
                  }}
                  className={shellSecondaryButton}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        )}

        {etapa === 'codigos' && codigosRecuperacao && (
          <div className="mt-6 space-y-4 border-t border-[var(--card-border)] pt-6">
            <h3 className="text-sm font-semibold">Guarde estes códigos</h3>
            <p className="max-w-xl text-sm leading-relaxed text-muted">
              São dez códigos de uso único, e esta é a única vez que eles aparecem. Anote fora do
              computador: sem eles, perder o celular significa recuperar a conta direto no banco.
            </p>
            <ul className="grid max-w-md grid-cols-2 gap-2 rounded-lg bg-surface-hover p-3 font-mono text-sm">
              {codigosRecuperacao.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setCodigosRecuperacao(null);
                void carregar();
              }}
              className={shellPrimaryButton}
            >
              Guardei
            </button>
          </div>
        )}

        {etapa === 'desativando' && (
          <form
            onSubmit={desativar}
            className="mt-6 max-w-xs space-y-3 border-t border-[var(--card-border)] pt-6"
          >
            <div>
              <label htmlFor="senha" className={shellLabel}>
                Confirme sua senha
              </label>
              <input
                id="senha"
                type="password"
                autoComplete="current-password"
                required
                value={senha}
                onChange={(ev) => setSenha(ev.target.value)}
                className={shellInput}
              />
            </div>
            {erro && <p className="text-sm text-cz-danger">{erro}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={ocupado} className={shellSecondaryButton}>
                {ocupado ? 'Desativando…' : 'Desativar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  limpar();
                  setEtapa('ligado');
                }}
                className={shellSecondaryButton}
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {erro && etapa !== 'cadastrando' && etapa !== 'desativando' && (
          <p className="mt-4 text-sm text-cz-danger">{erro}</p>
        )}
      </section>
    </div>
    </>
  );
}
