import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CatalogItem,
  CommunityMediaType,
  CommunityPostCategory,
  CosmeticCategory,
  ProfileCosmetics,
} from '../types/anime';
import { fetchTrendingAnime, fetchTrendingScreenPicks } from './catalog';
import { fetchPlayableDramas } from './dramas';
import { makeId } from './firestoreData';
import { makeFollowId } from './communitySocial';
import { PROFILE_COSMETICS_CATALOG } from './profileCosmetics';

const SEED_PROFILE_PREFIX = 'seed_member_';
const SEED_POST_PREFIX = 'seed_post_';
const AUTO_SEED_DONE_KEY_PREFIX = 'zeo.owner.community_seeded.v1.';

let activeSeedPromise: Promise<SeedCommunityResult> | null = null;

// Adjusted to stay safely within Firestore security-rule batch evaluation limits
// and Spark free-tier read/write quotas across live listeners.
export const SEEDER_MIN_GENERATED_USERS = 80;
export const SEEDER_MAX_GENERATED_USERS = 160;
export const SEEDER_MIN_FOLLOWERS = 60;
export const SEEDER_MAX_FOLLOWERS = 160;

export interface SeedCommunityProgress {
  stage: 'preparing' | 'profiles' | 'follows' | 'posts' | 'clearing';
  done: number;
  total: number;
}

export interface SeedCommunityResult {
  profilesCreated: number;
  ownerFollowersAdded: number;
  followsCreated: number;
  postsCreated: number;
  skipped?: boolean;
}

export interface SeededCommunityStats {
  ownerFollowersCount: number;
  seededProfilesCount: number;
  seededPostsCount: number;
}

const ANIME_DISPLAY_NAMES = [
  'KuroKitsune',
  'AoiSakura',
  'VortexSenpai',
  'SoraCinemas',
  'RenjiVoid',
  'MikaMoonlight',
  'TatsuyaVolt',
  'HanaFrame',
  'KaitoReels',
  'YukiDrifter',
  'NatsukiArc',
  'RikuBinge',
  'AyakaPulse',
  'ShinobiCut',
  'HaruChronicle',
  'ErenLens',
  'SatsukiNova',
  'AkiraStream',
  'YoruMidnight',
  'ZenithOtaku',
  'KaguyaInk',
  'LeviArchive',
  'ChihiroDream',
  'GojoParallax',
  'MarinStyle',
  'DenjiReel',
  'MakimaVibe',
  'AsukaNeon',
  'FrierenEcho',
  'MegumiStar',
  'TojiCinema',
  'NobaraFlash',
  'ShotoFrost',
  'TengenSound',
  'YutaShadow',
  'HinataAce',
  'KanekiDusk',
  'VioletPage',
  'ArisuGrid',
  'TanjiroFlame',
];

const MEMBER_BIOS = [
  'Binge-watching seasonal anime & midnight sci-fi thrillers.',
  'Vertical AI drama addict + dark fantasy cinema curator.',
  'Always chasing sakuga fight scenes and prestige TV finales.',
  'Movies, limited series, and late-night anime marathons.',
  'Collector of opening themes, plot twists, and cozy slice-of-life.',
  'Reviewing hidden gems across Anime, Movies, TV Series & AI Dramas.',
  'Weekend watchlist never shrinks. Team subs & original audio.',
  'Tracking cliffhangers in CEO AI dramas and psychological thrillers.',
  'Frame-by-frame cinematography nerd & anime ost listener.',
  'From shonen tournaments to award-winning slow-burn dramas.',
  'Posting spoiler-free recs every week for the Zeo community.',
  'Mecha battles, mystery series, and 2AM short drama binges.',
];

interface CuratedPostTemplate {
  mediaType: Exclude<CommunityMediaType, 'All'>;
  category: CommunityPostCategory;
  title: string;
  body: string;
  spoiler?: boolean;
}

