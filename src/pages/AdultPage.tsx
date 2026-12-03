import { useLocation, useNavigate } from 'react-router-dom';
import { AdultTab } from '../components/AdultTab';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';

interface AdultLocationState {
  from?: string;
}

export function AdultPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const handleCancelBack = () => {
    const state = location.state as AdultLocationState | null;
    const from = state?.from;
    if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('/adult')) {
      navigate(from);
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate('/');
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 pt-5 pb-24 md:pb-12">
        <AdultTab onCancelBack={handleCancelBack} />
      </main>
      <SupportFooter />
    </div>
  );
}
