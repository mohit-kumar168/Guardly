import { createHash } from "node:crypto";
import type {
  AppCategoryId,
  CatalogAppEntry,
  DomainCategoryList,
  WebCategoryId,
} from "./catalog.types";

const APP_CATALOG_SEED: readonly CatalogAppEntry[] = [
  // SOCIAL
  { appKey: "com.instagram.android", label: "Instagram", category: "SOCIAL" },
  { appKey: "com.zhiliaoapp.musically", label: "TikTok", category: "SOCIAL" },
  { appKey: "com.snapchat.android", label: "Snapchat", category: "SOCIAL" },
  { appKey: "com.facebook.katana", label: "Facebook", category: "SOCIAL" },
  { appKey: "com.twitter.android", label: "X (Twitter)", category: "SOCIAL" },
  { appKey: "com.reddit.frontpage", label: "Reddit", category: "SOCIAL" },
  { appKey: "com.pinterest", label: "Pinterest", category: "SOCIAL" },
  { appKey: "com.instagram.barcelona", label: "Threads", category: "SOCIAL" },

  // GAMES
  { appKey: "com.roblox.client", label: "Roblox", category: "GAMES" },
  {
    appKey: "com.supercell.clashofclans",
    label: "Clash of Clans",
    category: "GAMES",
  },
  {
    appKey: "com.supercell.brawlstars",
    label: "Brawl Stars",
    category: "GAMES",
  },
  { appKey: "com.mojang.minecraftpe", label: "Minecraft", category: "GAMES" },
  { appKey: "com.innersloth.spacemafia", label: "Among Us", category: "GAMES" },
  {
    appKey: "com.kiloo.subwaysurf",
    label: "Subway Surfers",
    category: "GAMES",
  },
  {
    appKey: "com.king.candycrushsaga",
    label: "Candy Crush Saga",
    category: "GAMES",
  },

  // VIDEO
  { appKey: "com.google.android.youtube", label: "YouTube", category: "VIDEO" },
  {
    appKey: "com.google.android.apps.youtube.kids",
    label: "YouTube Kids",
    category: "VIDEO",
  },
  { appKey: "com.netflix.mediaclient", label: "Netflix", category: "VIDEO" },
  { appKey: "com.disney.disneyplus", label: "Disney+", category: "VIDEO" },
  { appKey: "tv.twitch.android.app", label: "Twitch", category: "VIDEO" },
  {
    appKey: "com.amazon.avod.thirdpartyclient",
    label: "Prime Video",
    category: "VIDEO",
  },

  // EDUCATION
  {
    appKey: "org.khanacademy.android",
    label: "Khan Academy",
    category: "EDUCATION",
  },
  { appKey: "com.duolingo", label: "Duolingo", category: "EDUCATION" },
  {
    appKey: "com.google.android.apps.classroom",
    label: "Google Classroom",
    category: "EDUCATION",
  },
  {
    appKey: "com.quizlet.quizletandroid",
    label: "Quizlet",
    category: "EDUCATION",
  },
  { appKey: "com.photomath.app", label: "Photomath", category: "EDUCATION" },

  // PRODUCTIVITY
  {
    appKey: "com.google.android.apps.docs",
    label: "Google Docs",
    category: "PRODUCTIVITY",
  },
  {
    appKey: "com.microsoft.office.word",
    label: "Microsoft Word",
    category: "PRODUCTIVITY",
  },
  { appKey: "notion.id", label: "Notion", category: "PRODUCTIVITY" },
  {
    appKey: "com.google.android.calendar",
    label: "Google Calendar",
    category: "PRODUCTIVITY",
  },
  {
    appKey: "com.google.android.keep",
    label: "Google Keep",
    category: "PRODUCTIVITY",
  },

  // COMMUNICATION
  { appKey: "com.whatsapp", label: "WhatsApp", category: "COMMUNICATION" },
  { appKey: "com.discord", label: "Discord", category: "COMMUNICATION" },
  {
    appKey: "org.telegram.messenger",
    label: "Telegram",
    category: "COMMUNICATION",
  },
  {
    appKey: "com.facebook.orca",
    label: "Messenger",
    category: "COMMUNICATION",
  },
  {
    appKey: "com.google.android.apps.messaging",
    label: "Google Messages",
    category: "COMMUNICATION",
  },

  // BROWSERS
  {
    appKey: "com.android.chrome",
    label: "Google Chrome",
    category: "BROWSERS",
  },
  { appKey: "org.mozilla.firefox", label: "Firefox", category: "BROWSERS" },
  { appKey: "com.opera.browser", label: "Opera Browser", category: "BROWSERS" },
  {
    appKey: "com.microsoft.emmx",
    label: "Microsoft Edge",
    category: "BROWSERS",
  },
  { appKey: "com.brave.browser", label: "Brave Browser", category: "BROWSERS" },

  // OTHER
  { appKey: "com.android.dialer", label: "Phone", category: "OTHER" },
  { appKey: "com.android.settings", label: "Settings", category: "OTHER" },
  {
    appKey: "com.google.android.apps.maps",
    label: "Google Maps",
    category: "OTHER",
  },
];

