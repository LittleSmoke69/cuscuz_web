import ResumoView from '@/components/Resumo/ResumoView';

export const metadata = { title: 'Visão geral' };

/*
 * Mais largo que as outras telas (max-w-5xl): a visão geral é uma grade de
 * quatro colunas e, apertada, os gráficos perdem a leitura dia a dia.
 */
export default function PainelPage() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <ResumoView />
    </div>
  );
}
