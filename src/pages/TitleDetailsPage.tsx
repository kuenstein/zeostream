import { Navigate, useLocation, useParams } from 'react-router-dom';
import { getCachedSlugForTitleId, isRawTitleId } from '../utils/watchSlug';

export function TitleDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();

  if (!id) {
    return <Navigate to="/" replace />;
  }

  const cleanParams = new URLSearchParams(location.search);
  cleanParams.delete('source');
  const cleanSearch = cleanParams.toString();

  const targetSlug = isRawTitleId(id) ? getCachedSlugForTitleId(id) || id : id;

  return (
    <Navigate
      to={`/watch/${encodeURIComponent(targetSlug)}${cleanSearch ? `?${cleanSearch}` : ''}`}
      state={isRawTitleId(id) ? { ...(location.state as object || {}), titleIdHint: id } : location.state}
      replace
    />
  );
}
