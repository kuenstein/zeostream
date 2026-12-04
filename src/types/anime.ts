export type CatalogCategory = 'Anime' | 'Movies' | 'TV Series' | 'AI Dramas';

export type DramaRegion = '' | 'kr' | 'th' | 'cn';

export type ServerKey = 'vidrift';

export interface DramaCollectionConfig {
  id: string;
  label: string;
  paginated?: boolean;
}

export interface DramaChapter {
  id: string;
  index: number;
  title: string;
  locked?: boolean;
  description?: string;
  thumbnail?: string;
  durationLabel?: string;
}

export interface DramaVideoStream {
  quality: string;
  resolution: string;
  url: string;
  proxyUrl?: string;
  format?: 'hls' | 'mp4';
  size?: number;
  fps?: number;
  duration?: number;
}

export interface DramaSubtitle {
  language: string;
  languageId?: number | string;
  label?: string;
  format: string;
  url: string;
  proxyUrl?: string;
  index?: number;
}

export interface DramaVideoPayload {
  title: string;
  episodeIndex: number;
  totalEpisodes: number;
  nextVideoId: string | null;
  prevVideoId: string | null;
  locked?: boolean;
  streams: DramaVideoStream[];
  subtitles: DramaSubtitle[];
  rawUrl?: string;
  key?: string;
}

export interface CatalogItem {
  titleId: string;
  category: CatalogCategory;
  externalId: number;
  kitsuId?: number;
  imdbId?: string;
  originRegion?: 'kr' | 'th' | 'cn';
  dramaPlatform?: string;
  dramaId?: string;
  dramaChapters?: DramaChapter[];
  firstVideo?: DramaVideoPayload;
  viewsLabel?: string;
  verifiedPlayable?: boolean;
  name: string;
  poster: string;
  backdrop: string;
  year: string;
  yearSpan?: string;
  synopsis: string;
  genres: string;
  embedBase: string;
  rating?: string;
  releaseStatus?: 'released' | 'upcoming';
  releaseDate?: string;
  releaseDateLabel?: string;
  subtype?: string;
  label?: string;
  seasons?: number;
  episodes?: number;
  trailerYoutubeId?: string;
  isYoutubeSeries?: boolean;
  youtubeChannelLabel?: string;
  seasonLabels?: Record<number, string>;
  latestEpisodeLabel?: string;
}

export interface EpisodeInventoryItem {
  season: number;
  episode: number;
  name: string;
  description?: string;
  airdate?: string;
  youtubeVideoId?: string;
  seasonLabel?: string;
  thumbnail?: string;
  durationLabel?: string;
}

export interface WatchHistoryEntry {
  titleId: string;
  ownerId: string;
  category: CatalogCategory;
  externalId: number;
  name: string;
  poster: string;
  backdrop: string;
  year: string;
  synopsis: string;
  genres: string;
  embedBase: string;
  season: number;
  episode: number;
  updatedAtMs: number;
}

export interface SavedTitleItem {
  titleId: string;
  ownerId: string;
  category: CatalogCategory;
  externalId: number;
  name: string;
  poster: string;
  backdrop: string;
  year: string;
  synopsis: string;
  genres: string;
  embedBase: string;
  createdAtMs: number;
}

export interface UserAccount {
  uid: string;
  email: string;
  publicProfileId: string;
  canReviewPlaybackReports: boolean;
  canModerateCommunity: boolean;
  isPremium?: boolean;
  canRebrandAccount?: boolean;
  adultContentEnabled?: boolean;
  vidriftDownloadEnabled?: boolean;
  rebrandExpiresAtMs?: number;
  rebrandPlanId?: string;
  lastCommunityPostAt?: number;
  lastCommunityReportAt?: number;
}

