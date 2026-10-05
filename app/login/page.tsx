'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Marca from '@/components/Marca';
import { shellInput, shellLabel, shellPrimaryButton } from '@/lib/shellStyles';

type Step = 'senha' | 'cadastrar-mfa' | 'codigo' | 'recuperacao';

interface EnrollData {
  qr_svg: string;
  secret_base32: string;
}

/**
 * `useSearchParams` obriga a ter uma fronteira de Suspense acima: sem ela o
 * Next recusa pré-renderizar a rota e a build quebra. Como aqui não há
 * `ignoreBuildErrors` para engolir isso, o erro apareceria no CI — que é o
 * comportamento desejado, mas melhor já nascer certo.
 */
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/painel';
  /** Vem do AppShell quando o servidor recusou a sessão. */
  const motivo = params.get('motivo');

  /**
   * Quem já está autenticado vai para o painel — mas só depois de o SERVIDOR
   * confirmar a sessão.
   *
   * Esta checagem substitui um redirecionamento que ficava no middleware e
   * olhava apenas se o cookie existia. Como o Edge não consegue verificar o
   * cookie, ele acabava mandando para o painel gente com sessão inválida, que
   * era devolvida para cá e mandada de volta — laço sem saída, preso em
   * "Carregando…". Aqui a decisão é tomada sobre uma resposta de verdade: se
   * a sessão não presta, a pessoa simplesmente vê o formulário.
   */
  useEffect(() => {
    let cancelado = false;
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((json: { ok: boolean; data?: { mfa_satisfied?: boolean } }) => {
        if (cancelado) return;
        if (json.ok && json.data?.mfa_satisfied) router.replace(next);
      })
      .catch(() => {
        /* sem sessão utilizável: fica no formulário, que é o certo */
      });
    return () => {
      cancelado = true;
    };
  }, [router, next]);

  const [step, setStep] = useState<Step>('senha');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [enroll, setEnroll] = useState<EnrollData | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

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

  async function enviarSenha(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const data = await post('/api/auth/login', { email, password: senha });

      if (data.mfa_setup_required) {
        const enrollData = await post('/api/auth/mfa/enroll', {});
        setEnroll(enrollData as unknown as EnrollData);
        setStep('cadastrar-mfa');
        return;
      }
      if (data.mfa_required) {
        setStep('codigo');
        return;
      }
      router.replace(next);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar');
    } finally {
      setCarregando(false);
    }
  }

  async function enviarCodigo(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const data = await post('/api/auth/mfa/verify', { code: codigo });

      // Confirmação da matrícula devolve os dez códigos de recuperação. É a
      // única vez que eles existem em claro — a tela não avança sozinha.
      if (Array.isArray(data.recovery_codes)) {
        setRecoveryCodes(data.recovery_codes as string[]);
        setStep('recuperacao');
        return;
      }
      router.replace(next);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Código inválido');
      setCodigo('');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      {/*
        O mesmo halo do hero da landing: um azul que ilumina o fundo e um
        amarelo fraco por baixo. É o que faz esta tela parecer a continuação do
        site em vez de um formulário genérico — e é só decoração, então sai do
        caminho de quem usa leitor de tela.
      */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-700 dark:opacity-100"
        style={{
          background:
            'radial-gradient(closest-side at 50% 38%, rgba(34,78,190,0.38), transparent 72%), radial-gradient(40% 30% at 50% 62%, rgba(253,217,44,0.08), transparent 70%)',
        }}
      />

      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-start gap-3">
          <Marca className="h-10" />
          <p className="text-[11.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Painel da agência
          </p>
        </div>

        <div className="rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_24px_60px_-28px_rgba(3,13,36,0.6)]">
          {step === 'senha' && (
            <form onSubmit={enviarSenha} className="space-y-4">
              <h1 className="text-[26px] font-normal leading-tight tracking-[-0.035em]">
                Entrar
              </h1>

              {/* Diz por que a pessoa voltou para cá, em vez de só reaparecer
                  em branco como se nada tivesse acontecido. */}
              {motivo && !erro && (
                <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-3 py-2 text-sm text-cz-accent-text dark:text-cz-accent">
                  {motivo}
                </p>
              )}

              <div>
                <label htmlFor="email" className={shellLabel}>
                  E-mail
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={shellInput}
                />
              </div>

              <div>
                <label htmlFor="senha" className={shellLabel}>
                  Senha
                </label>
                <input
                  id="senha"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className={shellInput}
                />
              </div>

              {erro && <p className="text-sm text-cz-danger">{erro}</p>}

              <button type="submit" disabled={carregando} className={`${shellPrimaryButton} w-full`}>
                {carregando ? 'Entrando…' : 'Entrar'}
              </button>
            </form>
          )}

          {step === 'cadastrar-mfa' && enroll && (
            <div className="space-y-4">
              <h1 className="text-[22px] font-normal leading-tight tracking-[-0.03em]">Cadastrar verificação em duas etapas</h1>
              <p className="text-sm text-muted">
                Seu perfil exige segunda etapa. Leia o QR no app de autenticação e confirme com o
                código gerado.
              </p>

              <div
                className="mx-auto w-48 rounded-lg bg-white p-3 [&_svg]:h-full [&_svg]:w-full"
                // SVG gerado no próprio servidor, não por serviço externo:
                // mandar o segredo TOTP para fora seria entregá-lo a terceiro.
                dangerouslySetInnerHTML={{ __html: enroll.qr_svg }}
              />

              <div>
                <p className={shellLabel}>Ou digite esta chave</p>
                <code className="block break-all rounded-lg bg-surface-hover px-3 py-2 font-mono text-xs">
                  {enroll.secret_base32}
                </code>
              </div>

              <form onSubmit={enviarCodigo} className="space-y-3">
                <div>
                  <label htmlFor="codigo-setup" className={shellLabel}>
                    Código do aplicativo
                  </label>
                  <input
                    id="codigo-setup"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    className={`${shellInput} text-center font-mono text-lg tracking-[0.4em]`}
                  />
                </div>

                {erro && <p className="text-sm text-cz-danger">{erro}</p>}

                <button
                  type="submit"
                  disabled={carregando}
                  className={`${shellPrimaryButton} w-full`}
                >
                  {carregando ? 'Confirmando…' : 'Confirmar'}
                </button>
              </form>
            </div>
          )}

          {step === 'codigo' && (
            <form onSubmit={enviarCodigo} className="space-y-4">
              <h1 className="text-[22px] font-normal leading-tight tracking-[-0.03em]">Código de verificação</h1>
              <p className="text-sm text-muted">Digite o código do seu app de autenticação.</p>

              <div>
                <label htmlFor="codigo" className={shellLabel}>
                  Código
                </label>
                <input
                  id="codigo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  autoFocus
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  className={`${shellInput} text-center font-mono text-lg tracking-[0.4em]`}
                />
              </div>

              {erro && <p className="text-sm text-cz-danger">{erro}</p>}

              <button type="submit" disabled={carregando} className={`${shellPrimaryButton} w-full`}>
                {carregando ? 'Verificando…' : 'Verificar'}
              </button>
            </form>
          )}

          {step === 'recuperacao' && recoveryCodes && (
            <div className="space-y-4">
              <h1 className="text-[22px] font-normal leading-tight tracking-[-0.03em]">Guarde estes códigos</h1>
              <p className="text-sm text-muted">
                São dez códigos de uso único, e esta é a única vez que eles aparecem. Imprima ou
                anote fora do computador: sem eles, perder o celular significa recuperar a conta
                direto no banco de dados.
              </p>

              <ul className="grid grid-cols-2 gap-2 rounded-lg bg-surface-hover p-3 font-mono text-sm">
                {recoveryCodes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => router.replace(next)}
                className={`${shellPrimaryButton} w-full`}
              >
                Guardei, continuar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
