/**
 * A marca, no mesmo par de arquivos que a landing usa.
 *
 * Dois PNGs em vez de um: o logotipo amarelo some em fundo claro e o azul some
 * no escuro. A landing resolve com `.logo--dark/--light`; aqui o mesmo papel
 * cabe às variantes `dark:` do Tailwind, porque o painel alterna pela classe
 * `.dark` no `<html>`.
 *
 * O `alt` fica só no primeiro: para quem usa leitor de tela existe UMA marca,
 * e anunciá-la duas vezes é ruído.
 */
export default function Marca({ className = 'h-9' }: { className?: string }) {
  return (
    <span className="inline-flex items-center">
      <img
        src="/landing/logo-cuscuz-azul.png"
        alt="Cuscuz com Marketing"
        width={781}
        height={264}
        className={`${className} w-auto dark:hidden`}
      />
      <img
        src="/landing/logo-cuscuz-amarelo.png"
        alt=""
        aria-hidden
        width={799}
        height={271}
        className={`${className} hidden w-auto dark:block`}
      />
    </span>
  );
}
