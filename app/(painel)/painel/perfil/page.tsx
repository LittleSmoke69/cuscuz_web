import PerfilView from '@/components/Perfil/PerfilView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Perfil' };

export default function PerfilPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Perfil</h1>
        <p className={shellPageSubtitle}>
          <span>Sua conta e segurança de acesso</span>
        </p>
      </header>

      <PerfilView />
    </div>
  );
}
