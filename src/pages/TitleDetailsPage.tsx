import { Navigate, useLocation, useParams } from 'react-router-dom';

export function TitleDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();

  if (!id) {
    return <Navigate to="/" replace />;
  }

  const cleanParams = new URLSearchParams(location.search);
  cleanParams.delete('source');
  const cleanSearch = cleanParams.toString();

  return (
    <Navigate
      to={`/watch/${encodeURIComponent(id)}${cleanSearch ? `?${cleanSearch}` : ''}`}
      state={location.state}
      replace
    />
  );
}