const CURATED_POST_TEMPLATES: CuratedPostTemplate[] = [
  // Anime
  {
    mediaType: 'Anime',
    category: 'Anime Discussion',
    title: 'Which 2026 anime episode had the cleanest sakuga choreography so far?',
    body: 'Rewatching the mid-season climax tonight and the impact frames still blew me away. Curious which recent episode everyone keeps replaying.',
  },
  {
    mediaType: 'Anime',
    category: 'Recommendations',
    title: 'Need a crisp 12-episode dark fantasy anime to finish in one weekend',
    body: 'Looking for tight pacing, haunting OST, and zero filler. Bonus points if the ending actually sticks the landing!',
  },
  {
    mediaType: 'Anime',
    category: 'Thoughts & Reviews',
    title: 'Why slower character-driven anime arcs hit harder than non-stop action',
    body: 'When a show spends two quiet episodes building tension before a duel, every swing carries ten times the emotional weight.',
  },
  {
    mediaType: 'Anime',
    category: 'Edits & Clips',
    title: 'That rain-soaked rooftop confrontation lighting was pure cinema',
    body: 'The color grading shift from cold cyan into deep crimson right before the OST drop gave me chills.',
  },
  {
    mediaType: 'Anime',
    category: 'Anime Discussion',
    title: 'Opening & ending themes you never skip no matter how fast you binge',
    body: 'Some intros set the mood so well they practically count as part of the episode. Drop your top three.',
  },
  {
    mediaType: 'Anime',
    category: 'Recommendations',
    title: 'Underrated mystery and time-loop anime that deserve way more hype',
    body: 'If you love connecting clues from episode 1 all the way to the finale twist, let us trade favorites in this thread.',
  },

  // TV Series
  {
    mediaType: 'TV Series',
    category: 'TV Series Discussion',
    title: 'Best prestige TV season finale you have watched this year?',
    body: 'A great finale wraps up character arcs while leaving just enough dread for next season. Which show nailed it for you?',
  },
  {
    mediaType: 'TV Series',
    category: 'Thoughts & Reviews',
    title: 'Eight-episode limited series pacing is officially my favorite format',
    body: 'No dragged-out filler episodes, movie-level cinematography every week, and a definitive conclusion in one weekend.',
  },
  {
    mediaType: 'TV Series',
    category: 'Recommendations',
    title: 'Crime & sci-fi TV series with genuinely unpredictable plot twists',
    body: 'Looking for shows where every conversation hides a clue and rewatching episode one reveals everything.',
  },
  {
    mediaType: 'TV Series',
    category: 'TV Series Discussion',
    title: 'Cold opens in thriller series that hook you inside 90 seconds',
    body: 'Nothing beats pressing play at midnight and immediately getting pulled into a tense opening sequence.',
  },
  {
    mediaType: 'TV Series',
    category: 'Thoughts & Reviews',
    title: 'Supporting antagonists who low-key stole the entire season',
    body: 'Sometimes a sharp rival or morally gray detective ends up carrying every scene they step into.',
  },
  {
    mediaType: 'TV Series',
    category: 'Recommendations',
    title: 'Comfort series you can rewatch anytime between heavy drama binges',
    body: 'Need something clever and warm after finishing three intense thrillers back to back.',
  },

  // Movies
  {
    mediaType: 'Movies',
    category: 'Movies Discussion',
    title: 'What recent 2026 movie had the best theatrical sound design & score?',
    body: 'Watched one on big speakers last night and the bass drop during the third act shook the whole room.',
  },
  {
    mediaType: 'Movies',
    category: 'Thoughts & Reviews',
    title: 'Rewatched an atmospheric sci-fi thriller and caught so many visual clues',
    body: 'Practical lighting combined with razor-sharp editing makes certain films age like fine wine.',
  },
  {
    mediaType: 'Movies',
    category: 'Recommendations',
    title: 'Top 3 late-night neo-noir or heist movies under two hours',
    body: 'Sometimes you just want a lean 105-minute thriller with slick dialogue and zero wasted scenes.',
  },
  {
    mediaType: 'Movies',
    category: 'Title Share',
    title: 'Weekend double-feature pick: action spectacle followed by a mind-bender',
    body: 'Sharing my go-to movie pairing for Friday night watch parties. Drop what is in your queue tonight!',
  },
  {
    mediaType: 'Movies',
    category: 'Movies Discussion',
    title: 'Single-location suspense films prove writing beats massive budgets',
    body: 'Put five sharp characters in one room with conflicting secrets and the tension never drops for a second.',
  },
  {
    mediaType: 'Movies',
    category: 'Thoughts & Reviews',
    title: 'Which movie ending left you staring at the credits in silence?',
    body: 'No spoilers in the title — just tag if you mention exact scenes so everyone can explore safely.',
    spoiler: true,
  },

  // AI Dramas
  {
    mediaType: 'AI Dramas',
    category: 'AI Dramas Discussion',
    title: 'Why are these short AI Dramas so addictive at 1 AM?',
    body: 'Every episode ends on a savage betrayal or secret-identity reveal and suddenly I have cleared 40 chapters in one sitting.',
  },
  {
    mediaType: 'AI Dramas',
    category: 'Recommendations',
    title: 'Best secret-billionaire & rebirth AI Dramas currently trending',
    body: 'Love the fast-paced payback arcs where everyone underestimates the lead until the VIP reveal hits.',
  },
  {
    mediaType: 'AI Dramas',
    category: 'Thoughts & Reviews',
    title: 'Vertical drama pacing hits completely different when every minute counts',
    body: 'Zero slow buildup — straight into courtroom twists, contract marriages, and dramatic slow-motion entrances.',
  },
  {
    mediaType: 'AI Dramas',
    category: 'AI Dramas Discussion',
    title: 'Which AI Drama revenge arc gave the most satisfying comeback?',
    body: 'Nothing tops watching the scheming rivals realize they messed with the true heir all along.',
  },
  {
    mediaType: 'AI Dramas',
    category: 'Recommendations',
    title: 'Looking for historical fantasy & cyberpunk short AI Dramas with clean subs',
    body: 'Recently finished the trending modern romance picks and want something with wilder lore and visual effects.',
  },
  {
    mediaType: 'AI Dramas',
    category: 'Thoughts & Reviews',
    title: 'Shoutout to the dual-identity tropes in AI Dramas — never gets old',
    body: 'Predictable in the best way possible, yet somehow every plot twist still hooks me onto the next episode.',
  },
];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildFallbackAnimeSvgAvatar(name: string, seedIdx: number): string {
  const palettes = [
    ['#1e1b4b', '#ec4899', '#38bdf8'],
    ['#0f172a', '#8b5cf6', '#22d3ee'],
    ['#1c1917', '#f97316', '#facc15'],
    ['#052e16', '#10b981', '#a3e635'],
    ['#2e1065', '#c084fc', '#fb7185'],
    ['#172554', '#60a5fa', '#f472b6'],
  ];
  const [bg, c1, c2] = palettes[seedIdx % palettes.length];
  const initial = (name.trim()[0] || 'A').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="160" height="160" fill="${bg}"/><circle cx="80" cy="64" r="34" fill="url(#g)" opacity="0.92"/><path d="M26 154c8-34 32-50 54-50s46 16 54 50" fill="url(#g)" opacity="0.88"/><text x="80" y="76" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="34" fill="#ffffff">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

async function fetchAnimeAvatarPool(needed: number): Promise<string[]> {
  const urls: string[] = [];

  // 1. AniList GraphQL top favorite anime character portraits
  try {
    const page = randomInt(1, 4);
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: `query ($page: Int) {
            Page(page: $page, perPage: 50) {
              characters(sort: FAVOURITES_DESC) {
                image { large medium }
              }
            }
          }`,
          variables: { page },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            Page?: {
              characters?: Array<{ image?: { large?: string; medium?: string } }>;
            };
          };
        };
        const chars = json.data?.Page?.characters || [];
        for (const ch of chars) {
          const img = ch.image?.large || ch.image?.medium || '';
          if (img.startsWith('https://') && !img.includes('default.jpg')) {
            urls.push(img);
          }
        }
      }
    } finally {
      globalThis.clearTimeout(timer);
    }
  } catch {
    // Fall through to Kitsu anime cover pool
  }

  // 2. Supplement via Kitsu trending anime posters/avatars if needed
  if (urls.length < needed) {
    try {
      const offset = randomInt(0, 60);
      const controller = new AbortController();
      const timer = globalThis.setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(
          `https://kitsu.io/api/edge/anime?page[limit]=20&page[offset]=${offset}&sort=popularityRank`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/vnd.api+json' },
          }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            data?: Array<{
              attributes?: { posterImage?: { medium?: string; small?: string; large?: string } };
            }>;
          };
          for (const item of json.data || []) {
            const img =
              item.attributes?.posterImage?.medium ||
              item.attributes?.posterImage?.small ||
              item.attributes?.posterImage?.large ||
              '';
            if (img.startsWith('https://')) {
              urls.push(img);
            }
          }
        }
      } finally {
        globalThis.clearTimeout(timer);
      }
    } catch {
      // Fallback handled per member
    }
  }

  return shuffleArray(Array.from(new Set(urls)));
}

