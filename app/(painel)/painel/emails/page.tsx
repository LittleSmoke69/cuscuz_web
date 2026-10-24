import EmailView from '@/components/Email/EmailView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'E-mails' };

export default function EmailsPage() {
  return (
    <div className="w-full px-4 py-5 lg:px-6">
      <header className="mb-4">
        <h1 className={shellPageTitle}>E-mails</h1>
        <p className={shellPageSubtitle}>
          <span>Campanhas, templates e automações</span>
        </p>
      </header>

      <EmailView />
    </div>
  );
}
