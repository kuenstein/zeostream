import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { followUser, unfollowUser } from '../services/communitySocial';
import { fetchPublicProfilesMap } from '../services/firestoreData';
import { PublicProfile } from '../types/anime';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticDisplayName,
} from './ProfileCosmeticDisplay';

export function FollowListModal({
  open,
  title,
  userIds,
  myFollowingSet,
  onClose,
}: {
  open: boolean;
  title: string;
  userIds: string[];
  myFollowingSet: Set<string>;
  onClose: () => void;
}) {
  const { user, openAuthModal } = useAuth();
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (userIds.length === 0) {
      setProfiles([]);
      return;
    }
    let active = true;
    setLoading(true);
    fetchPublicProfilesMap(userIds)
      .then((map) => {
        if (!active) return;
        const resolved = userIds
          .map((uid) => map[uid])
          .filter((p): p is PublicProfile => Boolean(p && !p.isHidden));
        setProfiles(resolved);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, userIds]);

  if (!open) return null;

  const handleToggleFollow = async (targetId: string) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!user.emailVerified) return;
    setBusyId(targetId);
    try {
      if (myFollowingSet.has(targetId)) {
        await unfollowUser(user.uid, targetId);
      } else {
        await followUser(user.uid, targetId);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-2xl bg-surface border border-strong overflow-hidden max-h-[85dvh] flex flex-col">
        <div className="px-3.5 sm:px-5 py-3 sm:py-4 border-b border-subtle flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-accent shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold text-primary truncate">
              {title}
            </h2>
            <span className="font-mono text-[11px] sm:text-xs tabular-nums text-muted shrink-0">
              ({userIds.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close list"
            className="h-8 w-8 sm:h-10 sm:w-10 flex items-center justify-center rounded-lg bg-elevated border border-subtle text-secondary hover:text-primary cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto space-y-2">
          {loading ? (
            <p className="text-xs text-muted py-6 text-center">Loading members…</p>
          ) : profiles.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">No members to display yet.</p>
          ) : (
            profiles.map((p) => {
              const isSelf = user?.uid === p.profileId;
              const isFollowing = myFollowingSet.has(p.profileId);
              return (
                <div
                  key={p.profileId}
                  className="flex items-center justify-between gap-2.5 rounded-xl bg-elevated/60 border border-subtle p-2.5 sm:p-3"
                >
                  <Link
                    to={`/profile/${encodeURIComponent(p.profileId)}`}
                    onClick={onClose}
                    className="flex items-center gap-2 min-w-0 flex-1"
                  >
                    <CosmeticAvatar
                      avatarUrl={p.avatarUrl}
                      displayName={p.displayName}
                      avatarFrameId={p.cosmetics?.avatarFrame}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <CosmeticDisplayName
                          name={p.displayName}
                          nameColorId={p.cosmetics?.nameColor}
                          className="text-xs sm:text-sm font-semibold truncate"
                        />
                        <CosmeticBadgeChip badgeId={p.cosmetics?.badge} compact />
                      </div>
                      {p.bio && (
                        <p className="text-[10px] sm:text-[11px] text-muted truncate">{p.bio}</p>
                      )}
                    </div>
                  </Link>

                  {!isSelf && (
                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                      <Link
                        to={`/messages?to=${encodeURIComponent(p.profileId)}`}
                        onClick={onClose}
                        title={`Message ${p.displayName}`}
                        className="h-7 w-7 sm:h-8 sm:w-8 flex items-center justify-center rounded-lg bg-surface border border-strong text-secondary hover:text-accent hover:border-accent/60 transition-colors"
                      >
                        <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === p.profileId}
                        onClick={() => void handleToggleFollow(p.profileId)}
                        className={`inline-flex items-center gap-1 min-h-[28px] sm:min-h-[34px] px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isFollowing
                            ? 'bg-surface border border-strong text-secondary hover:text-primary'
                            : 'bg-accent hover:bg-accent-hover text-accent-contrast'
                        }`}
                      >
                        {isFollowing ? (
                          <>
                            <UserCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            Following
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            Follow
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