function buildCosmeticPools() {
  const nonOwner = PROFILE_COSMETICS_CATALOG.filter((item) => item.unlockType !== 'owner');
  const byCategory: Record<CosmeticCategory, string[]> = {
    nameColor: [],
    avatarFrame: [],
    profileEffect: [],
    badge: [],
    title: [],
    profileTheme: [],
  };
  for (const item of nonOwner) {
    byCategory[item.category].push(item.id);
  }
  return byCategory;
}

const COSMETIC_POOLS = buildCosmeticPools();

function pickRandomItem(pool: string[]): string {
  if (pool.length === 0) return '';
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickRandomFollowerCosmetics(): ProfileCosmetics {
  return {
    nameColor: pickRandomItem(COSMETIC_POOLS.nameColor),
    avatarFrame: pickRandomItem(COSMETIC_POOLS.avatarFrame),
    profileEffect: Math.random() < 0.85 ? pickRandomItem(COSMETIC_POOLS.profileEffect) : '',
    badge: Math.random() < 0.85 ? pickRandomItem(COSMETIC_POOLS.badge) : '',
    title: Math.random() < 0.85 ? pickRandomItem(COSMETIC_POOLS.title) : '',
    profileTheme: Math.random() < 0.9 ? pickRandomItem(COSMETIC_POOLS.profileTheme) : '',
  };
}

async function fetchCatalogTitlesPool(): Promise<
  Record<Exclude<CommunityMediaType, 'All'>, CatalogItem[]>
> {
  const pool: Record<Exclude<CommunityMediaType, 'All'>, CatalogItem[]> = {
    Anime: [],
    'TV Series': [],
    Movies: [],
    'AI Dramas': [],
  };

  const withTimeout = async <T>(promise: Promise<T>, ms = 5500): Promise<T | null> => {
    try {
      return await Promise.race([
        promise,
        new Promise<null>((resolve) => globalThis.setTimeout(() => resolve(null), ms)),
      ]);
    } catch {
      return null;
    }
  };

  const [animeRes, seriesRes, moviesRes, dramasRes] = await Promise.all([
    withTimeout(fetchTrendingAnime()),
    withTimeout(fetchTrendingScreenPicks('series')),
    withTimeout(fetchTrendingScreenPicks('movie')),
    withTimeout(fetchPlayableDramas({ collection: 'trending', limit: 18 })),
  ]);

  if (Array.isArray(animeRes)) {
    pool.Anime = shuffleArray(animeRes.filter((it) => Boolean(it.poster))).slice(0, 18);
  }
  if (Array.isArray(seriesRes)) {
    pool['TV Series'] = shuffleArray(seriesRes.filter((it) => Boolean(it.poster))).slice(0, 18);
  }
  if (Array.isArray(moviesRes)) {
    pool.Movies = shuffleArray(moviesRes.filter((it) => Boolean(it.poster))).slice(0, 18);
  }
  if (dramasRes && Array.isArray(dramasRes.items)) {
    pool['AI Dramas'] = shuffleArray(dramasRes.items.filter((it) => Boolean(it.poster))).slice(0, 18);
  }

  return pool;
}

class BatchQueue {
  private batches: Array<{ batch: WriteBatch; count: number }> = [
    { batch: writeBatch(db), count: 0 },
  ];
  private totalOps = 0;
  private readonly maxOpsPerBatch: number;

  constructor(maxOpsPerBatch = 15) {
    this.maxOpsPerBatch = Math.max(1, Math.min(200, maxOpsPerBatch));
  }

  get size(): number {
    return this.totalOps;
  }

  private currentEntry() {
    const last = this.batches[this.batches.length - 1];
    if (last.count >= this.maxOpsPerBatch) {
      const next = { batch: writeBatch(db), count: 0 };
      this.batches.push(next);
      return next;
    }
    return last;
  }

  addSet(ref: ReturnType<typeof doc>, data: Record<string, unknown>) {
    const entry = this.currentEntry();
    entry.batch.set(ref, data);
    entry.count += 1;
    this.totalOps += 1;
  }

  addDelete(ref: ReturnType<typeof doc>) {
    const entry = this.currentEntry();
    entry.batch.delete(ref);
    entry.count += 1;
    this.totalOps += 1;
  }

  async commitAll(
    stagePath: string,
    opType: OperationType,
    onWaveDone?: (doneOps: number, totalOps: number) => void
  ) {
    if (this.totalOps === 0) return;
    let doneOps = 0;
    for (let i = 0; i < this.batches.length; i++) {
      const entry = this.batches[i];
      if (entry.count === 0) continue;
      try {
        await entry.batch.commit();
      } catch (err) {
        handleFirestoreError(err, opType, `${stagePath} (batch ${i + 1}/${this.batches.length}, ${entry.count} ops)`);
      }
      doneOps += entry.count;
      onWaveDone?.(doneOps, this.totalOps);
      if (i < this.batches.length - 1) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 35));
      }
    }
  }
}

