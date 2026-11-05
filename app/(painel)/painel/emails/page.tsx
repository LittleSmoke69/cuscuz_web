import EmailView from '@/components/Email/EmailView';
import { shellPageWide } from '@/lib/shellStyles';

export const metadata = { title: 'E-mails' };

export default function Page() {
  return (
    <div className={shellPageWide}>
      <EmailView />
    </div>
  );
}
