import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Coins,
  Film,
  Filter,
  Lock,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { CatalogSharePicker } from '../components/CatalogSharePicker';
import { Header } from '../components/Header';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticDisplayName,
} from '../components/ProfileCosmeticDisplay';
import { SupportFooter } from '../components/SupportFooter';
import { useAuth } from '../context/AuthContext';
import {
  followUser,
  formatRelativeTime,
  makeConversationId,
  markConversationRead,
  OwnerDirectMessageUser,
  sendDirectMessage,
  subscribeAllUsersForOwner,
  subscribeConversationMessages,
  subscribeMyFollowersSet,
  subscribeMyFollowingSet,
  subscribePublicCommunityMembers,
  subscribeUserConversations,
  unfollowUser,
} from '../services/communitySocial';
import { creditUserSilver, subscribeStaffDirectory } from '../services/cosmeticWallet';
import { fetchPublicProfile, fetchPublicProfilesMap } from '../services/firestoreData';
import {
  CatalogItem,
  ChatConversation,
  ChatMessage,
  PublicProfile,
  StaffDirectoryEntry,
} from '../types/anime';
import { buildWatchPath } from '../utils/watchSlug';

export function MessagesPage() {
  const { user, authReady, publicProfile, isAdmin, isSuperAdmin, isModerator, openAuthModal } =
    useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetUserId = searchParams.get('to') || '';
  const isTopupIntent = searchParams.get('topup') === '1';

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [publicMembers, setPublicMembers] = useState<PublicProfile[]>([]);
  const [ownerAllUsers, setOwnerAllUsers] = useState<OwnerDirectMessageUser[]>([]);
  const [profileMap, setProfileMap] = useState<Record<string, PublicProfile>>({});
  const [myFollowing, setMyFollowing] = useState<Set<string>>(new Set());
  const [myFollowers, setMyFollowers] = useState<Set<string>>(new Set());
  const [followsLoaded, setFollowsLoaded] = useState(false);
  const [staffEntries, setStaffEntries] = useState<StaffDirectoryEntry[]>([]);

  const [inboxTab, setInboxTab] = useState<'allUsers' | 'inbox' | 'filtered'>(() =>
    isSuperAdmin ? 'allUsers' : 'inbox'
  );
  const [inboxSearch, setInboxSearch] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftText, setDraftText] = useState('');
  const [sharedTitle, setSharedTitle] = useState<CatalogItem | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);

  const [staffTopupAmount, setStaffTopupAmount] = useState('500');
  const [staffTopupNote, setStaffTopupNote] = useState('');
  const [staffTopupBusy, setStaffTopupBusy] = useState(false);
  const [staffTopupFeedback, setStaffTopupFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [mobilePane, setMobilePane] = useState<'list' | 'chat'>(() =>
    searchParams.get('to') ? 'chat' : 'list'
  );
  const appliedPrefillRef = useRef<string>('');
  const syncedTabTargetRef = useRef<string>('');
  const defaultedOwnerTabRef = useRef<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (targetUserId && targetUserId !== user?.uid) {
      setMobilePane('chat');
    }
  }, [targetUserId, user?.uid]);

  useEffect(() => {
    if (!user?.uid) {
      setConversations([]);
      return;
    }
    return subscribeUserConversations(user.uid, setConversations);
  }, [user?.uid]);

  useEffect(() => {
    return subscribePublicCommunityMembers(setPublicMembers);
  }, []);

  useEffect(() => {
    return subscribeAllUsersForOwner(isSuperAdmin, setOwnerAllUsers);
  }, [isSuperAdmin]);

  useEffect(() => {
    if (isSuperAdmin && !defaultedOwnerTabRef.current) {
      defaultedOwnerTabRef.current = true;
      setInboxTab('allUsers');
    } else if (!isSuperAdmin && inboxTab === 'allUsers') {
      defaultedOwnerTabRef.current = false;
      setInboxTab('inbox');
    }
  }, [isSuperAdmin, inboxTab]);

  useEffect(() => {
    if (!user?.uid) {
      setMyFollowing(new Set());
      setMyFollowers(new Set());
      setFollowsLoaded(false);
      return;
    }
    let gotFollowing = false;
    let gotFollowers = false;
    const unsubFollowing = subscribeMyFollowingSet(user.uid, (next) => {
      setMyFollowing(next);
      gotFollowing = true;
      if (gotFollowers) setFollowsLoaded(true);
    });
    const unsubFollowers = subscribeMyFollowersSet(user.uid, (next) => {
      setMyFollowers(next);
      gotFollowers = true;
      if (gotFollowing) setFollowsLoaded(true);
    });
    return () => {
      unsubFollowing();
      unsubFollowers();
    };
  }, [user?.uid]);

  useEffect(() => {
    return subscribeStaffDirectory(setStaffEntries);
  }, []);

  const staffMap = useMemo(() => {
    const map: Record<string, StaffDirectoryEntry> = {};
    staffEntries.forEach((s) => {
      map[s.uid] = s;
    });
    return map;
  }, [staffEntries]);

  const ownerUserMap = useMemo(() => {
    const map: Record<string, OwnerDirectMessageUser> = {};
    ownerAllUsers.forEach((u) => {
      map[u.uid] = u;
    });
    return map;
  }, [ownerAllUsers]);

  // Resolve profiles for conversation peers + ?to= target (plus all users for Owner)
  useEffect(() => {
    const base: Record<string, PublicProfile> = {};
    ownerAllUsers.forEach((u) => {
      base[u.uid] = {
        profileId: u.uid,
        ownerId: u.uid,
        displayName: u.displayName,
        bio: '',
        avatarUrl: u.avatarUrl,
        isPublic: u.isPublic,
        isHidden: u.isHidden,
        postingSuspended: false,
        moderationNote: '',
        cosmetics: u.cosmetics,
        createdAtMs: u.createdAtMs,
        updatedAtMs: u.updatedAtMs,
      };
    });
    publicMembers.forEach((m) => {
      base[m.profileId] = m;
    });

    const peerIds = conversations
      .flatMap((c) => c.participantIds)
      .filter((id) => id && id !== user?.uid);
    if (targetUserId && targetUserId !== user?.uid) {
      peerIds.push(targetUserId);
    }
    const missing = Array.from(new Set(peerIds)).filter((id) => !base[id]);
    if (missing.length === 0) {
      setProfileMap(base);
      return;
    }

    let active = true;
    fetchPublicProfilesMap(missing).then((extra) => {
      if (!active) return;
      setProfileMap({ ...base, ...extra });
    });
    return () => {
      active = false;
    };
  }, [publicMembers, ownerAllUsers, conversations, targetUserId, user?.uid]);

  const fetchedTargetProfileRef = useRef<string>('');

  // Ensure targetUserId profile is fetched even if private/not in publicMembers yet
  useEffect(() => {
    if (!targetUserId || profileMap[targetUserId] || fetchedTargetProfileRef.current === targetUserId) {
      return;
    }
    fetchedTargetProfileRef.current = targetUserId;
    let active = true;
    fetchPublicProfile(targetUserId).then((prof) => {
      if (!active || !prof) return;
      setProfileMap((prev) => ({ ...prev, [prof.profileId]: prof }));
    });
    return () => {
      active = false;
    };
  }, [targetUserId, profileMap]);

  const isMutualWith = useMemo(
    () => (peerId: string) => Boolean(peerId && myFollowing.has(peerId) && myFollowers.has(peerId)),
    [myFollowing, myFollowers]
  );

  const isInboxPeer = useMemo(
    () => (peerId: string) => Boolean(peerId && (isMutualWith(peerId) || staffMap[peerId])),
    [isMutualWith, staffMap]
  );

  const { inboxConversations, filteredConversations, inboxUnreadCount, filteredUnreadCount } =
    useMemo(() => {
      const primary: ChatConversation[] = [];
      const filtered: ChatConversation[] = [];
      let pUnread = 0;
      let fUnread = 0;
      conversations.forEach((c) => {
        const peerId = c.participantIds.find((id) => id !== user?.uid) || '';
        const isUnread = Boolean(user?.uid && c.unreadBy.includes(user.uid));
        if (isInboxPeer(peerId)) {
          primary.push(c);
          if (isUnread) pUnread += 1;
        } else {
          filtered.push(c);
          if (isUnread) fUnread += 1;
        }
      });
      return {
        inboxConversations: primary,
        filteredConversations: filtered,
        inboxUnreadCount: pUnread,
        filteredUnreadCount: fUnread,
      };
    }, [conversations, user?.uid, isInboxPeer]);

  // Auto-switch inbox tab once when navigating to ?to= peer (non-Owner view)
  useEffect(() => {
    if (!targetUserId || !followsLoaded || isSuperAdmin) return;
    if (isInboxPeer(targetUserId)) {
      syncedTabTargetRef.current = targetUserId;
      setInboxTab('inbox');
      return;
    }
    if (syncedTabTargetRef.current === targetUserId) return;
    syncedTabTargetRef.current = targetUserId;
    if (
      conversations.some((c) => c.participantIds.includes(targetUserId)) ||
      isTopupIntent
    ) {
      setInboxTab('filtered');
    }
  }, [
    targetUserId,
    followsLoaded,
    isSuperAdmin,
    isInboxPeer,
    conversations,
    isTopupIntent,
  ]);

  const activePeerId = useMemo(() => {
    if (targetUserId && targetUserId !== user?.uid) return targetUserId;
    if (inboxTab === 'allUsers') {
      if (conversations.length > 0 && user?.uid) {
        return conversations[0].participantIds.find((id) => id !== user.uid) || '';
      }
      return '';
    }
    const pool = inboxTab === 'filtered' ? filteredConversations : inboxConversations;
    if (pool.length > 0 && user?.uid) {
      return pool[0].participantIds.find((id) => id !== user.uid) || '';
    }
    return '';
  }, [targetUserId, inboxTab, conversations, filteredConversations, inboxConversations, user?.uid]);

  const activeConversationId = useMemo(() => {
    if (!user?.uid || !activePeerId) return null;
    return makeConversationId(user.uid, activePeerId);
  }, [user?.uid, activePeerId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.conversationId === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  useEffect(() => {
    return subscribeConversationMessages(activeConversationId, user?.uid || null, setMessages);
  }, [activeConversationId, user?.uid]);

  useEffect(() => {
    if (!user?.uid || !activeConversationId || !activeConversation) return;
    if (activeConversation.unreadBy.includes(user.uid)) {
      void markConversationRead(activeConversationId, user.uid);
    }
  }, [user?.uid, activeConversationId, activeConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeConversationId]);

  const activePeer = activePeerId ? profileMap[activePeerId] || null : null;
  const activePeerStaff = activePeerId ? staffMap[activePeerId] || null : null;
  const activePeerOwner = activePeerId ? ownerUserMap[activePeerId] || null : null;

  const iFollowPeer = Boolean(activePeerId && myFollowing.has(activePeerId));
  const peerFollowsMe = Boolean(activePeerId && myFollowers.has(activePeerId));
  const isMutualFollow = iFollowPeer && peerFollowsMe;
  const isStaffThread = Boolean(isModerator || activePeerStaff);
  const canSendInThread =
    isMutualFollow || isStaffThread || !activeConversation;

  useEffect(() => {
    if (!activePeerId || !isTopupIntent) return;
    const key = `${activePeerId}:topup`;
    if (appliedPrefillRef.current === key) return;
    appliedPrefillRef.current = key;
    setDraftText((prev) =>
      prev.trim() ? prev : "Hi! I'd like to top up Silver for my account."
    );
  }, [activePeerId, isTopupIntent]);

  const selectPeer = (peerId: string) => {
    setSendError('');
    setStaffTopupFeedback(null);
    setMobilePane('chat');
    setSearchParams({ to: peerId }, { replace: false });
  };

  const handleStaffCreditSilver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isModerator || !activePeerId || activePeerId === user.uid) return;
    setStaffTopupFeedback(null);
    const amt = Math.floor(Number(staffTopupAmount));
    if (!Number.isFinite(amt) || amt < 1 || amt > 100000) {
      setStaffTopupFeedback({ type: 'err', text: 'Amount must be between 1 and 100,000.' });
      return;
    }
    setStaffTopupBusy(true);
    try {
      const targetName = activePeer?.displayName || 'Member';
      const actorName = publicProfile?.displayName || user.displayName || 'Staff';
      const cleanNote = staffTopupNote.trim() || 'Silver top-up credited via staff chat';
      const newBalance = await creditUserSilver({
        targetUserId: activePeerId,
        targetDisplayName: targetName,
        actorId: user.uid,
        actorDisplayName: actorName,
        actorRole: isAdmin ? 'owner' : 'moderator',
        amountSilver: amt,
        note: cleanNote,
      });
      setStaffTopupNote('');
      setStaffTopupFeedback({
        type: 'ok',
        text: `Credited +${amt.toLocaleString()} Silver to ${targetName} (Balance: ${newBalance.toLocaleString()}).`,
      });
    } catch (err) {
      setStaffTopupFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not credit Silver.',
      });
    } finally {
      setStaffTopupBusy(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }
    if (!activePeerId) return;
    if (!user.emailVerified) {
      setSendError('Please verify your email in My Profile before sending messages.');
      return;
    }
    if (!canSendInThread) {
      setSendError('Follow each other to continue sending direct messages.');
      return;
    }
    setSending(true);
    setSendError('');
    try {
      await sendDirectMessage({
        senderId: user.uid,
        recipientId: activePeerId,
        body: draftText,
        sharedTitle,
        allowStaffBypass: isModerator,
      });
      setDraftText('');
      setSharedTitle(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!user || !activePeerId) return;
    if (!user.emailVerified) return;
    setFollowBusy(true);
    try {
      if (myFollowing.has(activePeerId)) {
        await unfollowUser(user.uid, activePeerId);
      } else {
        await followUser(user.uid, activePeerId);
      }
    } finally {
      setFollowBusy(false);
    }
  };

  const visibleConversations = useMemo(() => {
    const source = inboxTab === 'filtered' ? filteredConversations : inboxConversations;
    const q = inboxSearch.trim().toLowerCase();
    return source.filter((c) => {
      if (!q) return true;
      const peerId = c.participantIds.find((id) => id !== user?.uid) || '';
      const peerName = profileMap[peerId]?.displayName || staffMap[peerId]?.displayName || '';
      const peerEmail = ownerUserMap[peerId]?.email || '';
      return (
        peerName.toLowerCase().includes(q) ||
        peerEmail.toLowerCase().includes(q) ||
        peerId.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [
    inboxTab,
    filteredConversations,
    inboxConversations,
    inboxSearch,
    profileMap,
    staffMap,
    ownerUserMap,
    user?.uid,
  ]);

  const ownerAllUserEntries = useMemo(() => {
    if (!isSuperAdmin) return [];
    const convByPeer = new Map<string, ChatConversation>();
    conversations.forEach((c) => {
      const peerId = c.participantIds.find((id) => id !== user?.uid) || '';
      if (peerId && !convByPeer.has(peerId)) {
        convByPeer.set(peerId, c);
      }
    });

    const q = inboxSearch.trim().toLowerCase();
    const list = ownerAllUsers
      .filter((u) => u.uid !== user?.uid)
      .map((u) => {
        const conv = convByPeer.get(u.uid) || null;
        const isUnread = Boolean(conv && user?.uid && conv.unreadBy.includes(user.uid));
        return {
          user: u,
          conv,
          isUnread,
        };
      })
      .filter(({ user: u, conv }) => {
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q) ||
          Boolean(conv?.lastMessageText.toLowerCase().includes(q))
        );
      });

    list.sort((a, b) => {
      if (a.isUnread !== b.isUnread) return a.isUnread ? -1 : 1;
      const aHasConv = Boolean(a.conv);
      const bHasConv = Boolean(b.conv);
      if (aHasConv !== bHasConv) return aHasConv ? -1 : 1;
      if (a.conv && b.conv && a.conv.lastMessageAtMs !== b.conv.lastMessageAtMs) {
        return b.conv.lastMessageAtMs - a.conv.lastMessageAtMs;
      }
      return a.user.displayName.localeCompare(b.user.displayName);
    });

    return list;
  }, [isSuperAdmin, ownerAllUsers, conversations, inboxSearch, user?.uid]);

  const ownerAllUsersUnreadCount = useMemo(
    () => ownerAllUserEntries.filter((entry) => entry.isUnread).length,
    [ownerAllUserEntries]
  );

  const suggestedMembers = useMemo(() => {
    if (inboxTab === 'allUsers') return [];
    const existingPeers = new Set(
      conversations.flatMap((c) => c.participantIds).filter((id) => id !== user?.uid)
    );
    const q = inboxSearch.trim().toLowerCase();
    const sourcePool: PublicProfile[] = isSuperAdmin
      ? ownerAllUsers.map((u) => ({
          profileId: u.uid,
          ownerId: u.uid,
          displayName: u.displayName,
          bio: '',
          avatarUrl: u.avatarUrl,
          isPublic: u.isPublic,
          isHidden: u.isHidden,
          postingSuspended: false,
          moderationNote: '',
          cosmetics: u.cosmetics,
          createdAtMs: u.createdAtMs,
          updatedAtMs: u.updatedAtMs,
        }))
      : publicMembers;

    const filtered = sourcePool
      .filter((m) => {
        if (m.profileId === user?.uid) return false;
        if (!q && existingPeers.has(m.profileId)) return false;
        if (q) {
          const email = ownerUserMap[m.profileId]?.email || '';
          const matchName = m.displayName.toLowerCase().includes(q);
          const matchEmail = isSuperAdmin && email.toLowerCase().includes(q);
          const matchUid = isSuperAdmin && m.profileId.toLowerCase().includes(q);
          if (!matchName && !matchEmail && !matchUid) return false;
        }
        if (!q && inboxTab === 'inbox' && !isSuperAdmin) {
          return isMutualWith(m.profileId);
        }
        return true;
      })
      .sort((a, b) => {
        const score = (id: string) =>
          (isMutualWith(id) ? 4 : 0) +
          (myFollowers.has(id) ? 2 : 0) +
          (myFollowing.has(id) ? 1 : 0);
        return score(b.profileId) - score(a.profileId);
      });

    return isSuperAdmin ? filtered : filtered.slice(0, 12);
  }, [
    inboxTab,
    isSuperAdmin,
    ownerAllUsers,
    ownerUserMap,
    publicMembers,
    conversations,
    inboxSearch,
    user?.uid,
    myFollowing,
    myFollowers,
    isMutualWith,
  ]);

  const followStatusLabel = (peerId: string): string => {
    const fOut = myFollowing.has(peerId);
    const fIn = myFollowers.has(peerId);
    if (fOut && fIn) return 'Following each other';
    if (fIn) return 'Follows you';
    if (fOut) return 'You follow';
    if (staffMap[peerId]) return staffMap[peerId].role === 'owner' ? 'App Owner' : 'Moderator';
    return 'Not following';
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 md:px-6 py-3 sm:py-6 space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <Link
              to="/community"
              className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl bg-surface border border-subtle text-[11px] sm:text-xs font-medium text-secondary hover:text-primary shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="sm:hidden">Forum</span>
              <span className="hidden sm:inline">Community Forum</span>
            </Link>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl md:text-2xl font-bold text-primary">
                Direct Messages
              </h1>
              <p className="text-[11px] text-muted hidden sm:block">
                {isSuperAdmin
                  ? 'Owner directory active — view and direct message any registered user across the platform.'
                  : 'Direct messaging unlocks when you follow each other. Unfollowed reach-outs appear in Filtered.'}
              </p>
            </div>
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-8 text-xs sm:text-sm text-secondary">
            Loading messages…
          </div>
        ) : !user ? (
          <div className="rounded-2xl bg-surface border border-subtle p-6 sm:p-10 text-center space-y-3 sm:space-y-4">
            <MessageSquare className="w-8 h-8 sm:w-9 sm:h-9 text-accent mx-auto" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-primary">
              Sign in to chat with community members
            </h2>
            <p className="text-xs sm:text-sm text-secondary max-w-md mx-auto">
              Send real-time direct messages, share movie, TV series, and anime recommendations, and keep up with people who follow you back.
            </p>
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[36px] sm:min-h-[44px] px-5 sm:px-6 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover text-accent-contrast text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)] gap-3 sm:gap-4 lg:min-h-[600px]">
            {/* Left Inbox & Filtered Tabs */}
            <aside
              className={`${
                mobilePane === 'chat' ? 'hidden lg:flex' : 'flex'
              } rounded-2xl bg-surface border border-subtle flex-col overflow-hidden h-[calc(100dvh-10.5rem)] min-h-[400px] max-h-[80dvh] lg:h-auto lg:max-h-[75dvh]`}
            >
              <div className="p-2.5 sm:p-3.5 border-b border-subtle space-y-1.5 sm:space-y-2.5">
                <div className="relative">
                  <Search className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-muted absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={inboxSearch}
                    onChange={(e) => setInboxSearch(e.target.value)}
                    placeholder={
                      isSuperAdmin
                        ? 'Search all users by name, email, or UID…'
                        : 'Search chats or members…'
                    }
                    className="w-full h-8 sm:h-9 pl-8 sm:pl-9 pr-3 rounded-lg sm:rounded-xl bg-canvas border border-strong text-[11px] sm:text-xs text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                  />
                </div>

                {/* Directory / Inbox / Filtered Switcher */}
                <div
                  className={`grid ${
                    isSuperAdmin ? 'grid-cols-3' : 'grid-cols-2'
                  } gap-1 p-0.5 sm:p-1 rounded-lg sm:rounded-xl bg-canvas border border-subtle`}
                >
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => setInboxTab('allUsers')}
                      className={`h-7 sm:h-8 px-1.5 sm:px-2 rounded-md sm:rounded-lg text-[10px] sm:text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        inboxTab === 'allUsers'
                          ? 'bg-elevated text-primary border border-strong'
                          : 'text-muted hover:text-secondary'
                      }`}
                    >
                      <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent shrink-0" />
                      <span className="truncate">
                        All ({ownerAllUsers.filter((u) => u.uid !== user.uid).length})
                      </span>
                      {ownerAllUsersUnreadCount > 0 && (
                        <span className="min-w-[14px] h-[14px] sm:min-w-[15px] sm:h-[15px] px-1 rounded-full bg-cta text-white font-mono text-[8.5px] sm:text-[9px] font-bold flex items-center justify-center tabular-nums">
                          {ownerAllUsersUnreadCount}
                        </span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInboxTab('inbox')}
                    className={`h-7 sm:h-8 px-1.5 sm:px-2 rounded-md sm:rounded-lg ${
                      isSuperAdmin ? 'text-[10px] sm:text-[11px]' : 'text-[11px] sm:text-xs'
                    } font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer ${
                      inboxTab === 'inbox'
                        ? 'bg-elevated text-primary border border-strong'
                        : 'text-muted hover:text-secondary'
                    }`}
                  >
                    <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent shrink-0" />
                    <span className="truncate">Inbox ({inboxConversations.length})</span>
                    {inboxUnreadCount > 0 && (
                      <span className="min-w-[14px] h-[14px] sm:min-w-[16px] sm:h-[16px] px-1 rounded-full bg-cta text-white font-mono text-[9px] sm:text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {inboxUnreadCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInboxTab('filtered')}
                    className={`h-7 sm:h-8 px-1.5 sm:px-2 rounded-md sm:rounded-lg ${
                      isSuperAdmin ? 'text-[10px] sm:text-[11px]' : 'text-[11px] sm:text-xs'
                    } font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer ${
                      inboxTab === 'filtered'
                        ? 'bg-elevated text-primary border border-strong'
                        : 'text-muted hover:text-secondary'
                    }`}
                  >
                    <Filter className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#FBBF24] shrink-0" />
                    <span className="truncate">Filtered ({filteredConversations.length})</span>
                    {filteredUnreadCount > 0 && (
                      <span className="min-w-[14px] h-[14px] sm:min-w-[16px] sm:h-[16px] px-1 rounded-full bg-[#FBBF24] text-black font-mono text-[9px] sm:text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {filteredUnreadCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
                {isSuperAdmin && inboxTab === 'allUsers' ? (
                  <div className="space-y-1">
                    <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted flex items-center justify-between">
                      <span>All Registered Users ({ownerAllUserEntries.length})</span>
                    </p>
                    {ownerAllUserEntries.length === 0 ? (
                      <p className="px-2 py-4 text-xs text-muted">
                        {inboxSearch.trim()
                          ? 'No registered users match your search.'
                          : 'No other registered user accounts found yet.'}
                      </p>
                    ) : (
                      ownerAllUserEntries.map(({ user: entry, conv, isUnread }) => {
                        const peerStaff = staffMap[entry.uid];
                        const isActive = entry.uid === activePeerId;
                        return (
                          <button
                            key={entry.uid}
                            type="button"
                            onClick={() => selectPeer(entry.uid)}
                            className={`w-full text-left flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-elevated border-accent/60'
                                : 'bg-transparent border-transparent hover:bg-elevated/60'
                            }`}
                          >
                            <CosmeticAvatar
                              avatarUrl={entry.avatarUrl || peerStaff?.avatarUrl}
                              displayName={entry.displayName || 'Member'}
                              avatarFrameId={entry.cosmetics?.avatarFrame}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <CosmeticDisplayName
                                  name={entry.displayName || 'Community Member'}
                                  nameColorId={entry.cosmetics?.nameColor}
                                  className="text-xs font-bold truncate"
                                />
                                {conv && (
                                  <span className="text-[10px] text-muted tabular-nums shrink-0">
                                    {formatRelativeTime(conv.lastMessageAtMs)}
                                  </span>
                                )}
                              </div>
                              {entry.email && (
                                <p className="text-[10px] text-secondary truncate">{entry.email}</p>
                              )}
                              <div className="flex items-center justify-between gap-2 mt-0.5">
                                <p
                                  className={`text-[11px] truncate ${
                                    isUnread ? 'text-primary font-semibold' : 'text-muted'
                                  }`}
                                >
                                  {conv
                                    ? `${conv.lastSenderId === user.uid ? 'You: ' : ''}${
                                        conv.lastMessageText || 'Say hello'
                                      }`
                                    : 'No messages yet · Click to DM'}
                                </p>
                                {isUnread && (
                                  <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 mt-1">
                                {(peerStaff || entry.canModerateCommunity) && (
                                  <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[9px] font-bold uppercase tracking-wide">
                                    {peerStaff?.role === 'owner' ? 'Admin' : 'Mod'}
                                  </span>
                                )}
                                {(!entry.isPublic || entry.isHidden) && (
                                  <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-muted text-[9px] font-semibold">
                                    Private
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <>
                    {/* Active Conversations */}
                    <div className="space-y-1">
                      <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted flex items-center justify-between">
                        <span>
                          {inboxTab === 'inbox'
                            ? `Inbox Chats (${visibleConversations.length})`
                            : `Filtered Reach-Outs (${visibleConversations.length})`}
                        </span>
                      </p>
                      {visibleConversations.length === 0 ? (
                        <div className="px-2 py-3 space-y-2">
                          <p className="text-xs text-muted">
                            {inboxTab === 'inbox'
                              ? 'No inbox chats yet. Direct chats with staff and mutual-follow chats appear here.'
                              : 'No filtered message requests right now.'}
                          </p>
                          {inboxTab === 'inbox' && filteredConversations.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setInboxTab('filtered')}
                              className="text-[11px] font-semibold text-[#FBBF24] hover:underline cursor-pointer"
                            >
                              View {filteredConversations.length} filtered reach-out
                              {filteredConversations.length === 1 ? '' : 's'} →
                            </button>
                          )}
                        </div>
                      ) : (
                        visibleConversations.map((conv) => {
                          const peerId = conv.participantIds.find((id) => id !== user.uid) || '';
                          const peer = profileMap[peerId];
                          const peerStaff = staffMap[peerId];
                          const peerOwnerInfo = ownerUserMap[peerId];
                          const isActive = peerId === activePeerId;
                          const isUnread = conv.unreadBy.includes(user.uid);
                          return (
                            <button
                              key={conv.conversationId}
                              type="button"
                              onClick={() => selectPeer(peerId)}
                              className={`w-full text-left flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-elevated border-accent/60'
                                  : 'bg-transparent border-transparent hover:bg-elevated/60'
                              }`}
                            >
                              <CosmeticAvatar
                                avatarUrl={peer?.avatarUrl || peerStaff?.avatarUrl}
                                displayName={peer?.displayName || peerStaff?.displayName || 'Member'}
                                avatarFrameId={peer?.cosmetics?.avatarFrame}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <CosmeticDisplayName
                                    name={
                                      peer?.displayName ||
                                      peerStaff?.displayName ||
                                      'Community Member'
                                    }
                                    nameColorId={peer?.cosmetics?.nameColor}
                                    className="text-xs font-bold truncate"
                                  />
                                  <span className="text-[10px] text-muted tabular-nums shrink-0">
                                    {formatRelativeTime(conv.lastMessageAtMs)}
                                  </span>
                                </div>
                                {isSuperAdmin && peerOwnerInfo?.email && (
                                  <p className="text-[10px] text-secondary truncate">
                                    {peerOwnerInfo.email}
                                  </p>
                                )}
                                <div className="flex items-center justify-between gap-2">
                                  <p
                                    className={`text-[11px] truncate ${
                                      isUnread ? 'text-primary font-semibold' : 'text-muted'
                                    }`}
                                  >
                                    {conv.lastSenderId === user.uid ? 'You: ' : ''}
                                    {conv.lastMessageText || 'Say hello'}
                                  </p>
                                  {isUnread && (
                                    <span
                                      className={`w-2 h-2 rounded-full shrink-0 ${
                                        inboxTab === 'filtered' ? 'bg-[#FBBF24]' : 'bg-accent'
                                      }`}
                                    />
                                  )}
                                </div>
                                {(peerStaff || inboxTab === 'filtered') && (
                                  <p
                                    className={`text-[10px] mt-0.5 truncate ${
                                      peerStaff ? 'text-accent font-semibold' : 'text-muted'
                                    }`}
                                  >
                                    {peerStaff
                                      ? peerStaff.role === 'owner'
                                        ? 'App Owner'
                                        : 'Moderator · Support'
                                      : followStatusLabel(peerId)}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>

                    {/* Suggested Members */}
                    {suggestedMembers.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-subtle">
                        <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted flex items-center gap-1">
                          <Users className="w-3 h-3 text-accent" />
                          {inboxSearch.trim()
                            ? 'Matching Members'
                            : isSuperAdmin
                            ? `All Users (${suggestedMembers.length})`
                            : inboxTab === 'inbox'
                            ? 'Mutual Follows'
                            : 'Reach Out to Members'}
                        </p>
                        {suggestedMembers.map((member) => {
                          const mutual = isMutualWith(member.profileId);
                          const status = followStatusLabel(member.profileId);
                          const ownerInfo = ownerUserMap[member.profileId];
                          return (
                            <button
                              key={member.profileId}
                              type="button"
                              onClick={() => selectPeer(member.profileId)}
                              className={`w-full text-left flex items-center justify-between gap-2 p-2 rounded-xl transition-colors cursor-pointer ${
                                member.profileId === activePeerId
                                  ? 'bg-elevated border border-accent/60'
                                  : 'hover:bg-elevated/60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <CosmeticAvatar
                                  avatarUrl={member.avatarUrl}
                                  displayName={member.displayName}
                                  avatarFrameId={member.cosmetics?.avatarFrame}
                                  size="xs"
                                />
                                <div className="min-w-0">
                                  <CosmeticDisplayName
                                    name={member.displayName}
                                    nameColorId={member.cosmetics?.nameColor}
                                    className="text-xs font-semibold truncate block"
                                  />
                                  <span
                                    className={`text-[10px] block truncate ${
                                      mutual ? 'text-[#95DDC2]' : 'text-muted'
                                    }`}
                                  >
                                    {isSuperAdmin && ownerInfo?.email
                                      ? `${ownerInfo.email} · ${status}`
                                      : status}
                                  </span>
                                </div>
                              </div>
                              <MessageSquare className="w-3.5 h-3.5 text-muted shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>

            {/* Right Active Chat Stream */}
            <section
              className={`${
                mobilePane === 'list' ? 'hidden lg:flex' : 'flex'
              } rounded-2xl bg-surface border border-subtle flex-col overflow-hidden h-[calc(100dvh-10.5rem)] min-h-[400px] max-h-[80dvh] lg:h-auto lg:min-h-[520px] lg:max-h-[75dvh]`}
            >
              {!activePeerId ? (
                <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-8 text-center space-y-3">
                  <MessageSquare className="w-8 h-8 sm:w-9 sm:h-9 text-accent" />
                  <h2 className="font-display text-base sm:text-lg font-bold text-primary">
                    {inboxTab === 'allUsers'
                      ? 'Select any user to open direct messages'
                      : inboxTab === 'filtered'
                      ? 'Select a filtered message request'
                      : 'Select a mutual follow to start chatting'}
                  </h2>
                  <p className="text-xs text-secondary max-w-sm">
                    {inboxTab === 'allUsers'
                      ? 'Choose any registered user from the All Users directory on the left to view conversation history or start a direct message.'
                      : inboxTab === 'filtered'
                      ? 'Messages from users you do not follow each other with appear here until you both follow each other.'
                      : 'You can direct message freely once you and another member follow each other. Visit the '}
                    {inboxTab === 'inbox' && (
                      <>
                        <Link to="/community" className="text-accent underline">
                          Community Forum
                        </Link>{' '}
                        to connect with members.
                      </>
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMobilePane('list')}
                    className="lg:hidden min-h-[34px] px-3.5 rounded-lg bg-elevated border border-strong text-[11px] font-semibold text-primary cursor-pointer"
                  >
                    Browse Chats
                  </button>
                </div>
              ) : (
                <>
                  {/* Conversation Header */}
                  <div className="px-3 sm:px-5 py-2.5 sm:py-3.5 border-b border-subtle flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setMobilePane('list')}
                        aria-label="Back to conversations list"
                        className="lg:hidden h-8 w-8 flex items-center justify-center rounded-lg bg-elevated border border-strong text-secondary hover:text-primary shrink-0 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <Link
                        to={`/profile/${encodeURIComponent(activePeerId)}`}
                        className="flex items-center gap-2.5 sm:gap-3 min-w-0 hover:opacity-90"
                      >
                      <CosmeticAvatar
                        avatarUrl={activePeer?.avatarUrl || activePeerStaff?.avatarUrl}
                        displayName={
                          activePeer?.displayName || activePeerStaff?.displayName || 'Member'
                        }
                        avatarFrameId={activePeer?.cosmetics?.avatarFrame}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <CosmeticDisplayName
                            name={
                              activePeer?.displayName ||
                              activePeerStaff?.displayName ||
                              activePeerOwner?.displayName ||
                              'Community Member'
                            }
                            nameColorId={activePeer?.cosmetics?.nameColor}
                            className="text-sm font-bold truncate"
                          />
                          <CosmeticBadgeChip badgeId={activePeer?.cosmetics?.badge} compact />
                          {activePeerStaff && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-accent">
                              <ShieldCheck className="w-3 h-3" />
                              {activePeerStaff.role === 'owner' ? 'Owner' : 'Mod'}
                            </span>
                          )}
                          {isSuperAdmin && activePeerOwner && (!activePeerOwner.isPublic || activePeerOwner.isHidden) && (
                            <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-muted text-[10px] font-semibold">
                              Private Profile
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted truncate">
                          {isSuperAdmin && activePeerOwner
                            ? [
                                activePeerOwner.email || `UID: ${activePeerId}`,
                                isMutualFollow
                                  ? 'Following each other'
                                  : peerFollowsMe
                                    ? 'Follows you'
                                    : iFollowPeer
                                      ? 'You follow them'
                                      : 'Not following',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : activePeerStaff
                              ? activePeerStaff.role === 'owner'
                                ? 'App Owner · Direct Support'
                                : 'Platform Moderator · Support Chat'
                              : isMutualFollow
                                ? 'Following each other · Direct Messages unlocked'
                                : peerFollowsMe
                                  ? 'Follows you · Follow back to move to Inbox'
                                  : iFollowPeer
                                    ? 'You follow them · Waiting for follow back'
                                    : 'Not following each other · Filtered reach-out'}
                        </p>
                      </div>
                    </Link>
                    </div>

                    <button
                      type="button"
                      disabled={followBusy}
                      onClick={() => void handleToggleFollow()}
                      className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[30px] sm:min-h-[36px] px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        iFollowPeer
                          ? 'bg-elevated border border-strong text-secondary hover:text-primary'
                          : 'bg-accent hover:bg-accent-hover text-accent-contrast'
                      }`}
                    >
                      {iFollowPeer ? (
                        <>
                          <UserCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          {peerFollowsMe ? 'Follow Back' : 'Follow'}
                        </>
                      )}
                    </button>
                  </div>

                  {/* Filtered / Mutual-Follow Notice Banner */}
                  {!isMutualFollow && !isStaffThread && (
                    <div className="px-3 sm:px-4 py-2 sm:py-2.5 border-b border-subtle bg-[#1F1A12] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <Filter className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="text-[11px] sm:text-xs font-semibold text-[#FDE68A]">
                            {!activeConversation
                              ? 'Filtered Reach-Out Mode'
                              : activeConversation.lastSenderId === user.uid
                              ? 'Filtered Request Sent'
                              : 'Filtered Message Request'}
                          </p>
                          <p className="text-[10.5px] sm:text-[11px] text-secondary leading-relaxed">
                            {!activeConversation
                              ? `Direct messages require following each other. Sending a message now delivers one Filtered Request to ${
                                  activePeer?.displayName || 'this member'
                                } until you both follow each other.`
                              : activeConversation.lastSenderId === user.uid
                              ? `Your reach-out is in ${
                                  activePeer?.displayName || 'this member'
                                }'s Filtered folder. Direct messaging unlocks once you both follow each other.`
                              : `${
                                  activePeer?.displayName || 'This member'
                                } reached out, and you aren't following each other yet. Follow each other to move this chat to your Inbox and reply directly.`}
                          </p>
                        </div>
                      </div>

                      {!iFollowPeer && (
                        <button
                          type="button"
                          disabled={followBusy}
                          onClick={() => void handleToggleFollow()}
                          className="min-h-[28px] sm:min-h-[32px] px-2.5 sm:px-3 inline-flex items-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          {peerFollowsMe ? 'Follow Back' : 'Follow'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Staff Inline Silver Top-Up Bar */}
                  {isModerator && activePeerId !== user.uid && (
                    <form
                      onSubmit={handleStaffCreditSilver}
                      className="px-4 py-2.5 border-b border-subtle bg-canvas/80 flex flex-wrap items-center gap-2"
                    >
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#CBD5E1] shrink-0">
                        <Coins className="w-3.5 h-3.5" />
                        Staff Top-Up:
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={staffTopupAmount}
                        onChange={(e) => setStaffTopupAmount(e.target.value)}
                        className="w-24 h-8 px-2.5 rounded-lg bg-surface border border-strong text-xs font-mono text-primary"
                        placeholder="Silver"
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={staffTopupNote}
                        onChange={(e) => setStaffTopupNote(e.target.value)}
                        placeholder="Payment note / Ref (optional)"
                        className="flex-1 min-w-[140px] h-8 px-2.5 rounded-lg bg-surface border border-strong text-xs text-primary"
                      />
                      <button
                        type="submit"
                        disabled={staffTopupBusy}
                        className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#122620] border border-[#2C6B53] hover:bg-[#19332B] text-[#95DDC2] text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Coins className="w-3 h-3" />
                        {staffTopupBusy ? 'Crediting…' : 'Credit Silver'}
                      </button>
                      {staffTopupFeedback && (
                        <span
                          className={`w-full text-[11px] font-medium ${
                            staffTopupFeedback.type === 'ok' ? 'text-[#95DDC2]' : 'text-[#FFD1D9]'
                          }`}
                        >
                          {staffTopupFeedback.text}
                        </span>
                      )}
                    </form>
                  )}

                  {/* Message Bubbles */}
                  <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3">
                    {messages.length === 0 ? (
                      <div className="py-12 text-center space-y-1.5">
                        <p className="text-sm font-semibold text-primary">
                          {isMutualFollow
                            ? `Start chatting with ${activePeer?.displayName || 'this member'}`
                            : `Reach out to ${
                                activePeer?.displayName || activePeerStaff?.displayName || 'this member'
                              }`}
                        </p>
                        <p className="text-xs text-muted max-w-sm mx-auto">
                          {isMutualFollow
                            ? "Say hi or share a movie, TV series, or anime you're currently watching."
                            : isStaffThread
                            ? 'Send a Silver top-up or Custom Plan inquiry directly to staff.'
                            : 'Send a brief intro request below. Once you follow each other, full direct chat unlocks.'}
                        </p>
                      </div>
                    ) : (
                      messages.map((msg) => {
                        const isMine = msg.senderId === user.uid;
                        return (
                          <div
                            key={msg.messageId}
                            className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 space-y-2 ${
                                isMine
                                  ? 'bg-accent text-accent-contrast rounded-br-sm'
                                  : 'bg-elevated border border-strong text-primary rounded-bl-sm'
                              }`}
                            >
                              {msg.body && (
                                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                                  {msg.body}
                                </p>
                              )}

                              {msg.sharedTitleId && msg.sharedTitleName && (
                                <Link
                                  to={buildWatchPath({
                                    titleId: msg.sharedTitleId,
                                    name: msg.sharedTitleName,
                                    category: msg.sharedTitleCategory,
                                  })}
                                  state={{ titleIdHint: msg.sharedTitleId }}
                                  className={`flex items-center gap-2.5 rounded-xl p-2 border transition-colors ${
                                    isMine
                                      ? 'bg-black/20 border-white/20 hover:bg-black/30'
                                      : 'bg-surface border-subtle hover:border-accent/60'
                                  }`}
                                >
                                  {msg.sharedTitlePoster ? (
                                    <img
                                      src={msg.sharedTitlePoster}
                                      alt={msg.sharedTitleName}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-12 rounded object-cover shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-12 rounded bg-canvas flex items-center justify-center shrink-0">
                                      <Film className="w-4 h-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                                      {msg.sharedTitleCategory || 'Title'}
                                    </p>
                                    <p className="text-xs font-bold truncate">
                                      {msg.sharedTitleName}
                                    </p>
                                  </div>
                                </Link>
                              )}

                              <p
                                className={`text-[10px] tabular-nums ${
                                  isMine ? 'text-accent-contrast/75 text-right' : 'text-muted'
                                }`}
                              >
                                {new Date(msg.createdAtMs).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Composer or Mutual-Follow Gate */}
                  {canSendInThread ? (
                    <form
                      onSubmit={handleSend}
                      className="p-2.5 sm:p-3.5 border-t border-subtle bg-canvas space-y-2 sm:space-y-2.5"
                    >
                      {sendError && (
                        <p className="text-xs text-[#FFD1D9]">{sendError}</p>
                      )}

                      <CatalogSharePicker
                        selected={sharedTitle}
                        onSelect={setSharedTitle}
                        onClear={() => setSharedTitle(null)}
                        compact
                      />

                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <input
                          type="text"
                          maxLength={2000}
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          placeholder={
                            !isMutualFollow && !isStaffThread
                              ? `Send a filtered reach-out to ${activePeer?.displayName || 'member'}…`
                              : `Message ${
                                  activePeer?.displayName || activePeerStaff?.displayName || 'member'
                                }…`
                          }
                          className="flex-1 min-w-0 min-h-[36px] sm:min-h-[44px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-surface border border-strong text-xs sm:text-sm text-primary placeholder:text-muted focus:outline-none focus:border-accent"
                        />
                        <button
                          type="submit"
                          disabled={sending || (!draftText.trim() && !sharedTitle)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[44px] px-3 sm:px-5 rounded-lg sm:rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-contrast text-[11px] sm:text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          <span className="hidden sm:inline">
                            {!isMutualFollow && !isStaffThread ? 'Request' : 'Send'}
                          </span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="p-3 sm:p-4 border-t border-subtle bg-canvas space-y-2.5 sm:space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                          <Lock className="w-3.5 h-3.5 text-[#FBBF24]" />
                          <span>Follow each other to unlock direct messaging</span>
                        </div>
                        {!iFollowPeer && (
                          <button
                            type="button"
                            disabled={followBusy}
                            onClick={() => void handleToggleFollow()}
                            className="min-h-[30px] sm:min-h-[34px] px-2.5 sm:px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-contrast text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            {peerFollowsMe
                              ? `Follow ${activePeer?.displayName || 'Member'} Back`
                              : `Follow ${activePeer?.displayName || 'Member'}`}
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div
                          className={`rounded-xl px-3 py-2 border flex items-center gap-2 ${
                            iFollowPeer
                              ? 'bg-[#122620]/60 border-[#2C6B53] text-[#95DDC2]'
                              : 'bg-surface border-subtle text-muted'
                          }`}
                        >
                          {iFollowPeer ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            You follow {activePeer?.displayName || 'this member'}
                          </span>
                        </div>
                        <div
                          className={`rounded-xl px-3 py-2 border flex items-center gap-2 ${
                            peerFollowsMe
                              ? 'bg-[#122620]/60 border-[#2C6B53] text-[#95DDC2]'
                              : 'bg-surface border-subtle text-muted'
                          }`}
                        >
                          {peerFollowsMe ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            {activePeer?.displayName || 'This member'} follows you
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </main>

      <SupportFooter />
    </div>
  );
}