export type AdultAccessRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AdultAccessRequest {
  uid: string;
  email: string;
  displayName: string;
  confirmedAdultAge: boolean;
  reason: string;
  status: AdultAccessRequestStatus;
  reviewNote: string;
  reviewedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminRecord {
  uid: string;
  email: string;
  displayName: string;
  grantedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type CosmeticCategory =
  | 'nameColor'
  | 'avatarFrame'
  | 'profileEffect'
  | 'badge'
  | 'title'
  | 'profileTheme';

export type CosmeticRarity = 'Rare' | 'Epic' | 'Legendary';

export type CosmeticUnlockType = 'basic' | 'tenure' | 'silver' | 'owner';

export interface ProfileCosmetics {
  nameColor: string;
  avatarFrame: string;
  profileEffect: string;
  badge: string;
  title: string;
  profileTheme: string;
}

export interface ProfileCosmeticItem {
  id: string;
  category: CosmeticCategory;
  name: string;
  collection: string;
  rarity: CosmeticRarity;
  description: string;
  featuredOrder: number;
  titleLabel?: string;
  unlockType: CosmeticUnlockType;
  requiredActiveDays?: number;
  requiredWatchMinutes?: number;
  silverPrice?: number;
}

export interface CosmeticWallet {
  ownerId: string;
  bronzeBalance: number;
  silverBalance: number;
  earnedSilverBalance: number;
  goldBalance: number;
  activeMinutes: number;
  lastActivityPingAtMs: number;
  unlockedIds: string[];
  basicPicks: ProfileCosmetics;
  lastClaimedId: string;
  activeDays: number;
  lastActiveDay: string;
  lastCheckInAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SilverTransaction {
  txId: string;
  targetUserId: string;
  targetDisplayName: string;
  actorId: string;
  actorDisplayName: string;
  actorRole: 'owner' | 'moderator' | 'user';
  type: 'topup' | 'purchase' | 'adjustment' | 'package' | 'bronze_convert' | 'gold_convert' | 'zeo_convert';
  amountSilver: number;
  cosmeticId: string;
  note: string;
  createdAtMs: number;
}

export interface SilverPackage {
  id: string;
  name: string;
  silverAmount: number;
  amountPhp: number;
  badgeText?: string;
  description: string;
}

export interface SilverPackageOrder {
  orderId: string;
  userId: string;
  userEmail: string;
  payerName: string;
  packageId: string;
  packageName: string;
  silverAmount: number;
  amountPhp: number;
  method: RebrandPaymentMethod;
  referenceNumber: string;
  status: 'submitted' | 'verified' | 'rejected';
  reviewNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type PayoutMethod = 'GCash' | 'Maya' | 'Bank Transfer';

export interface GoldWithdrawalRequest {
  withdrawalId: string;
  userId: string;
  userEmail: string;
  displayName: string;
  goldAmount: number;
  amountPhp: number;
  method: PayoutMethod;
  accountName: string;
  accountNumber: string;
  status: 'pending' | 'paid' | 'rejected';
  reviewNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StaffDirectoryEntry {
  uid: string;
  displayName: string;
  avatarUrl: string;
  role: 'owner' | 'moderator';
  acceptsSilverTopup: boolean;
  updatedAtMs: number;
}

export interface PublicProfile {
  profileId: string;
  ownerId: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  isPublic: boolean;
  isHidden: boolean;
  postingSuspended: boolean;
  moderationNote: string;
  cosmetics?: ProfileCosmetics;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WatchPlaylist {
  playlistId: string;
  ownerId: string;
  name: string;
  description: string;
  archived: boolean;
  itemCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PlaylistItem {
  titleId: string;
  ownerId: string;
  category: CatalogCategory;
  externalId: number;
  name: string;
  poster: string;
  backdrop: string;
  year: string;
  genres: string;
  embedBase: string;
  addedAtMs: number;
}


export type FontPreset =
  | 'modern'
  | 'editorial'
  | 'cinematic'
  | 'geometric'
  | 'mono'
  | 'poster'
  | 'mythic'
  | 'futura'
  | 'studiopop'
  | 'novel'
  | 'arcade'
  | 'magazine';

export interface AppBrandingConfig {
  configId: 'branding';
  appName: string;
  tagline: string;
  logoMode: 'wordmark' | 'image';
  logoUrl: string;
  emblemUrl: string;
  fontPreset: FontPreset;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  accentPrimary: string;
  accentCta: string;
  borderColor: string;
  textPrimary: string;
  enabledServers: ServerKey[];
  defaultServer: ServerKey;
  serverLabels: Record<ServerKey, string>;
  heroBadgeText: string;
  showHeroCarousel: boolean;
  showSupportSection: boolean;
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementBody: string;
  footerNote: string;
  updatedBy: string;
  updatedAtMs?: number;
}

export interface CategoryVisibilityConfig {
  configId: 'categories';
  moviesEnabled: boolean;
  tvSeriesEnabled: boolean;
  animeEnabled: boolean;
  aiDramasEnabled: boolean;
  karaokeEnabled: boolean;
  adultEnabled: boolean;
  publicStreamingEnabled: boolean;
  updatedBy: string;
  updatedAtMs?: number;
}

export type WelcomeBannerTone = 'accent' | 'info' | 'warning';

export interface WelcomeBannerConfig {
  configId: 'banner';
  enabled: boolean;
  badgeText: string;
  title: string;
  subtitle: string;
  tone: WelcomeBannerTone;
  updatedBy: string;
  updatedAtMs?: number;
}

export type CustomAdPlacement =
  | 'floating_corner'
  | 'side_floating'
  | 'top_banner'
  | 'home_inline'
  | 'watch_sidebar'
  | 'footer_banner';

export type CustomAdSideSlot =
  | 'left_1'
  | 'left_2'
  | 'left_3'
  | 'right_1'
  | 'right_2'
  | 'right_3';

export type CustomAdFloatingPosition =
  | 'bottom_right'
  | 'bottom_left'
  | 'top_right'
  | CustomAdSideSlot;

export type CustomAdTargetPages = 'all' | 'home' | 'watch' | 'community' | 'karaoke';

export type CustomAdThemeTone = 'accent' | 'slate' | 'warm' | 'emerald';

export interface CustomAd {
  adId: string;
  title: string;
  sponsorLabel: string;
  body: string;
  ctaLabel: string;
  targetUrl: string;
  openInNewTab: boolean;
  imageUrl: string;
  placement: CustomAdPlacement;
  floatingPosition: CustomAdFloatingPosition;
  targetPages: CustomAdTargetPages;
  themeTone: CustomAdThemeTone;
  accentColor: string;
  dismissible: boolean;
  hideForSubscribers: boolean;
  enabled: boolean;
  priority: number;
  updatedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type AccountBrandPlanId = 'premium' | 'account' | 'account_upgrade' | '7d' | '15d' | '30d' | '3m' | '6m' | '1y';
export type GlobalBrandPlanId = '7d' | '15d' | '30d' | '3m' | '6m' | '1y' | 'custom';
export type RebrandPaymentPlanId = AccountBrandPlanId | GlobalBrandPlanId;
export type RebrandPaymentScope = 'account' | 'global';

export type RebrandPaymentMethod = 'GCash' | 'Maya' | 'Bank QR Ph' | 'Other QR Ph';

export interface RebrandPayment {
  paymentId: string;
  userId: string;
  userEmail: string;
  payerName: string;
  scope: RebrandPaymentScope;
  planId: RebrandPaymentPlanId;
  durationDays: number;
  amountPhp: number;
  method: RebrandPaymentMethod;
  referenceNumber: string;
  status: 'submitted' | 'verified' | 'revoked';
  reviewNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GlobalBrandOwnership {
  ownershipId: string;
  ownerId: string;
  ownerName: string;
  planId: GlobalBrandPlanId;
  durationDays: number;
  amountPhp: number;
  paymentId: string;
  referenceNumber: string;
  status: 'active' | 'expired' | 'revoked';
  startsAtMs: number;
  expiresAtMs: number;
  updatedAtMs: number;
}

export interface RebrandPass {
  passId: string;
  ownerId: string;
  paymentId: string;
  method: RebrandPaymentMethod;
  referenceNumber: string;
  amountPhp: number;
  unlocked: boolean;
  status: 'active' | 'revoked';
  unlockedAtMs: number;
}

export interface FollowRelation {
  followId: string;
  followerId: string;
  followingId: string;
  createdAtMs: number;
}

export type CommunityMediaType = 'All' | 'Anime' | 'Movies' | 'TV Series' | 'AI Dramas';

export type CommunityPostCategory =
  | 'General Discussion'
  | 'Movies Discussion'
  | 'TV Series Discussion'
  | 'Anime Discussion'
  | 'AI Dramas Discussion'
  | 'Title Share'
  | 'Thoughts & Reviews'
  | 'Recommendations'
  | 'Edits & Clips'
  | 'Title Request'
  | 'Anime Share'
  | 'AMVs & Edits'
  | 'Anime Request';

export interface CommunityPost {
  postId: string;
  authorId: string;
  profileId: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaType?: CommunityMediaType;
  category: CommunityPostCategory;
  title: string;
  body: string;
  spoiler: boolean;
  pinned: boolean;
  status: 'published' | 'hidden' | 'deleted';
  attachedTitleId: string;
  attachedTitleName: string;
  attachedTitleCategory: string;
  attachedTitlePoster: string;
  attachedTitleYear: string;
  imageUrl: string;
  likesCount: number;
  repliesCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CommunityReply {
  replyId: string;
  postId: string;
  authorId: string;
  profileId: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  body: string;
  spoiler: boolean;
  status: 'published' | 'hidden' | 'deleted';
  replyToId: string;
  replyToAuthor: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatConversation {
  conversationId: string;
  participantIds: string[];
  lastMessageText: string;
  lastSenderId: string;
  unreadBy: string[];
  lastMessageAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  participantIds: string[];
  senderId: string;
  body: string;
  sharedTitleId: string;
  sharedTitleName: string;
  sharedTitleCategory: string;
  sharedTitlePoster: string;
  createdAtMs: number;
}

export interface SeasonalThemeConfig {
  configId: 'seasonal';
  christmasEnabled: boolean;
  snowfallEnabled: boolean;
  countdownEnabled: boolean;
  updatedBy: string;
  updatedAtMs?: number;
}


