import IntegracaoView from '@/components/Integracao/IntegracaoView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Integração' };

export default function Page() {
  return (
    <div className={shellPage}>
      <IntegracaoView />
    </div>
  );
}