const APP_BY_KEY: ReadonlyMap<string, CatalogAppEntry> = new Map(
  APP_CATALOG_SEED.map((entry) => [entry.appKey.toLowerCase(), entry]),
);

function buildDomainCategoryList(
  categoryId: WebCategoryId,
  version: number,
  rawDomains: readonly string[],
): DomainCategoryList {
  const domains = Array.from(
    new Set(
      rawDomains.map((domain) => domain.trim().toLowerCase()).filter(Boolean),
    ),
  ).sort();

  const sha256 = createHash("sha256")
    .update(`${categoryId}:v${version}:${domains.join("\n")}`)
    .digest("hex");

  return {
    categoryId,
    version,
    sha256,
    domains,
  };
}

const DOMAIN_LISTS_SEED: ReadonlyMap<WebCategoryId, DomainCategoryList> =
  new Map([
    [
      "GAMBLING",
      buildDomainCategoryList("GAMBLING", 1, [
        "bet365.com",
        "draftkings.com",
        "fanduel.com",
        "pokerstars.com",
        "888casino.com",
        "betway.com",
        "williamhill.com",
        "stake.com",
        "bovada.lv",
        "caesars.com",
      ]),
    ],
    [
      "MALWARE",
      buildDomainCategoryList("MALWARE", 1, [
        "malware-test.guardly.invalid",
        "phishing-test.guardly.invalid",
        "trojan-dropper.guardly.invalid",
        "ransom-c2.guardly.invalid",
        "exploit-kit.guardly.invalid",
        "credential-harvest.guardly.invalid",
        "fake-update-cdn.guardly.invalid",
        "botnet-beacon.guardly.invalid",
      ]),
    ],
    [
      "SOCIAL",
      buildDomainCategoryList("SOCIAL", 1, [
        "instagram.com",
        "tiktok.com",
        "snapchat.com",
        "facebook.com",
        "x.com",
        "twitter.com",
        "reddit.com",
        "pinterest.com",
        "threads.net",
        "tumblr.com",
      ]),
    ],
    [
      "GAMES",
      buildDomainCategoryList("GAMES", 1, [
        "roblox.com",
        "store.steampowered.com",
        "epicgames.com",
        "poki.com",
        "crazygames.com",
        "miniclip.com",
        "coolmathgames.com",
        "minecraft.net",
        "leagueoflegends.com",
        "chess.com",
      ]),
    ],
    [
      "STREAMING",
      buildDomainCategoryList("STREAMING", 1, [
        "youtube.com",
        "youtu.be",
        "netflix.com",
        "twitch.tv",
        "disneyplus.com",
        "hulu.com",
        "primevideo.com",
        "max.com",
        "crunchyroll.com",
        "kick.com",
      ]),
    ],
    [
      "DRUGS",
      buildDomainCategoryList("DRUGS", 1, [
        "leafly.com",
        "weedmaps.com",
        "erowid.org",
        "hightimes.com",
        "juul.com",
        "vuse.com",
        "elementvape.com",
        "drizly.com",
      ]),
    ],
    [
      "VIOLENCE",
      buildDomainCategoryList("VIOLENCE", 1, [
        "liveleak.com",
        "bestgore.com",
        "kaotic.com",
        "theync.com",
        "crazyshit.com",
        "documentingreality.com",
        "goregrish.com",
        "hoodsite.com",
      ]),
    ],
  ]);

export const catalogRepository = {
  findDomainListByCategory: (
    categoryId: WebCategoryId,
  ): DomainCategoryList | undefined => {
    const list = DOMAIN_LISTS_SEED.get(categoryId);
    if (!list) return undefined;
    return {
      ...list,
      domains: [...list.domains],
    };
  },

  findAppByKey: (appKey: string): CatalogAppEntry | undefined => {
    const entry = APP_BY_KEY.get(appKey.trim().toLowerCase());
    return entry ? { ...entry } : undefined;
  },

  findAppsByCategory: (category?: AppCategoryId): CatalogAppEntry[] => {
    const entries = category
      ? APP_CATALOG_SEED.filter((entry) => entry.category === category)
      : APP_CATALOG_SEED;
    return entries.map((entry) => ({ ...entry }));
  },
};
