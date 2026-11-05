'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Tags } from 'lucide-react';
import { shellInput, shellPrimaryButton } from '@/lib/shellStyles';
import NovaOferta from '@/components/Integracao/NovaOferta';
import { Aviso, Esqueleto, Modal, Pill, Secao, Segmentado, Vazio, haQuanto, tabela } from '@/components/ui/painel';

/**
 * O que cada oferta do gateway VENDE.
 *
 * Duas colunas e as duas decidem dinheiro: o produto (quem recebe a compra) e
 * o plano (o que o cliente ganha). A atribuição de um evento já aprendia o
 * produto; o plano não tinha onde ser dito, e sem ele a entrega cria a conta e
 * para antes da cota — quem comprou "+2 instâncias" fica com a base.
 *
 * O plano é um select do que o PRODUTO declara, nunca texto livre: `extra2`
 * digitado onde o produto chama `extra-2` só falharia na primeira compra.
 */

interface Oferta {
  id: string;
  gateway: string;
  gateway_nome: string;
  external_offer_id: string | null;
  label: string | null;
  produto: string | null;
  produto_nome: string | null;
  plan_code: string | null;
  origem: string;
  total_eventos: number;
  ultimo_evento_em: string | null;
}

interface Plano {
  code: string;
  name: string;
  extras: number | null;
}

interface Produto {
  slug: string;
  name: string;
  planos: Plano[];
}

type Filtro = 'todas' | 'pendentes';

