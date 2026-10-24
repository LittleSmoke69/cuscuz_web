'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Send } from 'lucide-react';
import { shellInput, shellLabel, shellPanel, shellPrimaryButton, shellSecondaryButton } from '@/lib/shellStyles';

interface Conta {
  id: string;
  nome: string;
  produto: string | null;
  produto_slug: string | null;
  host: string;
  port: number;
  caixa: string;
  remetente: string;
  remetente_nome: string | null;
  finalidade: string;
  ativa: boolean;
  enviados_hoje: number;
  teto_dia: number;
  limite_diario: number;
  aquecimento: number | null;
  erros_seguidos: number;
  bloqueada_ate: string | null;
  ultimo_erro: string | null;
  senha_pendente: boolean;
}

interface Produto { slug: string; name: string }

/**
 * Caixas do ZapTurboMax já conhecidas, para cadastrar sem redigitar host,
 * remetente e produto — só falta a senha, que não pode vir de lugar nenhum.
 * Cada uma é uma caixa real (autentica nela mesma), então remetente = caixa.
 */
const PRODUTO_CAIXAS = 'zapturbomax';
const CAIXAS_SUGERIDAS: { caixa: string; nome: string }[] = [
  { caixa: 'contato@zapturbomaxweb.com.br', nome: 'Contato ZapTurboMax' },
  { caixa: 'financeiro@zapturbomaxweb.com.br', nome: 'Financeiro ZapTurboMax' },
  { caixa: 'suporte@zapturbomaxweb.com.br', nome: 'Suporte ZapTurboMax' },
  { caixa: 'carlos@zapturbomaxweb.com.br', nome: 'Carlos ZapTurboMax' },
];

