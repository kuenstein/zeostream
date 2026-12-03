import { Navigate, useLocation, useParams } from 'react-router-dom';

export function TitleDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();

  if (!id) {
    return <Navigate to="/" replace />;
  }

  return (
    <Navigate
      to={`/watch/${encodeURIComponent(id)}${location.search}`}
      state={location.state}
      replace
    />
  );
}