export default function Ofertas() {
  const [ofertas, setOfertas] = useState<Oferta[] | null>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [gateways, setGateways] = useState<{ slug: string; name: string }[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('todas');

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/integracao/ofertas');
      const json = (await res.json()) as {
        ok: boolean;
        data?: { ofertas: Oferta[]; produtos: Produto[]; gateways: { slug: string; name: string }[] };
        error?: string;
      };
      if (!json.ok || !json.data) {
        setErro(json.error || 'Falha ao carregar as ofertas');
        return;
      }
      setOfertas(json.data.ofertas);
      setProdutos(json.data.produtos);
      setGateways(json.data.gateways);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com o servidor.');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function salvar(id: string, campo: 'produto' | 'plan_code' | 'label', valor: string) {
    setSalvando(id);
    setErro(null);
    try {
      const res = await fetch('/api/admin/integracao/ofertas', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [campo]: valor || null }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; data?: { eventos_atribuidos?: number } };
      if (!json.ok) throw new Error(json.error || 'Falha ao salvar');
      if (campo === 'produto' && json.data?.eventos_atribuidos) {
        setAviso(`${json.data.eventos_atribuidos} venda(s) dessa oferta que estavam sem dono foram atribuídas.`);
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar');
      await carregar();
    } finally {
      setSalvando(null);
    }
  }

  if (!ofertas) {
    return erro ? <Aviso tom="danger">{erro}</Aviso> : <Esqueleto linhas={4} />;
  }

  // Pendente = não sabe a quem entregar, ou entrega sem liberar o plano.
  const pendente = (o: Oferta) => {
    if (!o.produto) return true;
    const p = produtos.find((x) => x.slug === o.produto);
    return !o.plan_code && (p?.planos.length ?? 0) > 0;
  };
  const semDono = ofertas.filter((o) => !o.produto).length;
  const semPlano = ofertas.filter((o) => o.produto && pendente(o)).length;
  const visiveis = filtro === 'pendentes' ? ofertas.filter(pendente) : ofertas;

  return (
    <>
      <Secao
        titulo="Ofertas"
        descricao="Cada oferta do gateway precisa dizer qual produto vende e qual plano libera. É assim que uma compra vira acesso."
        corpo=""
        acoes={
          <>
            <Segmentado
              rotulo="Filtrar ofertas"
              tamanho="sm"
              valor={filtro}
              onChange={setFiltro}
              opcoes={[
                { valor: 'todas', rotulo: 'Todas', contagem: ofertas.length },
                { valor: 'pendentes', rotulo: 'Pendentes', contagem: semDono + semPlano },
              ]}
            />
            <button
              type="button"
              onClick={() => void carregar()}
              aria-label="Atualizar ofertas"
              title="Atualizar"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--card-border)] text-muted transition hover:bg-surface-hover hover:text-foreground"
            >
              <RefreshCw size={15} />
            </button>
            <button type="button" onClick={() => setCriando(true)} className={shellPrimaryButton}>
              <Plus size={14} aria-hidden /> Nova oferta
            </button>
          </>
        }
      >
        {(aviso || erro || semPlano > 0) && (
          <div className="space-y-2 border-b border-[var(--card-border)] px-5 py-4">
            {aviso && <Aviso tom="ok" onFechar={() => setAviso(null)}>{aviso}</Aviso>}
            {erro && <Aviso tom="danger" onFechar={() => setErro(null)}>{erro}</Aviso>}
            {semPlano > 0 && (
              <Aviso tom="warn" titulo={`${semPlano} oferta(s) com produto e sem plano`}>
                A próxima compra dessas ofertas vai criar a conta e parar antes de liberar o que foi comprado.
              </Aviso>
            )}
          </div>
        )}

        {ofertas.length === 0 ? (
          <Vazio icone={Tags} titulo="Nenhuma oferta ainda">
            Elas aparecem sozinhas quando a primeira venda de cada uma chega. Para preparar um produto antes da
            primeira venda, use “Nova oferta”.
          </Vazio>
        ) : visiveis.length === 0 ? (
          <Vazio titulo="Nenhuma oferta pendente" compacto>
            Todas sabem qual produto vendem e qual plano liberam.
          </Vazio>
        ) : (
          <div className={tabela.wrap}>
            <table className={`${tabela.table} min-w-[820px]`}>
              <thead className={tabela.thead}>
                <tr>
                  <th className={tabela.th}>Oferta</th>
                  <th className={tabela.th}>Vende o produto</th>
                  <th className={tabela.th}>Libera o plano</th>
                  <th className={`${tabela.th} text-right`}>Vendas</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((o) => {
                  const produto = produtos.find((p) => p.slug === o.produto);
                  const faltaPlano = produto && !o.plan_code && produto.planos.length > 0;
                  return (
                    <tr key={o.id} className={`${tabela.tr} ${salvando === o.id ? 'opacity-60' : ''}`}>
                      <td className={tabela.td}>
                        <input
                          key={`${o.id}:${o.label ?? ''}`}
                          defaultValue={o.label ?? ''}
                          placeholder="Dar um nome…"
                          aria-label={`Nome da oferta ${o.external_offer_id ?? o.id}`}
                          title="Clique para dar um nome que facilite reconhecer a oferta"
                          onBlur={(e) => {
                            if (e.target.value.trim() !== (o.label ?? '')) void salvar(o.id, 'label', e.target.value.trim());
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                          className="-mx-1.5 block w-full rounded-md bg-transparent px-1.5 py-0.5 text-[13.5px] font-medium placeholder:font-normal placeholder:text-muted-foreground/70 hover:bg-surface-hover focus:bg-[var(--input-bg)] focus:outline-none focus:ring-2 focus:ring-[var(--cz-accent-bg-hover)]"
                        />
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <code>{o.external_offer_id ?? '—'}</code> · {o.gateway_nome}
                        </span>
                      </td>
                      <td className={tabela.td}>
                        <select
                          value={o.produto ?? ''}
                          disabled={salvando === o.id}
                          onChange={(e) => void salvar(o.id, 'produto', e.target.value)}
                          aria-label={`Produto da oferta ${o.external_offer_id ?? o.id}`}
                          className={`${shellInput} py-1.5 text-[13px] ${!o.produto ? 'border-[var(--cz-accent-border)]' : ''}`}
                        >
                          <option value="">⚠ sem dono — escolha</option>
                          {produtos.map((p) => (
                            <option key={p.slug} value={p.slug}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={tabela.td}>
                        {!produto ? (
                          <span className="text-xs text-muted-foreground">escolha o produto primeiro</span>
                        ) : produto.planos.length === 0 ? (
                          /* O espelho de planos vem do handshake: vazio aqui
                             significa que o produto não declarou nenhum, e não
                             que esta oferta não vende plano. */
                          <span className="text-xs text-muted-foreground" title="Rode “Verificar” em Produtos para trazer os planos">
                            o produto não declarou planos
                          </span>
                        ) : (
                          <select
                            value={o.plan_code ?? ''}
                            disabled={salvando === o.id}
                            onChange={(e) => void salvar(o.id, 'plan_code', e.target.value)}
                            aria-label={`Plano da oferta ${o.external_offer_id ?? o.id}`}
                            className={`${shellInput} py-1.5 text-[13px] ${faltaPlano ? 'border-[var(--cz-accent-border)]' : ''}`}
                          >
                            <option value="">⚠ nenhum — só cria a conta</option>
                            {produto.planos.map((pl) => (
                              <option key={pl.code} value={pl.code}>
                                {pl.name}
                                {pl.extras != null ? ` (+${pl.extras})` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className={`${tabela.td} whitespace-nowrap text-right`}>
                        <span className="tabular-nums">{o.total_eventos.toLocaleString('pt-BR')}</span>
                        <span className="block text-xs text-muted-foreground">
                          {o.ultimo_evento_em ? `última ${haQuanto(o.ultimo_evento_em)}` : <Pill tom="neutro">sem vendas ainda</Pill>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Secao>

      <Modal
        aberto={criando}
        onFechar={() => setCriando(false)}
        titulo="Nova oferta"
        descricao="Cadastre antes da primeira venda e ela já chega com dono — e se já houver vendas dela sem dono, elas são atribuídas na hora."
      >
        <NovaOferta
          gateways={gateways}
          produtos={produtos}
          onCancelar={() => setCriando(false)}
          onCriada={(m) => {
            setCriando(false);
            setAviso(m);
            void carregar();
          }}
        />
      </Modal>
    </>
  );
}
