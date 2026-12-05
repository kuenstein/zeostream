import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Clapperboard,
  Eye,
  Film,
  Flame,
  ImagePlus,
  Info,
  Lock,
  MessageCircle,
  MessageSquare,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  ThumbsUp,
  Trash2,
  TrendingUp,
  Tv,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { CatalogSharePicker } from '../components/CatalogSharePicker';
import { Header } from '../components/Header';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticDisplayName,
  CosmeticTitleTag,
  getProfileThemeCommentBorder,
} from '../components/ProfileCosmeticDisplay';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  COMMUNITY_CATEGORIES,
  compressPostImageFile,
  createCommunityPost,
  createPostReply,
  fetchUserLikedPostIds,
  followUser,
  formatRelativeTime,
  getCommunityCategoryMeta,
  inferPostMediaType,
  softDeleteCommunityPost,
  softDeletePostReply,
  subscribeCommunityPosts,
  subscribeMyFollowingSet,
  subscribePostReplies,
  subscribePublicCommunityMembers,
  toggleCommunityPostLike,
  toggleCommunityPostPin,
  unfollowUser,
} from '../services/communitySocial';
import { fetchPublicProfilesMap } from '../services/firestoreData';
import {
  CatalogItem,
  CommunityMediaType,
  CommunityPost,
  CommunityPostCategory,
  CommunityReply,
  PublicProfile,
} from '../types/anime';
import { buildWatchPath } from '../utils/watchSlug';

type SortMode = 'New' | 'Hot' | 'Top';