export async function populateOwnerCommunity(options: {
  ownerUid: string;
  ownerDisplayName?: string;
  ownerAvatarUrl?: string;
  generatedUsersCount?: number;
  followerCount?: number;
  postsCount?: number;
  onProgress?: (progress: SeedCommunityProgress) => void;
}): Promise<SeedCommunityResult> {
  const {
    ownerUid,
    ownerDisplayName = 'App Owner',
    ownerAvatarUrl = '',
    postsCount = 12,
    onProgress,
  } = options;

  if (!ownerUid) throw new Error('Missing App Owner user ID.');

  onProgress?.({ stage: 'preparing', done: 0, total: 1 });

  const targetOwnerFollowers =
    typeof options.followerCount === 'number'
      ? Math.max(0, Math.floor(options.followerCount))
      : randomInt(SEEDER_MIN_FOLLOWERS, SEEDER_MAX_FOLLOWERS);

  const rolledGeneratedUsers =
    typeof options.generatedUsersCount === 'number'
      ? Math.max(1, Math.floor(options.generatedUsersCount))
      : randomInt(SEEDER_MIN_GENERATED_USERS, SEEDER_MAX_GENERATED_USERS);

  // 1. Ensure App Owner public profile exists so follows targeting owner pass security rules
  const ownerProfileRef = doc(db, 'publicProfiles', ownerUid);
  let ownerSnap;
  try {
    ownerSnap = await getDoc(ownerProfileRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `publicProfiles/${ownerUid}`);
  }
  if (!ownerSnap.exists()) {
    await ownerProfileFallbackCreate(ownerUid, ownerDisplayName, ownerAvatarUrl);
  }

  // 2. Fetch existing seeded/public profiles + existing owner followers + avatars + catalog titles in parallel
  const [existingPublicSnap, existingOwnerFollowsSnap, avatarPool, titlePool] = await Promise.all([
    getDocs(
      query(
        collection(db, 'publicProfiles'),
        where('isPublic', '==', true),
        where('isHidden', '==', false)
      )
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')),
    getDocs(query(collection(db, 'follows'), where('followingId', '==', ownerUid))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'follows')
    ),
    fetchAnimeAvatarPool(80),
    fetchCatalogTitlesPool(),
  ]);

  const existingPeerIds = existingPublicSnap.docs
    .map((d) => d.id)
    .filter((id) => id !== ownerUid);
  const alreadyFollowingOwner = new Set(
    existingOwnerFollowsSnap.docs.map((d) => String(d.data().followerId || '')).filter(Boolean)
  );
  const existingNonFollowingPeers = existingPeerIds.filter((id) => !alreadyFollowingOwner.has(id));

  // Keep generated users within 80-160 while ensuring enough new accounts exist for the rolled follower count
  const generatedUsersCount =
    typeof options.generatedUsersCount === 'number'
      ? rolledGeneratedUsers
      : Math.min(SEEDER_MAX_GENERATED_USERS, Math.max(rolledGeneratedUsers, targetOwnerFollowers));

  // 3. Create generated user profiles in small batches (10/batch) to stay well under Firestore rule expression limits
  const profileQueue = new BatchQueue(10);
  const shuffledNames = shuffleArray(ANIME_DISPLAY_NAMES);
  const usedDisplayNames = new Set<string>();
  const createdMembers: Array<{
    profileId: string;
    displayName: string;
    avatarUrl: string;
  }> = [];

  for (let i = 0; i < generatedUsersCount; i++) {
    const profileId = makeId(SEED_PROFILE_PREFIX.replace(/_$/, ''));
    const baseName = shuffledNames[i % shuffledNames.length];
    let displayName =
      i < shuffledNames.length && existingPeerIds.length === 0
        ? baseName
        : `${baseName.slice(0, 29)}_${randomInt(100, 9999)}`;
    if (usedDisplayNames.has(displayName)) {
      displayName = `${baseName.slice(0, 27)}_${i + 100}`;
    }
    usedDisplayNames.add(displayName);

    const avatarUrl =
      avatarPool.length > 0
        ? avatarPool[i % avatarPool.length]
        : buildFallbackAnimeSvgAvatar(displayName, i);
    const bio = MEMBER_BIOS[i % MEMBER_BIOS.length];
    const cosmetics = pickRandomFollowerCosmetics();

    profileQueue.addSet(doc(db, 'publicProfiles', profileId), {
      profileId,
      ownerId: profileId,
      displayName: displayName.slice(0, 40),
      bio: bio.slice(0, 300),
      avatarUrl: String(avatarUrl || '').slice(0, 100000),
      isPublic: true,
      isHidden: false,
      postingSuspended: false,
      moderationNote: '',
      cosmetics,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    createdMembers.push({ profileId, displayName: displayName.slice(0, 40), avatarUrl });
  }

  onProgress?.({ stage: 'profiles', done: 0, total: profileQueue.size });
  await profileQueue.commitAll('publicProfiles', OperationType.CREATE, (done, total) => {
    onProgress?.({ stage: 'profiles', done, total });
  });

  // 4. Pick 60-160 random followers from the generated users (plus non-following peers only if needed)
  const followQueue = new BatchQueue(20);
  const shuffledCreated = shuffleArray(createdMembers);
  const newFollowersFromCreated = shuffledCreated.slice(
    0,
    Math.min(targetOwnerFollowers, shuffledCreated.length)
  );
  const remainingNeeded = Math.max(0, targetOwnerFollowers - newFollowersFromCreated.length);
  const extraPeerFollowerIds =
    remainingNeeded > 0 ? shuffleArray(existingNonFollowingPeers).slice(0, remainingNeeded) : [];

  const ownerFollowerIds = [
    ...newFollowersFromCreated.map((m) => m.profileId),
    ...extraPeerFollowerIds,
  ];

  const seenFollowIds = new Set<string>();
  let followsCreated = 0;
  let ownerFollowersAdded = 0;

  for (const followerId of ownerFollowerIds) {
    const ownerFollowId = makeFollowId(followerId, ownerUid);
    if (seenFollowIds.has(ownerFollowId)) continue;
    seenFollowIds.add(ownerFollowId);
    followQueue.addSet(doc(db, 'follows', ownerFollowId), {
      followId: ownerFollowId,
      followerId,
      followingId: ownerUid,
      createdAt: serverTimestamp(),
    });
    followsCreated += 1;
    ownerFollowersAdded += 1;
  }

  // Create organic peer-to-peer follows among a compact sample of up to 20 generated members
  const allCommunityIds = Array.from(
    new Set([...existingPeerIds, ...createdMembers.map((m) => m.profileId)])
  );
  const peerSample = shuffledCreated.slice(0, Math.min(20, shuffledCreated.length));
  for (const member of peerSample) {
    const targetFollowCount = Math.min(allCommunityIds.length - 1, randomInt(2, 3));
    let addedForMember = 0;
    let attempts = 0;
    while (addedForMember < targetFollowCount && attempts < targetFollowCount * 4) {
      attempts += 1;
      const targetId = allCommunityIds[Math.floor(Math.random() * allCommunityIds.length)];
      if (!targetId || targetId === member.profileId || targetId === ownerUid) continue;
      const fId = makeFollowId(member.profileId, targetId);
      if (seenFollowIds.has(fId)) continue;
      seenFollowIds.add(fId);
      followQueue.addSet(doc(db, 'follows', fId), {
        followId: fId,
        followerId: member.profileId,
        followingId: targetId,
        createdAt: serverTimestamp(),
      });
      followsCreated += 1;
      addedForMember += 1;
    }
  }

  onProgress?.({ stage: 'follows', done: 0, total: followQueue.size });
  await followQueue.commitAll('follows', OperationType.CREATE, (done, total) => {
    onProgress?.({ stage: 'follows', done, total });
  });

  // 5. Generate balanced random posts across Anime, TV Series, Movies, and AI Dramas
  const postQueue = new BatchQueue(10);
  const mediaOrder: Array<Exclude<CommunityMediaType, 'All'>> = [
    'Anime',
    'TV Series',
    'Movies',
    'AI Dramas',
  ];
  const templatesByMedia: Record<
    Exclude<CommunityMediaType, 'All'>,
    CuratedPostTemplate[]
  > = {
    Anime: shuffleArray(CURATED_POST_TEMPLATES.filter((t) => t.mediaType === 'Anime')),
    'TV Series': shuffleArray(CURATED_POST_TEMPLATES.filter((t) => t.mediaType === 'TV Series')),
    Movies: shuffleArray(CURATED_POST_TEMPLATES.filter((t) => t.mediaType === 'Movies')),
    'AI Dramas': shuffleArray(CURATED_POST_TEMPLATES.filter((t) => t.mediaType === 'AI Dramas')),
  };

  let postsCreated = 0;
  for (let i = 0; i < postsCount; i++) {
    const mediaType = mediaOrder[i % mediaOrder.length];
    const templateList = templatesByMedia[mediaType];
    const tpl = templateList[Math.floor(i / mediaOrder.length) % templateList.length];
    const author = shuffledCreated[i % shuffledCreated.length];
    const catalogChoices = titlePool[mediaType];
    const attached =
      catalogChoices.length > 0 && Math.random() < 0.78
        ? catalogChoices[i % catalogChoices.length]
        : null;

    const postId = makeId(SEED_POST_PREFIX.replace(/_$/, ''));
    const titleText = attached
      ? `${tpl.title.slice(0, 88)} — ${String(attached.name || '')}`.slice(0, 140)
      : tpl.title.slice(0, 140);

    postQueue.addSet(doc(db, 'communityPosts', postId), {
      postId,
      authorId: author.profileId,
      profileId: author.profileId,
      authorDisplayName: author.displayName.slice(0, 40),
      authorAvatarUrl: String(author.avatarUrl || '').slice(0, 100000),
      mediaType,
      category: tpl.category,
      title: titleText,
      body: tpl.body.slice(0, 4000),
      spoiler: Boolean(tpl.spoiler),
      pinned: false,
      status: 'published',
      attachedTitleId: attached ? String(attached.titleId || '').slice(0, 128) : '',
      attachedTitleName: attached ? String(attached.name || '').slice(0, 250) : '',
      attachedTitleCategory: attached ? String(attached.category || '').slice(0, 32) : '',
      attachedTitlePoster: attached ? String(attached.poster || '').slice(0, 1000) : '',
      attachedTitleYear: attached ? String(attached.year || '').slice(0, 16) : '',
      imageUrl: '',
      likesCount: 0,
      repliesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    postsCreated += 1;
  }

  onProgress?.({ stage: 'posts', done: 0, total: postQueue.size });
  await postQueue.commitAll('communityPosts', OperationType.CREATE, (done, total) => {
    onProgress?.({ stage: 'posts', done, total });
  });

  try {
    localStorage.setItem(`${AUTO_SEED_DONE_KEY_PREFIX}${ownerUid}`, '1');
  } catch {
    // Ignore storage error
  }

  return {
    profilesCreated: createdMembers.length,
    ownerFollowersAdded,
    followsCreated,
    postsCreated,
  };
}

async function ownerProfileFallbackCreate(
  ownerUid: string,
  ownerDisplayName: string,
  ownerAvatarUrl: string
) {
  const queue = new BatchQueue(5);
  queue.addSet(doc(db, 'publicProfiles', ownerUid), {
    profileId: ownerUid,
    ownerId: ownerUid,
    displayName: (ownerDisplayName || 'App Owner').trim().slice(0, 40) || 'App Owner',
    bio: 'Founder & App Owner of ZeoStream.',
    avatarUrl: (ownerAvatarUrl || '').slice(0, 100000),
    isPublic: true,
    isHidden: false,
    postingSuspended: false,
    moderationNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await queue.commitAll(`publicProfiles/${ownerUid}`, OperationType.CREATE);
}

export async function ensureOwnerCommunitySeeded(options: {
  ownerUid: string;
  ownerDisplayName?: string;
  ownerAvatarUrl?: string;
}): Promise<SeedCommunityResult> {
  if (activeSeedPromise) return activeSeedPromise;

  activeSeedPromise = (async () => {
    try {
      const flagKey = `${AUTO_SEED_DONE_KEY_PREFIX}${options.ownerUid}`;
      const alreadyFlagged = (() => {
        try {
          return localStorage.getItem(flagKey) === '1';
        } catch {
          return false;
        }
      })();

      // Check Firestore directly so seeding works across devices/browsers too
      const ownerFollowersSnap = await getDocs(
        query(collection(db, 'follows'), where('followingId', '==', options.ownerUid))
      );
      if (ownerFollowersSnap.size >= 10) {
        try {
          localStorage.setItem(flagKey, '1');
        } catch {
          // Ignore storage error
        }
        return { profilesCreated: 0, ownerFollowersAdded: 0, followsCreated: 0, postsCreated: 0, skipped: true };
      }

      if (alreadyFlagged && ownerFollowersSnap.size > 0) {
        return { profilesCreated: 0, ownerFollowersAdded: 0, followsCreated: 0, postsCreated: 0, skipped: true };
      }

      return await populateOwnerCommunity({
        ownerUid: options.ownerUid,
        ownerDisplayName: options.ownerDisplayName,
        ownerAvatarUrl: options.ownerAvatarUrl,
        generatedUsersCount: 20,
        followerCount: 20,
        postsCount: 16,
      });
    } finally {
      activeSeedPromise = null;
    }
  })();

  return activeSeedPromise;
}

export async function getSeededCommunityStats(ownerUid: string): Promise<SeededCommunityStats> {
  const [followersSnap, profilesSnap, postsSnap] = await Promise.all([
    getDocs(query(collection(db, 'follows'), where('followingId', '==', ownerUid))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'follows')
    ),
    getDocs(
      query(
        collection(db, 'publicProfiles'),
        where('isPublic', '==', true),
        where('isHidden', '==', false)
      )
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')),
    getDocs(query(collection(db, 'communityPosts'), where('status', '==', 'published'))).catch(
      (err) => handleFirestoreError(err, OperationType.LIST, 'communityPosts')
    ),
  ]);

  const seededProfilesCount = profilesSnap.docs.filter((d) =>
    d.id.startsWith(SEED_PROFILE_PREFIX)
  ).length;
  const seededPostsCount = postsSnap.docs.filter((d) =>
    d.id.startsWith(SEED_POST_PREFIX)
  ).length;

  return {
    ownerFollowersCount: followersSnap.size,
    seededProfilesCount,
    seededPostsCount,
  };
}

export async function clearSeededCommunity(ownerUid: string): Promise<{
  profilesDeleted: number;
  followsDeleted: number;
  postsDeleted: number;
}> {
  const [profilesSnap, postsSnap, followsSnap] = await Promise.all([
    getDocs(collection(db, 'publicProfiles')).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
    ),
    getDocs(collection(db, 'communityPosts')).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'communityPosts')
    ),
    getDocs(collection(db, 'follows')).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'follows')
    ),
  ]);

  const queue = new BatchQueue(50);
  let profilesDeleted = 0;
  let postsDeleted = 0;
  let followsDeleted = 0;

  const seededIds = new Set<string>();
  profilesSnap.docs.forEach((d) => {
    if (d.id.startsWith(SEED_PROFILE_PREFIX) && d.id !== ownerUid) {
      seededIds.add(d.id);
      queue.addDelete(doc(db, 'publicProfiles', d.id));
      profilesDeleted += 1;
    }
  });

  postsSnap.docs.forEach((d) => {
    const authorId = String(d.data().authorId || '');
    if (d.id.startsWith(SEED_POST_PREFIX) || seededIds.has(authorId)) {
      queue.addDelete(doc(db, 'communityPosts', d.id));
      postsDeleted += 1;
    }
  });

  followsSnap.docs.forEach((d) => {
    const data = d.data();
    const followerId = String(data.followerId || '');
    const followingId = String(data.followingId || '');
    if (seededIds.has(followerId) || seededIds.has(followingId)) {
      queue.addDelete(doc(db, 'follows', d.id));
      followsDeleted += 1;
    }
  });

  await queue.commitAll('seededCommunityDelete', OperationType.DELETE);

  try {
    localStorage.removeItem(`${AUTO_SEED_DONE_KEY_PREFIX}${ownerUid}`);
  } catch {
    // Ignore storage error
  }

  return { profilesDeleted, followsDeleted, postsDeleted };
}
