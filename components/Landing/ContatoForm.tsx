'use client';

import { useState, type FormEvent } from 'react';
import { waLink } from './config';

/** Opções do formulário: value vai na mensagem, label aparece no chip. */
const OPCOES = [
  { value: 'Tráfego Pago', label: 'Tráfego Pago' },
  { value: 'Social Media', label: 'Social Media' },
  { value: 'Site / Landing Page', label: 'Site / LP' },
  { value: 'Sistema sob demanda', label: 'Sistema' },
  { value: 'Identidade Visual', label: 'Identidade' },
  { value: 'Automação & CRM', label: 'Automação' },
];

const NOTA_PADRAO = 'Você será direcionado para o WhatsApp com a mensagem pronta.';

/** Formulário que monta uma mensagem pronta e abre o WhatsApp. */
export default function ContatoForm() {
  const [erro, setErro] = useState(false);

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const dados = new FormData(form);
    const nome = String(dados.get('nome') ?? '').trim();
    if (!nome) {
      setErro(true);
      form.querySelector<HTMLInputElement>('input[name="nome"]')?.focus();
      return;
    }
    setErro(false);

    const empresa = String(dados.get('empresa') ?? '').trim();
    const servicos = dados.getAll('servico').map(String);
    const msg = String(dados.get('mensagem') ?? '').trim();
    const linhas = ['Olá, Cuscuz! Vim pelo site e quero um orçamento.', '', `*Nome:* ${nome}`];
    if (empresa) linhas.push(`*Empresa:* ${empresa}`);
    if (servicos.length) linhas.push(`*Serviços de interesse:* ${servicos.join(', ')}`);
    if (msg) linhas.push(`*Mensagem:* ${msg}`);
    window.open(waLink(linhas.join('\n')), '_blank', 'noopener');
  };

  return (
    <form className="cform" noValidate onSubmit={enviar}>
      <div className="cform__head">
        <img src="/landing/cuscuz-c.png" alt="" />
        <span>Pedido de orçamento</span>
        <span className="mklive">
          <i />
          online
        </span>
      </div>
      <label className="cform__f">
        <span>Seu nome</span>
        <input
          type="text"
          name="nome"
          autoComplete="name"
          placeholder="Como podemos te chamar?"
          required
          className={erro ? 'is-err' : undefined}
          onInput={() => setErro(false)}
        />
      </label>
      <label className="cform__f">
        <span>Empresa / negócio</span>
        <input type="text" name="empresa" autoComplete="organization" placeholder="Nome da sua empresa" />
      </label>
      <fieldset className="cform__f">
        <legend>O que você precisa?</legend>
        <div className="cform__chips">
          {OPCOES.map((o) => (
            <label key={o.value}>
              <input type="checkbox" name="servico" value={o.value} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="cform__f">
        <span>Conte um pouco mais</span>
        <textarea name="mensagem" rows={3} placeholder="Seu objetivo, prazo, o que já tentou..." />
      </label>
      <button type="submit" className="btn btn--primary btn--lg cform__go">
        Enviar pelo WhatsApp <span className="chevron">→</span>
      </button>
      <p className={erro ? 'cform__note is-err' : 'cform__note'}>
        {erro ? 'Conta pra gente seu nome para continuar.' : NOTA_PADRAO}
      </p>
    </form>
  );
}