export function CommunityPage() {
  const {
    user,
    authReady,
    publicProfile,
    isAdmin,
    openAuthModal,
    updatePublicProfile,
  } = useAuth();
  const { branding, isCategoryEnabled, enabledCategories } = useBranding();
  const [searchParams, setSearchParams] = useSearchParams();

  const visibleMediaTypes = useMemo<CommunityMediaType[]>(
    () => ['All', ...enabledCategories],
    [enabledCategories]
  );

  const visibleCommunityCategories = useMemo(
    () =>
      COMMUNITY_CATEGORIES.filter((cat) => {
        if (cat.id === 'Movies Discussion') return isCategoryEnabled('Movies');
        if (cat.id === 'TV Series Discussion') return isCategoryEnabled('TV Series');
        if (cat.id === 'Anime Discussion') return isCategoryEnabled('Anime');
        if (cat.id === 'AI Dramas Discussion') return isCategoryEnabled('AI Dramas');
        return true;
      }),
    [isCategoryEnabled]
  );

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [authorMap, setAuthorMap] = useState<Record<string, PublicProfile>>({});
  const [myFollowing, setMyFollowing] = useState<Set<string>>(new Set());
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());

  const [searchText, setSearchText] = useState('');
  const [selectedMediaType, setSelectedMediaType] = useState<CommunityMediaType>('All');
  const [selectedCategory, setSelectedCategory] = useState<'All' | CommunityPostCategory>('All');
  const [sortMode, setSortMode] = useState<SortMode>('New');
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(new Set());
  const [followBusyId, setFollowBusyId] = useState<string | null>(null);
  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [enablingPublic, setEnablingPublic] = useState(false);

  // Composer Modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [postMediaType, setPostMediaType] = useState<CommunityMediaType>('All');
  const [postCategory, setPostCategory] = useState<CommunityPostCategory>('General Discussion');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postSpoiler, setPostSpoiler] = useState(false);
  const [attachedTitle, setAttachedTitle] = useState<CatalogItem | null>(null);
  const [postImageUrl, setPostImageUrl] = useState('');
  const [submittingPost, setSubmittingPost] = useState(false);
  const [composerError, setComposerError] = useState('');

  // Thread Detail Modal state
  const activePostId = searchParams.get('post') || '';
  const activePost = useMemo(
    () => posts.find((p) => p.postId === activePostId) || null,
    [posts, activePostId]
  );
  const [replies, setReplies] = useState<CommunityReply[]>([]);
  const [replyBody, setReplyBody] = useState('');
  const [replySpoiler, setReplySpoiler] = useState(false);
  const [replyTo, setReplyTo] = useState<{ replyId: string; authorDisplayName: string } | null>(null);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [replyError, setReplyError] = useState('');

  useEffect(() => {
    if (!authReady || !user) {
      setPosts([]);
      setMembers([]);
      setPostsLoading(false);
      return;
    }
    setPostsLoading(true);
    const unsubPosts = subscribeCommunityPosts(
      (list) => {
        setPosts(list);
        setPostsLoading(false);
      },
      () => setPostsLoading(false)
    );
    const unsubMembers = subscribePublicCommunityMembers((list) => {
      setMembers(list);
    });
    return () => {
      unsubPosts();
      unsubMembers();
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setMyFollowing(new Set());
      return;
    }
    return subscribeMyFollowingSet(user.uid, setMyFollowing);
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!user?.uid || posts.length === 0) {
      setLikedPostIds(new Set());
      return;
    }
    let active = true;
    fetchUserLikedPostIds(
      posts.map((p) => p.postId),
      user.uid
    ).then((set) => {
      if (active) setLikedPostIds(set);
    });
    return () => {
      active = false;
    };
  }, [user?.uid, posts]);

  useEffect(() => {
    const memberById: Record<string, PublicProfile> = {};
    members.forEach((m) => {
      memberById[m.profileId] = m;
    });

    const missingIds = Array.from(
      new Set([
        ...posts.map((p) => p.profileId),
        ...replies.map((r) => r.profileId),
      ])
    ).filter((id) => id && !memberById[id]);

    if (missingIds.length === 0) {
      setAuthorMap(memberById);
      return;
    }

    let active = true;
    fetchPublicProfilesMap(missingIds).then((extra) => {
      if (!active) return;
      setAuthorMap({ ...memberById, ...extra });
    });
    return () => {
      active = false;
    };
  }, [members, posts, replies]);

  useEffect(() => {
    if (!activePostId) {
      setReplies([]);
      setReplyTo(null);
      setReplyBody('');
      setReplyError('');
      return;
    }
    return subscribePostReplies(activePostId, setReplies);
  }, [activePostId]);

  const totalReplies = useMemo(
    () => posts.reduce((sum, p) => sum + p.repliesCount, 0),
    [posts]
  );

  const postsToday = useMemo(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return posts.filter((p) => p.createdAtMs >= cutoff).length;
  }, [posts]);

  const pinnedPosts = useMemo(
    () => posts.filter((p) => p.pinned).slice(0, 3),
    [posts]
  );

  const trendingPosts = useMemo(() => {
    return [...posts]
      .sort(
        (a, b) =>
          b.likesCount * 2 + b.repliesCount * 3 - (a.likesCount * 2 + a.repliesCount * 3)
      )
      .slice(0, 6);
  }, [posts]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: posts.length };
    COMMUNITY_CATEGORIES.forEach((c) => {
      counts[c.id] = 0;
    });
    posts.forEach((p) => {
      counts[p.category] = (counts[p.category] || 0) + 1;
    });
    return counts;
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const filtered = posts.filter((p) => {
      const inferredMedium = inferPostMediaType(p);
      if (selectedMediaType !== 'All' && inferredMedium !== selectedMediaType) return false;
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.authorDisplayName.toLowerCase().includes(q) ||
        p.attachedTitleName.toLowerCase().includes(q) ||
        p.attachedTitleCategory.toLowerCase().includes(q) ||
        inferredMedium.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    if (sortMode === 'New') {
      sorted.sort((a, b) => b.createdAtMs - a.createdAtMs);
    } else if (sortMode === 'Hot') {
      sorted.sort(
        (a, b) =>
          b.repliesCount * 3 + b.likesCount * 2 - (a.repliesCount * 3 + a.likesCount * 2) ||
          b.createdAtMs - a.createdAtMs
      );
    } else {
      sorted.sort(
        (a, b) => b.likesCount - a.likesCount || b.createdAtMs - a.createdAtMs
      );
    }
    return sorted;
  }, [posts, selectedMediaType, selectedCategory, searchText, sortMode]);

  const filteredMembers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = members.filter((m) => {
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.bio.toLowerCase().includes(q)
      );
    });
    return list.slice(0, 12);
  }, [members, searchText]);

  const openThread = (postId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('post', postId);
    setSearchParams(next, { replace: false });
  };

  const closeThread = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('post');
    setSearchParams(next, { replace: true });
  };

  const openComposerWithDefaults = (
    presetCategory?: CommunityPostCategory,
    presetMedia?: CommunityMediaType
  ) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setStatusNotice('Please verify your email in My Profile before posting.');
      return;
    }
    if (presetCategory) {
      setPostCategory(presetCategory);
    }
    if (presetMedia) {
      setPostMediaType(presetMedia);
    } else if (selectedMediaType !== 'All') {
      setPostMediaType(selectedMediaType);
    } else {
      setPostMediaType('All');
    }
    setComposerError('');
    setComposerOpen(true);
  };

  const handleToggleFollow = async (targetUserId: string) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setStatusNotice('Please verify your email in My Profile to follow members.');
      return;
    }
    if (targetUserId === user.uid) return;
    setFollowBusyId(targetUserId);
    try {
      if (myFollowing.has(targetUserId)) {
        await unfollowUser(user.uid, targetUserId);
      } else {
        await followUser(user.uid, targetUserId);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not update follow status.');
    } finally {
      setFollowBusyId(null);
    }
  };

  const handleToggleLike = async (post: CommunityPost) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setStatusNotice('Verify your email to react to discussions.');
      return;
    }
    const currentlyLiked = likedPostIds.has(post.postId);
    setLikeBusyId(post.postId);
    setLikedPostIds((prev) => {
      const next = new Set(prev);
      if (currentlyLiked) next.delete(post.postId);
      else next.add(post.postId);
      return next;
    });
    try {
      await toggleCommunityPostLike(post.postId, user.uid, currentlyLiked);
    } catch (err) {
      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (currentlyLiked) next.add(post.postId);
        else next.delete(post.postId);
        return next;
      });
      setStatusNotice(err instanceof Error ? err.message : 'Could not update reaction.');
    } finally {
      setLikeBusyId(null);
    }
  };

  const handlePostImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComposerError('');
    try {
      const compressed = await compressPostImageFile(file);
      setPostImageUrl(compressed);
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }
    setSubmittingPost(true);
    setComposerError('');
    try {
      const displayName =
        publicProfile?.displayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Community Member';
      const newPostId = await createCommunityPost({
        userId: user.uid,
        displayName,
        avatarUrl: publicProfile?.avatarUrl || '',
        mediaType: postMediaType,
        category: postCategory,
        title: postTitle,
        body: postBody,
        spoiler: postSpoiler,
        attachedTitle,
        imageUrl: postImageUrl,
      });
      setComposerOpen(false);
      setPostMediaType('All');
      setPostTitle('');
      setPostBody('');
      setPostSpoiler(false);
      setAttachedTitle(null);
      setPostImageUrl('');
      openThread(newPostId);
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Could not publish discussion.');
    } finally {
      setSubmittingPost(false);
    }
  };

  const handleCreateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost) return;
    if (!user) {
      openAuthModal();
      return;
    }
    setSubmittingReply(true);
    setReplyError('');
    try {
      const displayName =
        publicProfile?.displayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Community Member';
      await createPostReply({
        postId: activePost.postId,
        userId: user.uid,
        displayName,
        avatarUrl: publicProfile?.avatarUrl || '',
        body: replyBody,
        spoiler: replySpoiler,
        replyTo,
      });
      setReplyBody('');
      setReplySpoiler(false);
      setReplyTo(null);
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Could not post reply.');
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleEnablePublicProfile = async () => {
    if (!user || !publicProfile) return;
    setEnablingPublic(true);
    try {
      await updatePublicProfile({
        displayName: publicProfile.displayName,
        bio: publicProfile.bio,
        avatarUrl: publicProfile.avatarUrl,
        isPublic: true,
      });
      setStatusNotice('Your profile is now public! Members can follow and message you.');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not update profile visibility.');
    } finally {
      setEnablingPublic(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-dvh flex flex-col bg-canvas text-primary">
        <Header />
        <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-4 md:px-6 py-10">
          <div className="rounded-2xl bg-surface border border-subtle p-8 text-sm text-secondary">
            Loading community forum…
          </div>
        </main>
        <SupportFooter />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh flex flex-col bg-canvas text-primary">
        <Header />
        <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 md:px-6 py-12 flex items-center justify-center">
          <div className="w-full rounded-2xl bg-surface border border-strong p-6 sm:p-8 md:p-10 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-accent/15 border border-accent/40 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-accent" />
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
                Members-Only Community
              </p>
              <h1 className="font-display text-2xl md:text-3xl font-bold text-primary">
                Sign in to view the Community Forum
              </h1>
              <p className="text-sm text-secondary max-w-lg mx-auto leading-relaxed">
                Join signed-in members on {branding.appName} to discuss Movies, TV Series, and Anime, share recommendations and episode theories, follow fans, and chat in real time.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[44px] px-6 rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast font-semibold text-sm cursor-pointer"
              >
                Sign in with Google
              </button>
              <Link
                to="/"
                className="min-h-[44px] px-5 rounded-xl bg-elevated border border-strong text-sm font-medium text-secondary hover:text-primary inline-flex items-center"
              >
                Back to Catalog
              </Link>
            </div>
          </div>
        </main>
        <SupportFooter />
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 py-3 sm:py-6 md:py-8 space-y-3 sm:space-y-5">
        {/* Top Forum Toolbar: Title, Live Search & New Discussion CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 min-w-0">
            <h1 className="font-display text-sm sm:text-lg md:text-xl font-bold text-primary whitespace-nowrap shrink-0">
              Community Forum
            </h1>
            <Link
              to="/messages"
              className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[26px] sm:min-h-[36px] px-2 sm:px-3 rounded-md sm:rounded-xl bg-surface border border-subtle hover:border-accent/60 text-[10.5px] sm:text-xs font-semibold text-secondary hover:text-primary transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
              Direct Chat
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-72 md:w-80">
              <Search className="w-3 h-3 sm:w-4 sm:h-4 text-muted absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search movies, series, anime, members…"
                aria-label="Search movies, series, anime, members"
                className="w-full h-8 sm:h-10 pl-8 sm:pl-10 pr-2.5 sm:pr-3 rounded-md sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
              />
            </div>

            <button
              type="button"
              onClick={() => openComposerWithDefaults()}
              className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[30px] sm:min-h-[40px] px-2.5 sm:px-4 rounded-md sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-[10.5px] sm:text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
              <span className="sm:hidden">New post</span>
              <span className="hidden sm:inline">New discussion</span>
            </button>
          </div>
        </div>

        {/* Hero Community Banner Card */}
        <section className="rounded-2xl bg-surface border border-subtle overflow-hidden">
          <div
            className="h-10 sm:h-14 md:h-16 w-full"
            style={{
              background:
                'linear-gradient(95deg, #291D0A 0%, #92560A 45%, #D97706 78%, #FFB020 100%)',
            }}
          />
          <div className="px-3.5 sm:px-5 md:px-6 pb-4 sm:pb-5 pt-0 flex flex-col md:flex-row md:items-end justify-between gap-3 sm:gap-4">
            <div className="flex items-start gap-3 sm:gap-4 -mt-5 sm:-mt-6">
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-[#FFB020] to-[#D97706] border-4 border-surface flex items-center justify-center shrink-0 shadow-lg">
                <MessageCircle className="w-5 h-5 sm:w-6 sm:h-6 text-[#11131A]" />
              </div>
              <div className="pt-6 sm:pt-7 space-y-1">
                <h2 className="font-display text-lg sm:text-xl md:text-2xl font-bold text-primary">
                  {branding.appName} Community
                </h2>
                <p className="text-xs md:text-sm text-secondary">
                  Spoiler tags are sacred. Discuss Movies, TV Series, and Anime, share reviews &amp; watchlists, and connect with fans.
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-muted pt-0.5 tabular-nums">
                  <span>
                    <strong className="text-primary font-semibold">{posts.length}</strong> posts
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="text-primary font-semibold">{totalReplies}</strong> replies
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="text-primary font-semibold">{members.length}</strong> members
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#95DDC2] font-semibold">
                    {postsToday} today
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => openComposerWithDefaults('Title Share')}
                className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap"
              >
                <Film className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                Share a title
              </button>
              <Link
                to="/messages"
                className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[11px] sm:text-xs font-semibold text-primary whitespace-nowrap"
              >
                <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                Messages
              </Link>
            </div>
          </div>
        </section>

        {/* Live Activity Strip from Real Firestore Posts */}
        {posts.length > 0 && (
          <div className="rounded-xl bg-surface border border-subtle px-4 py-2.5 flex items-center gap-3 overflow-x-auto no-scrollbar">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#95DDC2] shrink-0">
              <span className="w-2 h-2 rounded-full bg-[#34D399]" />
              Live
            </span>
            <div className="flex items-center gap-4 text-xs text-secondary whitespace-nowrap">
              {posts.slice(0, 5).map((p) => (
                <button
                  key={p.postId}
                  type="button"
                  onClick={() => openThread(p.postId)}
                  className="hover:text-primary transition-colors cursor-pointer truncate max-w-[280px]"
                >
                  <strong className="text-primary font-semibold">{p.authorDisplayName}</strong>{' '}
                  posted &ldquo;{p.title}&rdquo;
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Pinned Posts Showcase */}
        {pinnedPosts.length > 0 && (
          <section className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5 text-cta" />
              Pinned posts
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {pinnedPosts.map((post) => {
                const catMeta = getCommunityCategoryMeta(post.category);
                return (
                  <button
                    key={post.postId}
                    type="button"
                    onClick={() => openThread(post.postId)}
                    className="text-left rounded-2xl bg-surface border border-subtle hover:border-accent/60 p-4 space-y-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                      <span className={`px-2 py-0.5 rounded-md ${catMeta.tagBg} ${catMeta.tagText}`}>
                        {catMeta.label}
                      </span>
                      <span className="text-accent">Pinned</span>
                    </div>
                    <h3 className="font-display text-sm font-bold text-primary line-clamp-2">
                      {post.title}
                    </h3>
                    <p className="text-xs text-secondary">
                      by <span className="text-accent font-medium">{post.authorDisplayName}</span>
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Helpful Info Strips (Rules & Support + Optional Public Profile Opt-In) */}
        <div className="space-y-2">
          <div className="rounded-xl bg-surface border border-subtle px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
            <span className="inline-flex items-center gap-2">
              <Info className="w-4 h-4 text-accent shrink-0" />
              Be kind and tag spoilers before posting plot twists.
            </span>
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="text-accent font-semibold underline hover:text-accent-hover cursor-pointer"
            >
              Read the community rules
            </button>
          </div>

          {user && publicProfile && !publicProfile.isPublic && (
            <div className="rounded-xl bg-elevated/80 border border-accent/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-secondary">
                Your profile is currently <strong className="text-primary">private</strong>. Enable your public profile so members can follow and message you.
              </span>
              <button
                type="button"
                disabled={enablingPublic}
                onClick={() => void handleEnablePublicProfile()}
                className="min-h-[30px] sm:min-h-[36px] px-3 sm:px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {enablingPublic ? 'Enabling…' : 'Make my profile public'}
              </button>
            </div>
          )}
        </div>

        {statusNotice && (
          <div className="rounded-xl bg-elevated border border-strong px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-3 text-xs text-primary">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice('')}
              className="text-muted hover:text-primary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick "Start a discussion..." Composer Bar */}
        <div className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2 sm:p-3.5 flex items-center gap-1.5 sm:gap-3">
          <CosmeticAvatar
            avatarUrl={publicProfile?.avatarUrl}
            displayName={publicProfile?.displayName || user?.displayName || 'Guest'}
            avatarFrameId={publicProfile?.cosmetics?.avatarFrame}
            size="sm"
          />
          <button
            type="button"
            onClick={() => openComposerWithDefaults()}
            className="flex-1 min-w-0 min-h-[28px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-md sm:rounded-xl bg-canvas border border-subtle hover:border-accent/50 text-left text-[11px] sm:text-sm text-muted hover:text-secondary transition-colors cursor-pointer truncate"
          >
            Start a discussion — Movies, Series, Anime…
          </button>
          <button
            type="button"
            onClick={() => openComposerWithDefaults('Title Share')}
            title="Share a movie, TV series, or anime"
            className="h-7 w-7 sm:min-h-[42px] sm:min-w-[42px] flex items-center justify-center rounded-md sm:rounded-xl bg-elevated border border-subtle hover:border-accent/60 text-accent cursor-pointer shrink-0"
          >
            <Film className="w-3 h-3 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            onClick={() => openComposerWithDefaults('Edits & Clips')}
            title="Share image or edit"
            className="h-7 w-7 sm:min-h-[42px] sm:min-w-[42px] flex items-center justify-center rounded-md sm:rounded-xl bg-elevated border border-subtle hover:border-accent/60 text-secondary hover:text-primary cursor-pointer shrink-0"
          >
            <ImagePlus className="w-3 h-3 sm:w-4 sm:h-4" />
          </button>
        </div>

        {/* Category Filter Bar, Media Focus & Sort Tabs */}
        <div className="space-y-1.5 sm:space-y-3">
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('All')}
              className={`inline-flex items-center gap-1 sm:gap-2 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-full border text-[9.5px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === 'All'
                  ? 'bg-accent/20 border-accent text-primary'
                  : 'bg-surface border-subtle text-secondary hover:text-primary'
              }`}
            >
              <span>All Topics</span>
              <span className="font-mono text-[9px] sm:text-[11px] tabular-nums opacity-80">
                {categoryCounts.All || 0}
              </span>
            </button>
            {visibleCommunityCategories.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`inline-flex items-center gap-1 sm:gap-2 min-h-[24px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-full border text-[9.5px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent/20 border-accent text-primary'
                      : 'bg-surface border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                    style={{ backgroundColor: cat.dotColor }}
                  />
                  <span>{cat.label}</span>
                  <span className="font-mono text-[9px] sm:text-[11px] tabular-nums opacity-75">
                    {categoryCounts[cat.id] || 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
              {visibleMediaTypes.map((media) => (
                <button
                  key={media}
                  type="button"
                  onClick={() => setSelectedMediaType(media)}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[24px] sm:min-h-[34px] px-2 sm:px-3 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    selectedMediaType === media
                      ? 'bg-accent/15 border-accent text-accent'
                      : 'bg-surface border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  {media === 'Movies' && <Clapperboard className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />}
                  {media === 'TV Series' && <Tv className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />}
                  {media === 'Anime' && <Film className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />}
                  {media === 'AI Dramas' && <Sparkles className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />}
                  <span>{media === 'All' ? 'All Media' : media}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 sm:gap-2">
              {(['New', 'Hot', 'Top'] as SortMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSortMode(mode)}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[24px] sm:min-h-[34px] px-2 sm:px-3.5 rounded-md sm:rounded-xl border text-[10px] sm:text-xs font-semibold cursor-pointer transition-colors ${
                    sortMode === mode
                      ? 'bg-elevated border-accent/60 text-primary'
                      : 'bg-surface border-subtle text-muted hover:text-secondary'
                  }`}
                >
                  {mode === 'New' && <Sparkles className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-accent" />}
                  {mode === 'Hot' && <Flame className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-cta" />}
                  {mode === 'Top' && <TrendingUp className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 text-[#34D399]" />}
                  <span>{mode}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Two-Column Forum Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_315px] gap-4 sm:gap-6 items-start">
          {/* Feed Column */}
          <div className="space-y-3 sm:space-y-4">
            {postsLoading ? (
              <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
                Loading community discussions…
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3">
                <MessageCircle className="w-7 h-7 sm:w-8 sm:h-8 text-accent mx-auto" />
                <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                  {searchText || selectedCategory !== 'All' || selectedMediaType !== 'All'
                    ? 'No matching discussions found'
                    : 'Start the first community discussion'}
                </h2>
                <p className="text-xs text-secondary max-w-md mx-auto">
                  Share a movie review, TV series theory, anime recommendation, or talk about the latest releases.
                </p>
                <button
                  type="button"
                  onClick={() => openComposerWithDefaults()}
                  className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[34px] sm:min-h-[42px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Create a post
                </button>
              </div>
            ) : (
              filteredPosts.map((post) => {
                const catMeta = getCommunityCategoryMeta(post.category);
                const postMedium = inferPostMediaType(post);
                const author = authorMap[post.profileId];
                const cosmetics = author?.cosmetics;
                const themeBorder = getProfileThemeCommentBorder(cosmetics?.profileTheme);
                const isOwn = user?.uid === post.authorId;
                const isFollowing = myFollowing.has(post.authorId);
                const isLiked = likedPostIds.has(post.postId);
                const isNew = Date.now() - post.createdAtMs < 24 * 60 * 60 * 1000;
                const spoilerHidden = post.spoiler && !revealedSpoilers.has(post.postId);

                return (
                  <article
                    key={post.postId}
                    className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-5 space-y-2.5 sm:space-y-3.5 transition-colors hover:border-strong"
                    style={themeBorder ? { borderColor: themeBorder } : undefined}
                  >
                    {/* Author & Category Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {isNew && (
                          <span className="px-2 py-0.5 rounded-md bg-[#122922] text-[#6EE7B7] text-[10px] font-bold uppercase tracking-wider">
                            New
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${catMeta.tagBg} ${catMeta.tagText}`}
                        >
                          {catMeta.label}
                        </span>
                        {postMedium !== 'All' && (
                          <span className="px-2 py-0.5 rounded-md bg-elevated border border-strong text-[10px] font-bold uppercase tracking-wider text-secondary">
                            {postMedium}
                          </span>
                        )}
                        {post.pinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent/15 text-accent text-[10px] font-bold uppercase tracking-wider">
                            <Pin className="w-3 h-3" />
                            Pinned
                          </span>
                        )}

                        <Link
                          to={`/profile/${encodeURIComponent(post.profileId)}`}
                          className="flex items-center gap-2 min-w-0 hover:opacity-90"
                        >
                          <CosmeticAvatar
                            avatarUrl={author?.avatarUrl || post.authorAvatarUrl}
                            displayName={author?.displayName || post.authorDisplayName}
                            avatarFrameId={cosmetics?.avatarFrame}
                            size="xs"
                          />
                          <CosmeticDisplayName
                            name={author?.displayName || post.authorDisplayName}
                            nameColorId={cosmetics?.nameColor}
                            className="text-xs font-semibold truncate"
                          />
                        </Link>
                        <CosmeticBadgeChip badgeId={cosmetics?.badge} compact />
                        {cosmetics?.title && (
                          <CosmeticTitleTag titleId={cosmetics.title} className="text-[11px]" />
                        )}
                        <span className="text-[11px] text-muted tabular-nums">
                          · {formatRelativeTime(post.createdAtMs)}
                        </span>
                      </div>

                      {!isOwn && (
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={followBusyId === post.authorId}
                            onClick={() => void handleToggleFollow(post.authorId)}
                            className={`inline-flex items-center gap-1 min-h-[28px] sm:min-h-[36px] px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              isFollowing
                                ? 'bg-elevated border border-strong text-secondary hover:text-primary'
                                : 'bg-accent/15 border border-accent/40 text-accent hover:bg-accent hover:text-accent-contrast'
                            }`}
                          >
                            {isFollowing ? (
                              <>
                                <UserCheck className="w-3 h-3" />
                                Following
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3 h-3" />
                                Follow
                              </>
                            )}
                          </button>
                          <Link
                            to={`/messages?to=${encodeURIComponent(post.authorId)}`}
                            title={`Message ${author?.displayName || post.authorDisplayName}`}
                            className="h-7 w-7 sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg bg-elevated border border-subtle text-secondary hover:text-accent hover:border-accent/50 transition-colors"
                          >
                            <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          </Link>
                        </div>
                      )}
                    </div>

                    {/* Title & Body */}
                    <div className="space-y-1.5 sm:space-y-2">
                      <button
                        type="button"
                        onClick={() => openThread(post.postId)}
                        className="text-left block w-full group cursor-pointer"
                      >
                        <h3 className="font-display text-sm sm:text-base md:text-lg font-bold text-primary group-hover:text-accent transition-colors">
                          {post.title}
                        </h3>
                      </button>

                      {spoilerHidden ? (
                        <div className="rounded-xl bg-canvas border border-strong p-2.5 sm:p-3 flex items-center justify-between gap-2.5 sm:gap-3">
                          <span className="text-[11px] sm:text-xs text-[#F5C7D1] inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-cta shrink-0" />
                            Tagged as spoiler. Reveal to read body.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedSpoilers((prev) => new Set(prev).add(post.postId))
                            }
                            className="inline-flex items-center gap-1 min-h-[28px] sm:min-h-[32px] px-2.5 sm:px-3 rounded-lg bg-elevated text-[11px] sm:text-xs font-semibold text-primary cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            Reveal
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs sm:text-sm text-secondary leading-relaxed whitespace-pre-wrap line-clamp-4">
                          {post.body}
                        </p>
                      )}
                    </div>

                    {/* Optional Shared Anime / Title Attachment */}
                    {post.attachedTitleId && post.attachedTitleName && (
                      <div className="rounded-xl bg-canvas/80 border border-strong p-2.5 sm:p-3 flex items-center justify-between gap-2.5 sm:gap-3">
                        <Link
                          to={buildWatchPath({
                            titleId: post.attachedTitleId,
                            name: post.attachedTitleName,
                            year: post.attachedTitleYear,
                            category: post.attachedTitleCategory,
                          })}
                          state={{ titleIdHint: post.attachedTitleId }}
                          className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 group"
                        >
                          {post.attachedTitlePoster ? (
                            <img
                              src={post.attachedTitlePoster}
                              alt={post.attachedTitleName}
                              referrerPolicy="no-referrer"
                              className="w-10 h-14 sm:w-11 sm:h-16 rounded-lg object-cover shrink-0 bg-elevated"
                            />
                          ) : (
                            <div className="w-10 h-14 sm:w-11 sm:h-16 rounded-lg bg-elevated flex items-center justify-center shrink-0">
                              <Film className="w-4 h-4 text-accent" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                              Shared {post.attachedTitleCategory || 'Title'}
                            </p>
                            <p className="text-xs sm:text-sm font-bold text-primary group-hover:text-accent truncate">
                              {post.attachedTitleName}
                            </p>
                            {post.attachedTitleYear && (
                              <p className="text-[11px] sm:text-xs text-muted">{post.attachedTitleYear}</p>
                            )}
                          </div>
                        </Link>
                        <Link
                          to={buildWatchPath({
                            titleId: post.attachedTitleId,
                            name: post.attachedTitleName,
                            year: post.attachedTitleYear,
                            category: post.attachedTitleCategory,
                          })}
                          state={{ titleIdHint: post.attachedTitleId }}
                          className="min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold inline-flex items-center shrink-0 whitespace-nowrap"
                        >
                          Watch
                        </Link>
                      </div>
                    )}

                    {/* Optional Uploaded Post Image */}
                    {post.imageUrl && !spoilerHidden && (
                      <div className="rounded-xl overflow-hidden border border-subtle bg-canvas max-h-80 flex items-center justify-center">
                        <img
                          src={post.imageUrl}
                          alt={post.title}
                          className="max-h-80 w-auto object-contain"
                        />
                      </div>
                    )}

                    {/* Footer Actions */}
                    <div className="pt-2 border-t border-subtle/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <button
                          type="button"
                          disabled={likeBusyId === post.postId}
                          onClick={() => void handleToggleLike(post)}
                          className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg border text-[11px] sm:text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                            isLiked
                              ? 'bg-accent/20 border-accent text-accent'
                              : 'bg-elevated/70 border-subtle text-secondary hover:text-primary'
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          <span>{post.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openThread(post.postId)}
                          className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-elevated/70 border border-subtle hover:border-strong text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary tabular-nums cursor-pointer"
                        >
                          <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          <span>{post.repliesCount} replies</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1 sm:gap-1.5">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void toggleCommunityPostPin(post.postId, !post.pinned)}
                            title={post.pinned ? 'Unpin post' : 'Pin post'}
                            className={`min-h-[28px] sm:min-h-[34px] px-2 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                              post.pinned
                                ? 'bg-accent/20 border-accent text-accent'
                                : 'bg-elevated border-subtle text-secondary hover:text-primary'
                            }`}
                          >
                            <Pin className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            {post.pinned ? 'Unpin' : 'Pin'}
                          </button>
                        )}
                        {(isOwn || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => void softDeleteCommunityPost(post.postId)}
                            title="Delete post"
                            className="h-7 w-7 sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-lg bg-elevated border border-subtle text-muted hover:text-[#FFD1D9] hover:border-cta/50 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Right Sidebar: Trending + Community Members */}
          <aside className="space-y-5 lg:sticky lg:top-20">
            {/* Trending Discussions */}
            <section className="rounded-2xl bg-surface border border-subtle p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-cta" />
                  Trending
                </h2>
                <button
                  type="button"
                  onClick={() => setSortMode('Hot')}
                  className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                >
                  See hot
                </button>
              </div>

              {trendingPosts.length === 0 ? (
                <p className="text-xs text-muted py-2">
                  Trending topics will appear once fans post.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {trendingPosts.map((tp, idx) => (
                    <button
                      key={tp.postId}
                      type="button"
                      onClick={() => openThread(tp.postId)}
                      className="w-full text-left flex items-start gap-3 p-2 rounded-xl hover:bg-elevated/70 transition-colors cursor-pointer"
                    >
                      <span className="font-mono text-sm font-bold text-muted tabular-nums w-4 shrink-0 pt-0.5">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-bold text-primary line-clamp-2">
                          {tp.title}
                        </p>
                        <p className="text-[11px] text-muted tabular-nums">
                          {tp.likesCount} likes · {tp.repliesCount} replies ·{' '}
                          {formatRelativeTime(tp.createdAtMs)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Members Directory (Follow & Direct Chat) */}
            <section className="rounded-2xl bg-surface border border-subtle p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-accent" />
                  Members
                </h2>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  {members.length} public
                </span>
              </div>

              {filteredMembers.length === 0 ? (
                <p className="text-xs text-muted py-2">
                  No public members yet. Enable &ldquo;Make my profile public&rdquo; in My Profile!
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredMembers.map((m) => {
                    const isSelf = user?.uid === m.profileId;
                    const isFollowing = myFollowing.has(m.profileId);
                    return (
                      <div
                        key={m.profileId}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-elevated/60 transition-colors"
                      >
                        <Link
                          to={`/profile/${encodeURIComponent(m.profileId)}`}
                          className="flex items-center gap-2 min-w-0 flex-1"
                        >
                          <CosmeticAvatar
                            avatarUrl={m.avatarUrl}
                            displayName={m.displayName}
                            avatarFrameId={m.cosmetics?.avatarFrame}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <CosmeticDisplayName
                              name={m.displayName}
                              nameColorId={m.cosmetics?.nameColor}
                              className="text-xs font-semibold truncate block"
                            />
                            {m.cosmetics?.title && (
                              <CosmeticTitleTag
                                titleId={m.cosmetics.title}
                                className="text-[10px] block truncate"
                              />
                            )}
                          </div>
                        </Link>

                        {!isSelf && (
                          <div className="flex items-center gap-1 shrink-0">
                            <Link
                              to={`/messages?to=${encodeURIComponent(m.profileId)}`}
                              title={`Chat with ${m.displayName}`}
                              className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg bg-elevated border border-subtle text-secondary hover:text-accent"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </Link>
                            <button
                              type="button"
                              disabled={followBusyId === m.profileId}
                              onClick={() => void handleToggleFollow(m.profileId)}
                              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                isFollowing
                                  ? 'bg-elevated border border-strong text-secondary'
                                  : 'bg-accent text-accent-contrast'
                              }`}
                            >
                              {isFollowing ? 'Following' : 'Follow'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>

      {/* New Discussion Composer Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Start a discussion"
        >
          <form
            onSubmit={handleCreatePost}
            className="w-full max-w-2xl rounded-2xl bg-surface border border-strong overflow-hidden max-h-[90dvh] flex flex-col"
          >
            <div className="px-3.5 sm:px-5 py-3 sm:py-4 border-b border-subtle flex items-center justify-between gap-2.5 sm:gap-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                Start a community discussion
              </h2>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close composer"
                className="h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg bg-elevated border border-subtle text-secondary hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 sm:p-5 overflow-y-auto space-y-3.5 sm:space-y-4">
              {composerError && (
                <div className="rounded-xl bg-[#28151F] border border-cta/50 px-3.5 py-2.5 text-xs text-[#FFD1D9]">
                  {composerError}
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-secondary">Media Focus</span>
                <div className="flex flex-wrap gap-1.5">
                  {visibleMediaTypes.map((media) => (
                    <button
                      key={media}
                      type="button"
                      onClick={() => setPostMediaType(media)}
                      className={`inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                        postMediaType === media
                          ? 'bg-accent/20 border-accent text-accent'
                          : 'bg-canvas border-strong text-secondary hover:text-primary'
                      }`}
                    >
                      {media === 'All' ? 'All / Cross-Media' : media}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-secondary">Category</span>
                <div className="flex flex-wrap gap-1.5">
                  {visibleCommunityCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setPostCategory(cat.id);
                        if (cat.id === 'Movies Discussion') setPostMediaType('Movies');
                        else if (cat.id === 'TV Series Discussion') setPostMediaType('TV Series');
                        else if (cat.id === 'Anime Discussion') setPostMediaType('Anime');
                        else if (cat.id === 'AI Dramas Discussion') setPostMediaType('AI Dramas');
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[28px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                        postCategory === cat.id
                          ? 'bg-accent border-accent text-accent-contrast'
                          : 'bg-canvas border-strong text-secondary hover:text-primary'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="post-title" className="block text-xs font-semibold text-secondary">
                  Title
                </label>
                <input
                  id="post-title"
                  type="text"
                  required
                  maxLength={140}
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="e.g. Thoughts on the season finale, movie ending, or latest episode!"
                  className="w-full min-h-[38px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-canvas border border-strong text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="post-body" className="block text-xs font-semibold text-secondary">
                  Thoughts &amp; details
                </label>
                <textarea
                  id="post-body"
                  rows={4}
                  required
                  maxLength={4000}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder="Share movie reviews, TV series theories, anime recommendations, favorite moments, or questions…"
                  className="w-full rounded-xl bg-canvas border border-strong p-3 text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                />
              </div>

              {/* Attach Movie / TV Series / Anime + Upload Image */}
              <div className="space-y-2.5">
                <CatalogSharePicker
                  selected={attachedTitle}
                  onSelect={(item) => {
                    setAttachedTitle(item);
                    setPostMediaType(item.category);
                  }}
                  onClear={() => setAttachedTitle(null)}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[40px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[11px] sm:text-xs font-medium text-secondary hover:text-primary cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-accent" />
                    Attach image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePostImageUpload}
                      className="hidden"
                    />
                  </label>
                  {postImageUrl && (
                    <button
                      type="button"
                      onClick={() => setPostImageUrl('')}
                      className="min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl bg-elevated border border-strong text-[11px] sm:text-xs text-[#FFD1D9] cursor-pointer"
                    >
                      Remove image
                    </button>
                  )}
                </div>

                {postImageUrl && (
                  <img
                    src={postImageUrl}
                    alt="Attachment preview"
                    className="max-h-48 rounded-xl border border-subtle object-contain"
                  />
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={postSpoiler}
                  onChange={(e) => setPostSpoiler(e.target.checked)}
                  className="w-4 h-4 accent-accent"
                />
                Mark this post as containing spoilers
              </label>
            </div>

            <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-t border-subtle bg-canvas flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="min-h-[34px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-elevated text-[11px] sm:text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPost || !postTitle.trim() || !postBody.trim()}
                className="min-h-[34px] sm:min-h-[40px] px-4 sm:px-5 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-[11px] sm:text-xs font-bold cursor-pointer"
              >
                {submittingPost ? 'Publishing…' : 'Publish post'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Thread Detail & Replies Modal */}
      {activePost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 md:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={activePost.title}
        >
          <div className="w-full max-w-3xl rounded-2xl bg-surface border border-strong overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="px-3.5 sm:px-5 py-3 sm:py-4 border-b border-subtle flex items-center justify-between gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                  {activePost.category}
                </p>
                <h2 className="font-display text-base sm:text-lg font-bold text-primary truncate">
                  {activePost.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeThread}
                aria-label="Close discussion"
                className="h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg bg-elevated border border-subtle text-secondary hover:text-primary cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 sm:p-5 overflow-y-auto space-y-4 sm:space-y-5 flex-1">
              {/* Author Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                <Link
                  to={`/profile/${encodeURIComponent(activePost.profileId)}`}
                  className="flex items-center gap-2.5 min-w-0"
                >
                  <CosmeticAvatar
                    avatarUrl={
                      authorMap[activePost.profileId]?.avatarUrl || activePost.authorAvatarUrl
                    }
                    displayName={
                      authorMap[activePost.profileId]?.displayName || activePost.authorDisplayName
                    }
                    avatarFrameId={authorMap[activePost.profileId]?.cosmetics?.avatarFrame}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CosmeticDisplayName
                        name={
                          authorMap[activePost.profileId]?.displayName ||
                          activePost.authorDisplayName
                        }
                        nameColorId={authorMap[activePost.profileId]?.cosmetics?.nameColor}
                        className="text-xs sm:text-sm font-bold"
                      />
                      <CosmeticBadgeChip
                        badgeId={authorMap[activePost.profileId]?.cosmetics?.badge}
                        compact
                      />
                    </div>
                    <p className="text-[10.5px] sm:text-[11px] text-muted tabular-nums">
                      {new Date(activePost.createdAtMs).toLocaleString()}
                    </p>
                  </div>
                </Link>

                {user?.uid !== activePost.authorId && (
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      disabled={followBusyId === activePost.authorId}
                      onClick={() => void handleToggleFollow(activePost.authorId)}
                      className={`inline-flex items-center gap-1 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold cursor-pointer ${
                        myFollowing.has(activePost.authorId)
                          ? 'bg-elevated border border-strong text-secondary'
                          : 'bg-accent text-accent-contrast'
                      }`}
                    >
                      {myFollowing.has(activePost.authorId) ? 'Following' : 'Follow'}
                    </button>
                    <Link
                      to={`/messages?to=${encodeURIComponent(activePost.authorId)}`}
                      className="inline-flex items-center gap-1 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-lg bg-elevated border border-strong text-[11px] sm:text-xs font-semibold text-primary hover:border-accent/60"
                    >
                      <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                      Message
                    </Link>
                  </div>
                )}
              </div>

              {/* Post Body */}
              <p className="text-xs sm:text-sm text-primary leading-relaxed whitespace-pre-wrap">
                {activePost.body}
              </p>

              {/* Attached Anime */}
              {activePost.attachedTitleId && activePost.attachedTitleName && (
                <div className="rounded-xl bg-canvas border border-strong p-2.5 sm:p-3 flex items-center justify-between gap-2.5 sm:gap-3">
                  <Link
                    to={buildWatchPath({
                      titleId: activePost.attachedTitleId,
                      name: activePost.attachedTitleName,
                      year: activePost.attachedTitleYear,
                      category: activePost.attachedTitleCategory,
                    })}
                    state={{ titleIdHint: activePost.attachedTitleId }}
                    className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1"
                  >
                    {activePost.attachedTitlePoster && (
                      <img
                        src={activePost.attachedTitlePoster}
                        alt={activePost.attachedTitleName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-14 sm:w-12 sm:h-16 rounded-lg object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                        Shared {activePost.attachedTitleCategory}
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-primary truncate">
                        {activePost.attachedTitleName}
                      </p>
                      {activePost.attachedTitleYear && (
                        <p className="text-[11px] sm:text-xs text-muted">{activePost.attachedTitleYear}</p>
                      )}
                    </div>
                  </Link>
                  <Link
                    to={buildWatchPath({
                      titleId: activePost.attachedTitleId,
                      name: activePost.attachedTitleName,
                      year: activePost.attachedTitleYear,
                      category: activePost.attachedTitleCategory,
                    })}
                    state={{ titleIdHint: activePost.attachedTitleId }}
                    className="min-h-[30px] sm:min-h-[36px] px-3 sm:px-4 rounded-lg bg-accent text-accent-contrast text-[11px] sm:text-xs font-semibold inline-flex items-center shrink-0 whitespace-nowrap"
                  >
                    Watch now
                  </Link>
                </div>
              )}

              {activePost.imageUrl && (
                <img
                  src={activePost.imageUrl}
                  alt={activePost.title}
                  className="max-h-96 rounded-xl border border-subtle mx-auto object-contain"
                />
              )}

              {/* Reactions Bar */}
              <div className="flex items-center gap-2 pb-3 sm:pb-4 border-b border-subtle">
                <button
                  type="button"
                  disabled={likeBusyId === activePost.postId}
                  onClick={() => void handleToggleLike(activePost)}
                  className={`inline-flex items-center gap-1.5 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3.5 rounded-lg border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                    likedPostIds.has(activePost.postId)
                      ? 'bg-accent/20 border-accent text-accent'
                      : 'bg-elevated border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <ThumbsUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>{activePost.likesCount} Likes</span>
                </button>
                <span className="text-xs text-muted tabular-nums">
                  {replies.length} replies
                </span>
              </div>

              {/* Replies List */}
              <div className="space-y-2.5 sm:space-y-3">
                {replies.length === 0 ? (
                  <p className="text-xs text-muted py-2">
                    No replies yet. Be the first to join the conversation!
                  </p>
                ) : (
                  replies.map((r) => {
                    const repAuthor = authorMap[r.profileId];
                    const canDelete = user?.uid === r.authorId || isAdmin;
                    return (
                      <div
                        key={r.replyId}
                        className="rounded-xl bg-elevated/60 border border-subtle p-3 sm:p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/profile/${encodeURIComponent(r.profileId)}`}
                            className="flex items-center gap-2 min-w-0"
                          >
                            <CosmeticAvatar
                              avatarUrl={repAuthor?.avatarUrl || r.authorAvatarUrl}
                              displayName={repAuthor?.displayName || r.authorDisplayName}
                              avatarFrameId={repAuthor?.cosmetics?.avatarFrame}
                              size="xs"
                            />
                            <CosmeticDisplayName
                              name={repAuthor?.displayName || r.authorDisplayName}
                              nameColorId={repAuthor?.cosmetics?.nameColor}
                              className="text-xs font-bold truncate"
                            />
                            <CosmeticBadgeChip badgeId={repAuthor?.cosmetics?.badge} compact />
                            <span className="text-[11px] text-muted tabular-nums">
                              · {formatRelativeTime(r.createdAtMs)}
                            </span>
                          </Link>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setReplyTo({
                                  replyId: r.replyId,
                                  authorDisplayName:
                                    repAuthor?.displayName || r.authorDisplayName,
                                })
                              }
                              className="text-[11px] text-secondary hover:text-accent px-2 py-1 rounded cursor-pointer inline-flex items-center gap-1"
                            >
                              <Reply className="w-3 h-3" />
                              Reply
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void softDeletePostReply(activePost.postId, r.replyId)}
                                className="p-1 text-muted hover:text-[#FFD1D9] cursor-pointer"
                                title="Delete reply"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {r.replyToAuthor && (
                          <p className="text-[11px] text-accent">
                            Replying to {r.replyToAuthor}
                          </p>
                        )}
                        <p className="text-xs md:text-sm text-secondary whitespace-pre-wrap">
                          {r.body}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Reply Input Footer */}
            <form
              onSubmit={handleCreateReply}
              className="p-3 sm:p-4 border-t border-subtle bg-canvas space-y-2"
            >
              {replyError && <p className="text-xs text-[#FFD1D9]">{replyError}</p>}
              {replyTo && (
                <div className="flex items-center justify-between text-xs text-accent bg-elevated px-3 py-1.5 rounded-lg">
                  <span>Replying to {replyTo.authorDisplayName}</span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-muted hover:text-primary cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <input
                  type="text"
                  maxLength={2000}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={user ? 'Write a reply…' : 'Sign in to reply…'}
                  className="flex-1 min-w-0 min-h-[36px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-lg sm:rounded-xl bg-surface border border-strong text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={submittingReply || !replyBody.trim()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-[11px] sm:text-xs font-bold cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Reply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Community Rules Modal */}
      {rulesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Community rules"
        >
          <div className="w-full max-w-lg rounded-2xl bg-surface border border-strong p-4 sm:p-6 space-y-3.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-primary flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5 text-accent" />
                Community Rules
              </h2>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                className="h-8 w-8 sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-lg bg-elevated text-secondary hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-2 sm:space-y-2.5 text-xs md:text-sm text-secondary leading-relaxed list-disc pl-5">
              <li>Tag major plot twists, endings, and episode spoilers with the spoiler toggle.</li>
              <li>Be respectful to fellow movie, TV series, and anime fans in discussions and direct chats.</li>
              <li>Avoid spam, harassment, or sharing unsafe external links.</li>
              <li>Choose the right medium and category when sharing titles, reviews, requests, or edits.</li>
            </ul>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                className="flex-1 min-h-[36px] sm:min-h-[42px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      <SupportFooter />
    </div>
  );
}
