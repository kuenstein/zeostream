import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bookmark,
  Disc3,
  Film,
  Home,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Mic,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  subscribeMyFollowersSet,
  subscribeMyFollowingSet,
  subscribeUserConversations,
} from '../services/communitySocial';
import { subscribeStaffDirectory } from '../services/cosmeticWallet';
import { ChatConversation, CatalogCategory } from '../types/anime';
import { HeaderFairyLights, SantaHatAccent } from './ChristmasAtmosphere';
import { AdPlacementSlot } from './CustomAdUnit';
import { CosmeticAvatar, CosmeticDisplayName } from './ProfileCosmeticDisplay';

export function Header() {
  const { user, isSuperAdmin, publicProfile, openAuthModal, signOutUser } = useAuth();
  const {
    branding,
    isCategoryEnabled,
    enabledCategories,
    isKaraokeEnabled,
    isAdultEnabled,
  } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [searchText, setSearchText] = useState(() => searchParams.get('q') || '');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [myFollowing, setMyFollowing] = useState<Set<string>>(new Set());
  const [myFollowers, setMyFollowers] = useState<Set<string>>(new Set());
  const [staffIds, setStaffIds] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setConversations([]);
      setMyFollowing(new Set());
      setMyFollowers(new Set());
      setStaffIds(new Set());
      return;
    }
    const unsubConv = subscribeUserConversations(user.uid, setConversations);
    const unsubFollowing = subscribeMyFollowingSet(user.uid, setMyFollowing);
    const unsubFollowers = subscribeMyFollowersSet(user.uid, setMyFollowers);
    const unsubStaff = subscribeStaffDirectory((entries) => {
      setStaffIds(new Set(entries.map((entry) => entry.uid)));
    });
    return () => {
      unsubConv();
      unsubFollowing();
      unsubFollowers();
      unsubStaff();
    };
  }, [user?.uid]);

  const { unreadDmCount, filteredUnreadCount } = useMemo(() => {
    if (!user?.uid) return { unreadDmCount: 0, filteredUnreadCount: 0 };
    let primary = 0;
    let filtered = 0;
    for (const c of conversations) {
      if (!c.unreadBy.includes(user.uid)) continue;
      const peerId = c.participantIds.find((id) => id !== user.uid) || '';
      const isPrimary = Boolean(
        peerId && ((myFollowing.has(peerId) && myFollowers.has(peerId)) || staffIds.has(peerId))
      );
      if (isPrimary) primary++;
      else filtered++;
    }
    return { unreadDmCount: primary, filteredUnreadCount: filtered };
  }, [user?.uid, conversations, myFollowing, myFollowers, staffIds]);

  useEffect(() => {
    setLogoError(false);
  }, [branding.logoUrl, branding.logoMode]);

  useEffect(() => {
    setSearchText(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (searchParams.get('focusSearch') === '1') {
      if (window.innerWidth < 768) {
        setMobileMenuOpen(true);
        window.setTimeout(() => mobileInputRef.current?.focus(), 50);
      } else {
        inputRef.current?.focus();
      }
    }
  }, [searchParams]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const submitSearch = (value: string) => {
    const trimmed = value.trim();
    const params = new URLSearchParams();
    const rawCat = searchParams.get('category') || '';
    const activeCat =
      rawCat && isCategoryEnabled(rawCat as CatalogCategory) ? rawCat : '';
    if (trimmed) {
      params.set('q', trimmed);
      if (activeCat) params.set('category', activeCat);
    } else if (activeCat) {
      params.set('category', activeCat);
    }
    const qs = params.toString();
    navigate(qs ? `/?${qs}` : '/');
  };

  const handleSearchChange = (value: string) => {
    setSearchText(value);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      const trimmed = value.trim();
      if (trimmed.length >= 2) {
        submitSearch(value);
      } else if (!trimmed && location.pathname === '/' && searchParams.get('q')) {
        submitSearch('');
      }
    }, 550);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    submitSearch(searchText);
  };

  const rawCategory = searchParams.get('category') || '';
  const activeCategory =
    rawCategory && isCategoryEnabled(rawCategory as CatalogCategory) ? rawCategory : '';
  const isHome =
    location.pathname === '/' &&
    !activeCategory &&
    searchParams.get('list') !== 'yes' &&
    searchParams.get('view') !== 'history' &&
    !searchParams.get('q');
  const isAllFeatured =
    location.pathname === '/' &&
    !activeCategory &&
    searchParams.get('list') !== 'yes' &&
    searchParams.get('view') !== 'history';
  const isMyList =
    location.pathname === '/my-list' ||
    location.pathname === '/playlists' ||
    (location.pathname === '/' && searchParams.get('list') === 'yes');
  const isCommunity = location.pathname.startsWith('/community');
  const isKaraoke = location.pathname.startsWith('/karaoke');
  const isMusic = location.pathname.startsWith('/music');
  const isAdult = location.pathname.startsWith('/adult');
  const isMessages = location.pathname.startsWith('/messages');
  const previousTabPath = isAdult ? '/' : `${location.pathname}${location.search}`;
  const homeQuery = location.pathname === '/' ? searchParams.get('q') || '' : '';

  const buildCategoryUrl = (nextCat: '' | CatalogCategory) => {
    const next = new URLSearchParams(location.pathname === '/' ? searchParams : undefined);
    next.delete('list');
    next.delete('view');
    if (nextCat) next.set('category', nextCat);
    else next.delete('category');
    if (nextCat !== 'Movies' && nextCat !== 'TV Series') {
      next.delete('region');
    }
    const qs = next.toString();
    return qs ? `/?${qs}` : '/';
  };

  const orderedTabCategories: CatalogCategory[] = (
    ['Anime', 'Movies', 'TV Series', 'AI Dramas'] as CatalogCategory[]
  ).filter((cat) => isCategoryEnabled(cat));

  const useImageBanner = branding.logoMode === 'image' && Boolean(branding.logoUrl) && !logoError;
  const searchPlaceholder =
    enabledCategories.length > 0
      ? `Search ${enabledCategories.map((c) => c.toLowerCase()).join(', ')}…`
      : 'Search catalog…';

  return (
    <>
      <header className="sticky top-0 z-40 pt-safe bg-canvas/90 backdrop-blur-md border-b border-subtle">
        <div className="max-w-7xl mx-auto h-10 md:h-16 px-2.5 sm:px-4 md:px-6 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Brand */}
          <Link
            to="/"
            className="flex items-center gap-1.5 sm:gap-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg min-w-0"
          >
            {useImageBanner ? (
              <div className="relative inline-flex items-center">
                <SantaHatAccent className="w-4 h-3.5 md:w-6 md:h-5 absolute -top-2 -left-1.5 md:-top-2.5 md:-left-2 -rotate-12 z-10" />
                <img
                  src={branding.logoUrl}
                  alt={branding.appName}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="h-5 md:h-9 w-auto object-contain max-w-[130px] sm:max-w-none"
                />
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <div className="relative shrink-0">
                  <SantaHatAccent className="w-4 h-3.5 md:w-5 md:h-4 absolute -top-2 -left-1.5 md:-top-2.5 md:-left-1.5 -rotate-12 z-10" />
                  {branding.emblemUrl ? (
                    <img
                      src={branding.emblemUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 md:w-8 md:h-8 rounded-md md:rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 md:w-8 md:h-8 rounded-md md:rounded-lg bg-elevated border border-strong flex items-center justify-center shrink-0">
                      <Film className="w-3 h-3 md:w-4 md:h-4 text-accent" />
                    </div>
                  )}
                </div>
                <span className="font-display text-sm md:text-lg font-bold tracking-tight text-primary truncate">
                  {branding.appName}
                </span>
              </div>
            )}
          </Link>

          {/* Center: Full-width Desktop Search */}
          <div className="hidden md:flex items-center flex-1 min-w-0 mx-3 lg:mx-6">
            <form onSubmit={handleFormSubmit} className="relative w-full">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="search"
                value={searchText}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full h-10 pl-10 pr-20 rounded-xl bg-surface border border-subtle text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent transition-colors"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    submitSearch('');
                  }}
                  aria-label="Clear search"
                  className="absolute right-14 top-1/2 -translate-y-1/2 text-muted hover:text-primary p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-2.5 rounded-lg bg-elevated border border-strong text-xs font-medium text-secondary hover:text-primary cursor-pointer"
              >
                Go
              </button>
            </form>
          </div>

          {/* Right: Auth / Account / Admin + Mobile Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {user ? (
              <div className="hidden md:flex items-center gap-2">
                {isSuperAdmin && (
                  <Link
                    to="/ads_dashboard"
                    title="Ads Studio"
                    aria-label="Ads Studio"
                    className={`h-10 px-3 inline-flex items-center gap-1.5 rounded-xl bg-surface border text-xs font-semibold transition-colors whitespace-nowrap ${
                      location.pathname === '/ads_dashboard'
                        ? 'border-accent text-accent'
                        : 'border-subtle text-primary hover:border-accent/60'
                    }`}
                  >
                    <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Ads</span>
                  </Link>
                )}
                <Link
                  to="/messages"
                  title="Messages"
                  aria-label="Direct messages"
                  className={`relative h-10 w-10 flex items-center justify-center rounded-xl bg-surface border transition-colors ${
                    isMessages
                      ? 'border-accent text-accent'
                      : 'border-subtle text-secondary hover:text-primary hover:border-accent/60'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  {unreadDmCount > 0 ? (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-cta text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadDmCount > 9 ? '9+' : unreadDmCount}
                    </span>
                  ) : filteredUnreadCount > 0 ? (
                    <span
                      title={`${filteredUnreadCount} filtered message request(s)`}
                      className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#FBBF24] border border-canvas"
                    />
                  ) : null}
                </Link>
                <Link
                  to="/account"
                  className="inline-flex items-center gap-2 h-10 px-3 rounded-xl bg-surface border border-subtle hover:border-accent/60 text-sm font-medium text-primary transition-colors"
                >
                  {publicProfile?.cosmetics?.avatarFrame || publicProfile?.avatarUrl ? (
                    <CosmeticAvatar
                      avatarUrl={publicProfile?.avatarUrl}
                      displayName={publicProfile?.displayName || user.displayName || 'Account'}
                      avatarFrameId={publicProfile?.cosmetics?.avatarFrame}
                      size="xs"
                    />
                  ) : (
                    <UserIcon className="w-4 h-4 text-accent" />
                  )}
                  <CosmeticDisplayName
                    name={publicProfile?.displayName || user.displayName || 'Account'}
                    nameColorId={publicProfile?.cosmetics?.nameColor}
                    className="max-w-[110px] truncate"
                  />
                </Link>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="h-10 w-10 flex items-center justify-center rounded-xl bg-surface border border-subtle text-secondary hover:text-primary hover:border-cta/60 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={openAuthModal}
                className="hidden md:inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast font-semibold text-sm whitespace-nowrap transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Sign in
              </button>
            )}

            {isKaraokeEnabled && (
              <Link
                to="/karaoke"
                className={`md:hidden h-7 w-7 flex items-center justify-center rounded-md bg-surface border transition-colors ${
                  isKaraoke
                    ? 'border-accent text-accent'
                    : 'border-subtle text-primary hover:border-accent/60'
                }`}
                aria-label="Karaoke"
                title="Karaoke"
              >
                <Mic className="w-3.5 h-3.5" />
              </Link>
            )}

            <Link
              to="/music"
              aria-label="YT Music"
              title="YT Music"
              className={`md:hidden h-7 w-7 flex items-center justify-center rounded-md bg-surface border transition-colors ${
                isMusic
                  ? 'border-accent text-accent'
                  : 'border-subtle text-primary hover:border-accent/60'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
            </Link>

            {isAdultEnabled && (
              <Link
                to="/adult"
                state={{ from: previousTabPath }}
                aria-label="18+"
                title="18+ (Adult & Hentai)"
                className={`md:hidden h-7 px-1.5 inline-flex items-center justify-center gap-1 rounded-md bg-surface border font-mono text-[10px] font-bold transition-colors ${
                  isAdult
                    ? 'border-accent text-accent'
                    : 'border-cta/40 text-[#FF8599] hover:border-cta'
                }`}
              >
                <span>18+</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden h-7 w-7 flex items-center justify-center rounded-md bg-surface border border-subtle text-primary cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-3.5 h-3.5" /> : <Menu className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Desktop Unified Navigation Tabs Row */}
        <div className="hidden md:block border-t border-subtle/60">
          <nav
            aria-label="Primary"
            className="max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            <Link
              to={buildCategoryUrl('')}
              className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center transition-colors ${
                isAllFeatured
                  ? 'bg-accent border-accent text-accent-contrast'
                  : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
              }`}
            >
              {homeQuery ? 'All search results' : 'All Featured'}
            </Link>

            {orderedTabCategories.map((cat) => {
              const active = location.pathname === '/' && activeCategory === cat;
              return (
                <Link
                  key={cat}
                  to={buildCategoryUrl(cat)}
                  className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center transition-colors ${
                    active
                      ? 'bg-accent border-accent text-accent-contrast'
                      : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                  }`}
                >
                  {cat}
                </Link>
              );
            })}

            {isKaraokeEnabled && (
              <Link
                to="/karaoke"
                className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  isKaraoke
                    ? 'bg-accent border-accent text-accent-contrast'
                    : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span>Karaoke</span>
              </Link>
            )}

            <Link
              to="/music"
              className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                isMusic
                  ? 'bg-accent border-accent text-accent-contrast'
                  : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5 shrink-0" />
              <span>YT Music</span>
            </Link>

            {isAdultEnabled && (
              <Link
                to="/adult"
                state={{ from: previousTabPath }}
                aria-label="18+"
                title="18+ (Adult & Hentai)"
                className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  isAdult
                    ? 'bg-accent border-accent text-accent-contrast'
                    : 'bg-surface border-cta/40 text-[#FF8599] hover:border-cta'
                }`}
              >
                <span className="font-mono leading-none">18+</span>
              </Link>
            )}

            {user && (
              <>
                <Link
                  to="/community"
                  className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center transition-colors ${
                    isCommunity
                      ? 'bg-accent border-accent text-accent-contrast'
                      : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                  }`}
                >
                  Community
                </Link>
                <Link
                  to="/my-list"
                  className={`min-h-[36px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center transition-colors ${
                    isMyList
                      ? 'bg-accent border-accent text-accent-contrast'
                      : 'bg-surface border-subtle text-secondary hover:text-primary hover:border-accent/60'
                  }`}
                >
                  My List
                </Link>
              </>
            )}
          </nav>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-subtle bg-surface px-2.5 py-2.5 space-y-2 max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
            <form
              onSubmit={(e) => {
                handleFormSubmit(e);
                setMobileMenuOpen(false);
              }}
              className="relative"
            >
              <Search className="w-3 h-3 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileInputRef}
                type="search"
                value={searchText}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full h-7 pl-7 pr-12 rounded-md bg-canvas border border-strong text-[11px] text-primary placeholder:text-muted focus:outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 h-6 px-2 rounded bg-accent text-accent-contrast text-[9.5px] font-semibold cursor-pointer"
              >
                Search
              </button>
            </form>

            {enabledCategories.length > 0 && (
              <div className="grid grid-cols-2 gap-1">
                {enabledCategories.map((cat) => (
                  <Link
                    key={cat}
                    to={`/?category=${encodeURIComponent(cat)}`}
                    className="min-h-[24px] px-2 flex items-center justify-center rounded-md bg-elevated border border-strong text-[10px] font-semibold text-primary whitespace-nowrap"
                  >
                    {cat}
                  </Link>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1">
              {isKaraokeEnabled && (
                <Link
                  to="/karaoke"
                  className={`min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                    isKaraoke
                      ? 'bg-accent/15 border-accent text-accent'
                      : 'bg-elevated border-strong text-primary'
                  }`}
                >
                  <Mic className="w-2.5 h-2.5 text-accent shrink-0" />
                  Karaoke
                </Link>
              )}
              <Link
                to="/music"
                className={`min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                  isMusic
                    ? 'bg-accent/15 border-accent text-accent'
                    : 'bg-elevated border-strong text-primary'
                }`}
              >
                <Disc3 className="w-2.5 h-2.5 text-accent shrink-0" />
                YT Music
              </Link>
              {isAdultEnabled && (
                <Link
                  to="/adult"
                  state={{ from: previousTabPath }}
                  className={`min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                    isAdult
                      ? 'bg-accent/15 border-accent text-accent'
                      : 'bg-elevated border-strong text-primary'
                  }`}
                >
                  <span className="px-1 py-0.5 rounded bg-cta/15 border border-cta/35 font-mono text-[8.5px] font-bold leading-none text-[#FF8599] inline-flex items-center">
                    <span>18+</span>
                  </span>
                  <span>Adult</span>
                </Link>
              )}
              {user && (
                <>
                  <Link
                    to="/community"
                    className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-elevated border border-strong text-[10px] font-semibold text-primary whitespace-nowrap"
                  >
                    <MessageCircle className="w-2.5 h-2.5 text-accent shrink-0" />
                    Community
                  </Link>
                  <Link
                    to="/messages"
                    className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-elevated border-strong border text-[10px] font-semibold text-primary whitespace-nowrap"
                  >
                    <MessageSquare className="w-2.5 h-2.5 text-accent shrink-0" />
                    Messages
                    {unreadDmCount > 0 ? (
                      <span className="px-1 py-0.5 rounded-full bg-cta text-white font-mono text-[8px] font-bold">
                        {unreadDmCount}
                      </span>
                    ) : filteredUnreadCount > 0 ? (
                      <span className="px-1 py-0.5 rounded-full bg-[#FBBF24] text-black font-mono text-[8px] font-bold">
                        {filteredUnreadCount}
                      </span>
                    ) : null}
                  </Link>
                </>
              )}
              <Link
                to="/my-list"
                className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-elevated border border-strong text-[10px] font-medium text-primary whitespace-nowrap"
              >
                <Bookmark className="w-2.5 h-2.5 text-accent shrink-0" />
                My List
              </Link>
            </div>

            {user ? (
              <div className="space-y-1">
                {isSuperAdmin && (
                  <Link
                    to="/ads_dashboard"
                    className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-accent/15 border border-accent/60 text-[10px] font-semibold text-accent whitespace-nowrap"
                  >
                    <Megaphone className="w-2.5 h-2.5 shrink-0" />
                    Ads Studio (Owner)
                  </Link>
                )}
                <div className="grid grid-cols-2 gap-1">
                  <Link
                    to="/account"
                    className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-elevated border border-strong text-[10px] font-medium text-primary whitespace-nowrap"
                  >
                    <UserIcon className="w-2.5 h-2.5 text-accent shrink-0" />
                    My Profile
                  </Link>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="min-h-[24px] px-2 flex items-center justify-center gap-1 rounded-md bg-canvas border border-strong text-[10px] font-medium text-[#FFD1D9] whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-2.5 h-2.5 shrink-0" />
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAuthModal();
                }}
                className="w-full min-h-[26px] flex items-center justify-center gap-1 rounded-md bg-accent text-accent-contrast text-[10px] font-semibold cursor-pointer"
              >
                <LogIn className="w-2.5 h-2.5" />
                Sign in
              </button>
            )}
          </div>
        )}
        <HeaderFairyLights />
      </header>

      <AdPlacementSlot placement="top_banner" />

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe bg-canvas/95 backdrop-blur-md border-t border-subtle grid grid-cols-5 items-center"
      >
        <Link
          to="/"
          className={`min-h-[38px] py-0.5 flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-medium ${
            isHome ? 'text-accent' : 'text-secondary'
          }`}
        >
          <Home className="w-3.5 h-3.5" />
          <span>Home</span>
        </Link>
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(true);
            window.setTimeout(() => mobileInputRef.current?.focus(), 60);
          }}
          className={`min-h-[38px] py-0.5 flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-medium cursor-pointer ${
            mobileMenuOpen || Boolean(activeCategory) || Boolean(searchParams.get('q'))
              ? 'text-accent'
              : 'text-secondary'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>Search</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/community') : openAuthModal())}
          className={`min-h-[38px] py-0.5 flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-medium cursor-pointer ${
            isCommunity ? 'text-accent' : 'text-secondary'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Community</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/messages') : openAuthModal())}
          className={`relative min-h-[38px] py-0.5 flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-medium cursor-pointer ${
            isMessages ? 'text-accent' : 'text-secondary'
          }`}
        >
          <div className="relative">
            <MessageSquare className="w-3.5 h-3.5" />
            {unreadDmCount > 0 ? (
              <span className="absolute -top-1 -right-1.5 min-w-[12px] h-[12px] px-0.5 rounded-full bg-cta text-white font-mono text-[7.5px] font-bold flex items-center justify-center">
                {unreadDmCount > 9 ? '9+' : unreadDmCount}
              </span>
            ) : filteredUnreadCount > 0 ? (
              <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-[#FBBF24] border border-canvas" />
            ) : null}
          </div>
          <span>Chat</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/my-list') : openAuthModal())}
          className={`min-h-[38px] py-0.5 flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-medium cursor-pointer ${
            isMyList ? 'text-accent' : 'text-secondary'
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>My List</span>
        </button>
      </nav>
    </>
  );
}