export default function ContasSmtp() {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [senhaDe, setSenhaDe] = useState<Conta | null>(null);
  const [novaSenha, setNovaSenha] = useState('');
  const [senhasRapidas, setSenhasRapidas] = useState<Record<string, string>>({});
  const [cadastrando, setCadastrando] = useState<string | null>(null);

  const [nova, setNova] = useState({
    produto: '', name: '', host: 'smtp.hostinger.com', port: 465,
    auth_username: '', senha: '', from_name: '', from_email: '',
    daily_limit: 1000, warmup_limit: '' as string | number, purpose: 'any',
  });

  const carregar = useCallback(async () => {
    const res = await fetch('/api/admin/email/contas');
    const json = (await res.json()) as { ok: boolean; data?: { contas: Conta[]; produtos: Produto[] }; error?: string };
    if (!json.ok || !json.data) { setErro(json.error || 'Falha ao carregar'); return; }
    setContas(json.data.contas);
    setProdutos(json.data.produtos);
    setErro(null);
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  async function cadastrar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setErro(null); setAviso(null);
    try {
      const res = await fetch('/api/admin/email/contas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...nova,
          produto: nova.produto || null,
          from_name: nova.from_name || null,
          warmup_limit: nova.warmup_limit === '' ? null : Number(nova.warmup_limit),
        }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { aviso: string | null }; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao cadastrar');
      setCriando(false);
      setAviso(json.data?.aviso ?? 'Conta cadastrada e conexão verificada.');
      setNova({ ...nova, name: '', auth_username: '', senha: '', from_email: '' });
      await carregar();
    } catch (e2) {
      setErro(e2 instanceof Error ? e2.message : 'Falha ao cadastrar');
    } finally {
      setOcupado(false);
    }
  }

  async function cadastrarCaixa(c: { caixa: string; nome: string }) {
    const senha = senhasRapidas[c.caixa];
    if (!senha) return;
    setCadastrando(c.caixa); setErro(null); setAviso(null);
    try {
      const res = await fetch('/api/admin/email/contas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          produto: PRODUTO_CAIXAS,
          name: c.nome,
          host: 'smtp.hostinger.com',
          port: 465,
          auth_username: c.caixa,
          senha,
          from_name: 'ZapTurboMax',
          from_email: c.caixa,
          daily_limit: 1000,
          warmup_limit: 50,
          purpose: 'any',
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha ao cadastrar');
      setSenhasRapidas((s) => ({ ...s, [c.caixa]: '' }));
      setAviso(`${c.caixa} cadastrada, conexão verificada e entrando no rodízio de envio (aquecimento de 50/dia).`);
      await carregar();
    } catch (e) {
      setErro(`${c.caixa}: ${e instanceof Error ? e.message : 'Falha ao cadastrar'}`);
    } finally {
      setCadastrando(null);
    }
  }

  async function acao(c: Conta, corpo: Record<string, unknown>, sucesso: string) {
    setOcupado(true); setErro(null); setAviso(null);
    try {
      const res = await fetch(`/api/admin/email/contas/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || 'Falha na ação');
      setAviso(sucesso);
      setSenhaDe(null);
      setNovaSenha('');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha na ação');
    } finally {
      setOcupado(false);
    }
  }

  async function testar(c: Conta) {
    const para = window.prompt('Enviar e-mail de teste para qual endereço?');
    if (!para) return;
    await acao(c, { acao: 'teste', para }, `Teste enviado para ${para}.`);
  }

  if (!contas) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-4">
      {erro && <p className="text-sm text-cz-danger">{erro}</p>}
      {aviso && (
        <p className="rounded-lg border border-[var(--cz-accent-border)] bg-[var(--cz-accent-bg)] px-4 py-3 text-sm leading-relaxed">
          {aviso}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          As contas novas ficam no banco do Cuscuz, com a senha cifrada. As importadas de um produto
          entram sem senha — ela não atravessa a exportação.
        </p>
        <button type="button" onClick={() => setCriando((c) => !c)} className={shellPrimaryButton}>
          <Plus size={14} aria-hidden /> Nova conta
        </button>
      </div>

      {(() => {
        const existentes = new Set(contas.map((c) => c.caixa.toLowerCase()));
        const faltam = CAIXAS_SUGERIDAS.filter((c) => !existentes.has(c.caixa));
        if (faltam.length === 0) return null;
        return (
          <section className={`${shellPanel} space-y-3`}>
            <div>
              <h2 className="text-sm font-semibold">Caixas do ZapTurboMax para disparar</h2>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted">
                Digite a senha de cada caixa. A conexão é testada antes de gravar e a senha fica cifrada.
                Depois de cadastradas, elas entram no rodízio de envio do produto, cada uma com sua cota diária.
              </p>
            </div>
            {faltam.map((c) => (
              <form
                key={c.caixa}
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => { e.preventDefault(); void cadastrarCaixa(c); }}
              >
                <div className="min-w-[240px] flex-1">
                  <label htmlFor={`q-${c.caixa}`} className={shellLabel}>{c.caixa}</label>
                  <input
                    id={`q-${c.caixa}`}
                    type="password"
                    autoComplete="new-password"
                    required
                    value={senhasRapidas[c.caixa] ?? ''}
                    onChange={(e) => setSenhasRapidas((s) => ({ ...s, [c.caixa]: e.target.value }))}
                    placeholder="Senha da caixa"
                    className={shellInput}
                  />
                </div>
                <button type="submit" disabled={cadastrando !== null || !senhasRapidas[c.caixa]} className={shellPrimaryButton}>
                  {cadastrando === c.caixa ? 'Verificando conexão…' : 'Testar e cadastrar'}
                </button>
              </form>
            ))}
          </section>
        );
      })()}

      {criando && (
        <form onSubmit={cadastrar} className={`${shellPanel} space-y-4`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="c-nome" className={shellLabel}>Nome</label>
              <input id="c-nome" required value={nova.name}
                onChange={(e) => setNova({ ...nova, name: e.target.value })}
                placeholder="Suporte ZapTurboMax" className={shellInput} />
            </div>
            <div>
              <label htmlFor="c-produto" className={shellLabel}>Produto</label>
              <select id="c-produto" value={nova.produto}
                onChange={(e) => setNova({ ...nova, produto: e.target.value })} className={shellInput}>
                <option value="">Serve a todos</option>
                {produtos.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="c-caixa" className={shellLabel}>Caixa que autentica</label>
              <input id="c-caixa" type="email" required value={nova.auth_username}
                onChange={(e) => setNova({ ...nova, auth_username: e.target.value })}
                placeholder="suporte@seudominio.com" className={shellInput} />
              <p className="mt-1 text-xs text-muted-foreground">
                Precisa ser uma <strong>caixa real</strong>. Alias não autentica em SMTP — a conexão
                é testada antes de gravar.
              </p>
            </div>
            <div>
              <label htmlFor="c-senha" className={shellLabel}>Senha</label>
              <input id="c-senha" type="password" required value={nova.senha}
                onChange={(e) => setNova({ ...nova, senha: e.target.value })} className={shellInput} />
            </div>
            <div>
              <label htmlFor="c-remetente" className={shellLabel}>Remetente (From)</label>
              <input id="c-remetente" type="email" required value={nova.from_email}
                onChange={(e) => setNova({ ...nova, from_email: e.target.value })}
                placeholder="contato@seudominio.com" className={shellInput} />
              <p className="mt-1 text-xs text-muted-foreground">
                Pode ser alias, mas tem que ser do <strong>mesmo domínio</strong> da caixa — senão
                quebra o alinhamento DMARC e cai em spam.
              </p>
            </div>
            <div>
              <label htmlFor="c-nome-rem" className={shellLabel}>Nome do remetente</label>
              <input id="c-nome-rem" value={nova.from_name}
                onChange={(e) => setNova({ ...nova, from_name: e.target.value })} className={shellInput} />
            </div>
            <div>
              <label htmlFor="c-host" className={shellLabel}>Servidor</label>
              <input id="c-host" required value={nova.host}
                onChange={(e) => setNova({ ...nova, host: e.target.value })} className={shellInput} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="c-porta" className={shellLabel}>Porta</label>
                <input id="c-porta" type="number" required value={nova.port}
                  onChange={(e) => setNova({ ...nova, port: Number(e.target.value) })} className={shellInput} />
              </div>
              <div>
                <label htmlFor="c-limite" className={shellLabel}>Teto/dia</label>
                <input id="c-limite" type="number" required value={nova.daily_limit}
                  onChange={(e) => setNova({ ...nova, daily_limit: Number(e.target.value) })} className={shellInput} />
              </div>
              <div>
                <label htmlFor="c-aquec" className={shellLabel}>Aquecim.</label>
                <input id="c-aquec" type="number" value={nova.warmup_limit}
                  onChange={(e) => setNova({ ...nova, warmup_limit: e.target.value })}
                  placeholder="50" className={shellInput} />
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Caixa nova enviando no limite cheio no primeiro dia queima a reputação do domínio.
            Aquecimento sugerido: 50/dia na primeira semana, 200 na segunda, depois o teto.
          </p>

          <div className="flex gap-2">
            <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
              {ocupado ? 'Verificando conexão…' : 'Testar e cadastrar'}
            </button>
            <button type="button" onClick={() => setCriando(false)} className={shellSecondaryButton}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {contas.length === 0 ? (
        <div className={shellPanel}>
          <p className="text-sm text-muted">
            Nenhuma conta ainda. Sem pelo menos uma, nada é enviado — nem recuperação de senha.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {contas.map((c) => (
            <div key={c.id} className="rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{c.nome}</h3>
                    {c.produto && (
                      <span className="rounded-full bg-surface-hover px-2 py-0.5 text-[10px] font-medium uppercase">
                        {c.produto}
                      </span>
                    )}
                    {!c.ativa && <span className="text-xs text-muted-foreground">desativada</span>}
                    {c.senha_pendente && <span className="text-xs text-cz-warn">senha pendente</span>}
                    {c.bloqueada_ate && <span className="text-xs text-cz-danger">bloqueada por erros</span>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    autentica como <code>{c.caixa}</code> · envia como <code>{c.remetente}</code>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {c.enviados_hoje} / {c.teto_dia} hoje
                    {c.aquecimento && c.aquecimento < c.limite_diario && ` (aquecendo, teto cheio ${c.limite_diario})`}
                    {c.erros_seguidos > 0 && ` · ${c.erros_seguidos} erro(s) seguidos`}
                  </p>
                  {c.ultimo_erro && (
                    <p className="mt-1 max-w-xl text-xs text-cz-danger">{c.ultimo_erro}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => testar(c)} disabled={ocupado || c.senha_pendente}
                    className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover disabled:opacity-40">
                    <Send size={12} className="mr-1 inline" aria-hidden /> Testar
                  </button>
                  <button type="button" onClick={() => { setSenhaDe(c); setNovaSenha(''); }}
                    className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover">
                    <KeyRound size={12} className="mr-1 inline" aria-hidden /> Senha
                  </button>
                  <button type="button" disabled={ocupado}
                    onClick={() => acao(c, { acao: c.ativa ? 'desativar' : 'ativar' }, c.ativa ? 'Conta desativada.' : 'Conta reativada.')}
                    className="rounded-lg border border-[var(--card-border)] px-2.5 py-1.5 text-xs transition hover:bg-surface-hover">
                    {c.ativa ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              </div>

              {senhaDe?.id === c.id && (
                <form className="mt-4 flex flex-wrap items-end gap-2 border-t border-[var(--card-border)] pt-4"
                  onSubmit={(e) => { e.preventDefault(); void acao(c, { acao: 'senha', senha: novaSenha }, 'Senha atualizada e conexão verificada.'); }}>
                  <div className="min-w-[220px] flex-1">
                    <label htmlFor={`s-${c.id}`} className={shellLabel}>Nova senha</label>
                    <input id={`s-${c.id}`} type="password" required value={novaSenha}
                      onChange={(e) => setNovaSenha(e.target.value)} className={shellInput} />
                  </div>
                  <button type="submit" disabled={ocupado} className={shellPrimaryButton}>
                    {ocupado ? 'Verificando…' : 'Testar e salvar'}
                  </button>
                  <button type="button" onClick={() => setSenhaDe(null)} className={shellSecondaryButton}>
                    Cancelar
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
