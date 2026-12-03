import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Edit3,
  Film,
  Lock,
  MessageCircle,
  MessageSquare,
  ThumbsUp,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { FollowListModal } from '../components/FollowListModal';
import { Header } from '../components/Header';
import { ProfileIdentityBanner } from '../components/ProfileCosmeticDisplay';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  fetchUserCommunityPosts,
  followUser,
  formatRelativeTime,
  ProfileFollowStats,
  subscribeFollowStats,
  subscribeMyFollowingSet,
  unfollowUser,
} from '../services/communitySocial';
import { fetchPublicProfile } from '../services/firestoreData';
import { CommunityPost, PublicProfile } from '../types/anime';

export function ProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { user, isSuperAdmin, openAuthModal } = useAuth();
  const { branding } = useBranding();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [followStats, setFollowStats] = useState<ProfileFollowStats>({
    followersCount: 0,
    followingCount: 0,
    followerIds: [],
    followingIds: [],
    isFollowing: false,
  });
  const [myFollowing, setMyFollowing] = useState<Set<string>>(new Set());
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState('');
  const [listModal, setListModal] = useState<'followers' | 'following' | null>(null);
  const [userPosts, setUserPosts] = useState<CommunityPost[]>([]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    fetchPublicProfile(id)
      .then(setProfile)
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!id || !user?.uid) {
      setUserPosts([]);
      return;
    }
    let active = true;
    fetchUserCommunityPosts(id).then((posts) => {
      if (active) setUserPosts(posts);
    });
    return () => {
      active = false;
    };
  }, [id, user?.uid]);

  useEffect(() => {
    if (!id) return;
    return subscribeFollowStats(id, user?.uid || null, setFollowStats);
  }, [id, user?.uid]);

  useEffect(() => {
    return subscribeMyFollowingSet(user?.uid || null, setMyFollowing);
  }, [user?.uid]);

  const isOwner = Boolean(user && id && user.uid === id);

  const handleToggleFollow = async () => {
    if (!id) return;
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setFollowError('Verify your email in My Profile to follow members.');
      return;
    }
    setFollowBusy(true);
    setFollowError('');
    try {
      if (followStats.isFollowing) {
        await unfollowUser(user.uid, id);
      } else {
        await followUser(user.uid, id);
      }
    } catch (err) {
      setFollowError(err instanceof Error ? err.message : 'Could not update follow status.');
    } finally {
      setFollowBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-secondary hover:text-primary whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            Back to {branding.appName}
          </Link>

          <Link
            to="/community"
            className="inline-flex items-center gap-1.5 min-h-[32px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-surface border border-subtle hover:border-accent/60 text-[11px] sm:text-xs font-medium text-secondary hover:text-primary whitespace-nowrap"
          >
            <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
            Community Forum
          </Link>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
            Loading community profile…
          </div>
        ) : !profile || (!isOwner && (!profile.isPublic || profile.isHidden)) ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3">
            <Lock className="w-7 h-7 sm:w-8 sm:h-8 text-muted mx-auto" />
            <h1 className="font-display text-lg sm:text-xl font-bold text-primary">
              Profile private or unavailable
            </h1>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              This user&apos;s community profile is set to private or has not been enabled yet.
            </p>
            {isOwner && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Link
                  to="/account"
                  className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[34px] sm:min-h-[44px] px-3.5 sm:px-5 rounded-lg sm:rounded-xl bg-accent text-accent-contrast text-xs sm:text-sm font-semibold whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Edit my profile
                </Link>
                <Link
                  to="/account?tab=store"
                  className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[34px] sm:min-h-[44px] px-3.5 sm:px-5 rounded-lg sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-xs sm:text-sm font-semibold text-primary whitespace-nowrap"
                >
                  <img
                    src="/assets/aistudio/zeo_logo__1__de92e77a.png"
                    alt=""
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded object-cover shrink-0"
                  />
                  {isSuperAdmin ? 'Store & Brand Plans' : 'Open Store'}
                </Link>
              </div>
            )}
          </div>
        ) : (
          <>
            {followError && (
              <div className="rounded-xl bg-[#28151F] border border-cta/50 px-3.5 sm:px-4 py-2.5 text-xs text-[#FFD1D9]">
                {followError}
              </div>
            )}

            <ProfileIdentityBanner
              displayName={profile.displayName}
              avatarUrl={profile.avatarUrl}
              subtitle="Community Member"
              bio={profile.bio}
              cosmetics={profile.cosmetics}
              statsRow={
                <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs pt-1 tabular-nums">
                  <button
                    type="button"
                    onClick={() => setListModal('followers')}
                    className="inline-flex items-center gap-1.5 text-secondary hover:text-primary cursor-pointer"
                  >
                    <strong className="font-mono text-xs sm:text-sm font-bold text-primary">
                      {followStats.followersCount}
                    </strong>
                    <span>{followStats.followersCount === 1 ? 'Follower' : 'Followers'}</span>
                  </button>
                  <span aria-hidden="true" className="text-muted">·</span>
                  <button
                    type="button"
                    onClick={() => setListModal('following')}
                    className="inline-flex items-center gap-1.5 text-secondary hover:text-primary cursor-pointer"
                  >
                    <strong className="font-mono text-xs sm:text-sm font-bold text-primary">
                      {followStats.followingCount}
                    </strong>
                    <span>Following</span>
                  </button>
                  <span aria-hidden="true" className="text-muted">·</span>
                  <span className="inline-flex items-center gap-1.5 text-secondary">
                    <strong className="font-mono text-xs sm:text-sm font-bold text-primary">
                      {userPosts.length}
                    </strong>
                    <span>{userPosts.length === 1 ? 'Post' : 'Posts'}</span>
                  </span>
                </div>
              }
              rightAction={
                isOwner ? (
                  <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                    <Link
                      to="/account?tab=store"
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-md sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-[10px] sm:text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <img
                        src="/assets/aistudio/zeo_logo__1__de92e77a.png"
                        alt=""
                        className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded object-cover shrink-0"
                      />
                      Open Store
                    </Link>
                    <Link
                      to="/account"
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-md sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[10px] sm:text-xs font-semibold text-primary whitespace-nowrap"
                    >
                      <Edit3 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
                      Edit my profile
                    </Link>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                    <button
                      type="button"
                      disabled={followBusy}
                      onClick={() => void handleToggleFollow()}
                      className={`inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-md sm:rounded-xl text-[10px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        followStats.isFollowing
                          ? 'bg-elevated border border-strong text-primary hover:border-cta/60'
                          : 'bg-accent hover:bg-accent-hover text-accent-contrast'
                      }`}
                    >
                      {followStats.isFollowing ? (
                        <>
                          <UserCheck className="w-3 h-3 sm:w-4 sm:h-4 text-accent" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3 sm:w-4 sm:h-4" />
                          Follow
                        </>
                      )}
                    </button>
                    <Link
                      to={`/messages?to=${encodeURIComponent(profile.profileId)}`}
                      title={
                        user && followStats.isFollowing && followStats.followingIds.includes(user.uid)
                          ? 'Direct message'
                          : 'Direct messages require following each other; unfollowed reach-outs are filtered'
                      }
                      className="inline-flex items-center justify-center gap-1 sm:gap-2 min-h-[26px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-md sm:rounded-xl bg-elevated border border-strong hover:border-accent/60 text-[10px] sm:text-xs font-semibold text-primary whitespace-nowrap"
                    >
                      <MessageSquare className="w-3 h-3 sm:w-4 sm:h-4 text-accent" />
                      {user && followStats.isFollowing && followStats.followingIds.includes(user.uid)
                        ? 'Message'
                        : 'Reach Out'}
                    </Link>
                  </div>
                )
              }
            />

            {/* User's Recent Community Discussions */}
            <section className="rounded-xl sm:rounded-2xl bg-surface border border-subtle p-2.5 sm:p-5 space-y-2.5 sm:space-y-4">
              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <h2 className="font-display text-xs sm:text-base font-bold text-primary">
                  Community Posts
                </h2>
                <Link
                  to="/community"
                  className="text-[10.5px] sm:text-xs font-semibold text-accent hover:underline whitespace-nowrap"
                >
                  Open Community Forum
                </Link>
              </div>

              {!user ? (
                <div className="rounded-xl bg-elevated/50 border border-subtle p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                  <p className="text-xs text-secondary">
                    Sign in to view community discussions shared by {profile.displayName}.
                  </p>
                  <button
                    type="button"
                    onClick={openAuthModal}
                    className="min-h-[30px] sm:min-h-[34px] px-3 sm:px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              ) : userPosts.length === 0 ? (
                <p className="text-xs text-muted py-2">
                  No community posts shared yet.
                </p>
              ) : (
                <div className="space-y-2.5 sm:space-y-3">
                  {userPosts.map((post) => (
                    <Link
                      key={post.postId}
                      to={`/community?post=${encodeURIComponent(post.postId)}`}
                      className="block rounded-xl bg-elevated/60 border border-subtle hover:border-accent/50 p-3 sm:p-4 space-y-1.5 sm:space-y-2 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                        <span className="font-semibold text-accent">
                          {post.category}
                          {post.mediaType && post.mediaType !== 'All' ? ` · ${post.mediaType}` : ''}
                        </span>
                        <span className="tabular-nums">{formatRelativeTime(post.createdAtMs)}</span>
                      </div>
                      <h3 className="font-display text-xs sm:text-sm font-bold text-primary">
                        {post.title}
                      </h3>
                      {post.attachedTitleName && (
                        <p className="text-xs text-secondary inline-flex items-center gap-1.5">
                          <Film className="w-3.5 h-3.5 text-accent" />
                          Shared {post.attachedTitleName}
                        </p>
                      )}
                      <div className="flex items-center gap-4 text-[11px] text-muted tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <ThumbsUp className="w-3 h-3" />
                          {post.likesCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle className="w-3 h-3" />
                          {post.repliesCount} replies
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <FollowListModal
        open={listModal !== null}
        title={listModal === 'followers' ? 'Followers' : 'Following'}
        userIds={
          listModal === 'followers' ? followStats.followerIds : followStats.followingIds
        }
        myFollowingSet={myFollowing}
        onClose={() => setListModal(null)}
      />

      <SupportFooter />
    </div>
  );
}
