import EmailView from '@/components/Email/EmailView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'E-mails' };

export default function EmailsPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>E-mails</h1>
        <p className={shellPageSubtitle}>
          <span>Templates, campanhas por evento e importação</span>
        </p>
      </header>

      <EmailView />
    </div>
  );
}
