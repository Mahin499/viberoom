import type { Settings } from "./model";

export type PlaylistCategory = "Language" | "Mood" | "Occasion" | "Popular";

export type PlaylistMeta = {
  id: string;
  title: string;
  category: PlaylistCategory;
  description: string;
  art: string;
  query: string;
  languages?: string[];
  occasions?: string[];
  trackCount?: number;
  youtubePlaylistId?: string;
};

export const playlistCatalog: PlaylistMeta[] = [
  // Language-based playlists
  {
    id: "malayalam-hits",
    title: "Malayalam Hits",
    category: "Language",
    description: "Chart-topping Malayalam film and indie favourites.",
    art: "/art/festival.jpg",
    query: "Malayalam hit songs official audio playlist",
    languages: ["Malayalam"],
  },
  {
    id: "malayalam-evergreen",
    title: "Malayalam Evergreen",
    category: "Language",
    description: "Timeless Malayalam classics loved across generations.",
    art: "/art/lifestyle.jpg",
    query: "Malayalam evergreen melody songs official",
    languages: ["Malayalam"],
  },
  {
    id: "malayalam-melodies",
    title: "Malayalam Melodies",
    category: "Language",
    description: "Soulful acoustic and romantic Malayalam tracks.",
    art: "/art/celebration.jpg",
    query: "Malayalam romantic melody songs official audio",
    languages: ["Malayalam"],
  },
  {
    id: "hindi-hits",
    title: "Hindi Hits",
    category: "Language",
    description: "Trending Hindi tracks for every crowd.",
    art: "/art/social.jpg",
    query: "Hindi hit songs official audio",
    languages: ["Hindi"],
  },
  {
    id: "bollywood-classics",
    title: "Bollywood Classics",
    category: "Language",
    description: "Iconic Bollywood melodies and retro anthems.",
    art: "/art/celebration.jpg",
    query: "Bollywood classic evergreen songs official",
    languages: ["Hindi"],
  },
  {
    id: "tamil-hits",
    title: "Tamil Hits",
    category: "Language",
    description: "High-energy and melodic Tamil hits.",
    art: "/art/college.jpg",
    query: "Tamil hit songs official audio",
    languages: ["Tamil"],
  },
  {
    id: "telugu-hits",
    title: "Telugu Hits",
    category: "Language",
    description: "Popular Telugu cinema tracks and beat drops.",
    art: "/art/college.jpg",
    query: "Telugu hit songs official audio",
    languages: ["Telugu"],
  },
  {
    id: "english-hits",
    title: "English Hits",
    category: "Language",
    description: "Global English pop, R&B, and chart favourites.",
    art: "/art/travel.jpg",
    query: "English pop hits official audio",
    languages: ["English"],
  },
  {
    id: "arabic-hits",
    title: "Arabic Hits",
    category: "Language",
    description: "Modern Arabic pop and festive rhythms.",
    art: "/art/festival.jpg",
    query: "Arabic hit songs official audio",
    languages: ["Arabic"],
  },
  {
    id: "punjabi-hits",
    title: "Punjabi Hits",
    category: "Language",
    description: "Bhangra grooves and upbeat Punjabi anthems.",
    art: "/art/social.jpg",
    query: "Punjabi hit songs official audio",
    languages: ["Punjabi"],
  },
  {
    id: "korean-hits",
    title: "Korean Hits",
    category: "Language",
    description: "K-Pop chart-toppers and Korean R&B.",
    art: "/art/college.jpg",
    query: "K-Pop Korean hit songs official audio",
    languages: ["Korean"],
  },

  // Mood-based playlists
  {
    id: "romantic-songs",
    title: "Romantic Songs",
    category: "Mood",
    description: "Warm love songs and heartfelt duets.",
    art: "/art/celebration.jpg",
    query: "Romantic love songs official audio",
    occasions: ["Marriage / Wedding", "Engagement", "Wedding Reception", "Anniversary", "Romantic Evening"],
  },
  {
    id: "chill-vibes",
    title: "Chill Vibes",
    category: "Mood",
    description: "Laid-back tracks for effortless conversations.",
    art: "/art/lifestyle.jpg",
    query: "Chill vibes relaxing pop acoustic official audio",
    occasions: ["Chill and Relax", "Café", "Evening Music", "Dinner Party"],
  },
  {
    id: "happy-hits",
    title: "Happy Hits",
    category: "Mood",
    description: "Bright, feel-good songs that lift the room.",
    art: "/art/travel.jpg",
    query: "Happy upbeat feel good songs official audio",
    occasions: ["Birthday Party", "Morning Music", "Vacation", "Friends Gathering"],
  },
  {
    id: "sad-melodies",
    title: "Sad Melodies",
    category: "Mood",
    description: "Emotional acoustic ballads for late-night listening.",
    art: "/art/lifestyle.jpg",
    query: "Emotional acoustic ballads official audio",
  },
  {
    id: "feel-good-music",
    title: "Feel Good Music",
    category: "Mood",
    description: "Sunny grooves and easy sing-along tracks.",
    art: "/art/travel.jpg",
    query: "Feel good songs official audio",
    occasions: ["Road Trip", "Long Drive", "Friends Gathering"],
  },
  {
    id: "nostalgic-hits",
    title: "Nostalgic Hits",
    category: "Mood",
    description: "Throwback favourites everyone remembers.",
    art: "/art/turntable.jpg",
    query: "Nostalgic throwback classic songs official audio",
    occasions: ["College Reunion", "Family Gathering", "Farewell Party"],
  },
  {
    id: "relaxing-instrumentals",
    title: "Relaxing Instrumentals",
    category: "Mood",
    description: "Calm piano, guitar, and ambient instrumentals.",
    art: "/art/lifestyle.jpg",
    query: "Relaxing instrumental piano guitar music",
    occasions: ["Study Session", "Meditation", "Café", "Dinner Party"],
  },
  {
    id: "lo-fi-music",
    title: "Lo-Fi Music",
    category: "Mood",
    description: "Warm lo-fi beats for focus and late evenings.",
    art: "/art/lifestyle.jpg",
    query: "Lofi chill beats study music",
    occasions: ["Study Session", "Chill and Relax", "Café"],
  },
  {
    id: "dance-hits",
    title: "Dance Hits",
    category: "Mood",
    description: "High-tempo club and party floor-fillers.",
    art: "/art/social.jpg",
    query: "Dance party hits upbeat official audio",
    occasions: ["Dance Party", "DJ Party", "House Party", "Freshers Party", "New Year"],
  },

  // Occasion-based playlists
  {
    id: "party-hits",
    title: "Party Hits",
    category: "Occasion",
    description: "Crowd-pleasing party anthems and floor-fillers.",
    art: "/art/social.jpg",
    query: "Party hits dance songs official audio",
    occasions: ["House Party", "DJ Party", "Dance Party", "Birthday Party", "Freshers Party"],
  },
  {
    id: "wedding-celebration",
    title: "Wedding Celebration",
    category: "Occasion",
    description: "Joyful celebration tracks for weddings and receptions.",
    art: "/art/celebration.jpg",
    query: "Wedding celebration dance songs official",
    occasions: ["Marriage / Wedding", "Wedding Reception", "Engagement"],
  },
  {
    id: "wedding-romantic",
    title: "Wedding Romantic Songs",
    category: "Occasion",
    description: "Timeless romantic melodies for the big day.",
    art: "/art/celebration.jpg",
    query: "Wedding romantic songs official audio",
    occasions: ["Marriage / Wedding", "Engagement", "Anniversary"],
  },
  {
    id: "birthday-party",
    title: "Birthday Party",
    category: "Occasion",
    description: "Upbeat party anthems for birthday celebrations.",
    art: "/art/social.jpg",
    query: "Birthday party celebration upbeat songs official",
    occasions: ["Birthday Party"],
  },
  {
    id: "college-festival",
    title: "College Festival",
    category: "Occasion",
    description: "Crowd-pleasing campus festival bangers.",
    art: "/art/college.jpg",
    query: "College fest DJ dance party songs",
    occasions: ["College Fest", "Cultural Festival", "Department Day", "Freshers Party"],
  },
  {
    id: "farewell-party",
    title: "Farewell Party",
    category: "Occasion",
    description: "Memorable songs for send-offs and reunions.",
    art: "/art/college.jpg",
    query: "Farewell friendship graduation songs official audio",
    occasions: ["Farewell Party", "Graduation", "College Reunion"],
  },
  {
    id: "house-party",
    title: "House Party",
    category: "Occasion",
    description: "Non-stop house party mixes and sing-alongs.",
    art: "/art/social.jpg",
    query: "House party hits official audio",
    occasions: ["House Party", "Friends Gathering"],
  },
  {
    id: "dj-party",
    title: "DJ Party",
    category: "Occasion",
    description: "Electronic grooves, remixes, and club drops.",
    art: "/art/social.jpg",
    query: "DJ party dance electronic hits official",
    occasions: ["DJ Party", "Dance Party", "New Year"],
  },
  {
    id: "road-trip",
    title: "Road Trip",
    category: "Occasion",
    description: "Open-road anthems for long scenic drives.",
    art: "/art/travel.jpg",
    query: "Road trip long drive songs official audio",
    occasions: ["Road Trip", "Long Drive", "Vacation"],
  },
  {
    id: "workout-music",
    title: "Workout Music",
    category: "Occasion",
    description: "Adrenaline-pumping tracks to power your set.",
    art: "/art/college.jpg",
    query: "Gym workout motivation upbeat songs official",
    occasions: ["Gym and Workout"],
  },
  {
    id: "study-music",
    title: "Study Music",
    category: "Occasion",
    description: "Distraction-free acoustic and ambient focus tracks.",
    art: "/art/lifestyle.jpg",
    query: "Study focus instrumental chill music",
    occasions: ["Study Session", "Meditation"],
  },
  {
    id: "family-gathering",
    title: "Family Gathering",
    category: "Occasion",
    description: "Clean, welcoming classics for all ages.",
    art: "/art/celebration.jpg",
    query: "Family friendly feel good classic songs official",
    occasions: ["Family Gathering", "Dinner Party"],
  },
  {
    id: "onam-special",
    title: "Onam Special",
    category: "Occasion",
    description: "Traditional festive Onam songs and Malayalam joy.",
    art: "/art/festival.jpg",
    query: "Onam festive Malayalam songs official",
    occasions: ["Onam"],
    languages: ["Malayalam"],
  },
  {
    id: "vishu-special",
    title: "Vishu Special",
    category: "Occasion",
    description: "Melodic Vishu morning and festive Malayalam hits.",
    art: "/art/festival.jpg",
    query: "Vishu Malayalam devotional festive songs",
    occasions: ["Vishu"],
    languages: ["Malayalam"],
  },
  {
    id: "christmas-special",
    title: "Christmas Special",
    category: "Occasion",
    description: "Warm holiday carols and festive pop classics.",
    art: "/art/celebration.jpg",
    query: "Christmas holiday classic songs official",
    occasions: ["Christmas"],
  },
  {
    id: "new-year-party",
    title: "New Year Party",
    category: "Occasion",
    description: "Countdown hits to ring in the New Year.",
    art: "/art/social.jpg",
    query: "New Year party dance hits official",
    occasions: ["New Year"],
  },
  {
    id: "eid-celebration",
    title: "Eid Celebration",
    category: "Occasion",
    description: "Festive melodies and celebratory rhythms for Eid.",
    art: "/art/festival.jpg",
    query: "Eid Mubarak festive celebration songs",
    occasions: ["Eid Celebration"],
  },

  // Popular collections
  {
    id: "trending-songs",
    title: "Trending Songs",
    category: "Popular",
    description: "What everyone is playing right now.",
    art: "/art/social.jpg",
    query: "Trending top music hits official audio",
  },
  {
    id: "popular-movie-songs",
    title: "Popular Movie Songs",
    category: "Popular",
    description: "Iconic cinema soundtracks and chartbusters.",
    art: "/art/celebration.jpg",
    query: "Popular movie soundtrack hit songs official",
  },
  {
    id: "90s-hits",
    title: "90s Hits",
    category: "Popular",
    description: "Unforgettable anthems from the 1990s.",
    art: "/art/turntable.jpg",
    query: "90s hit songs official audio",
  },
  {
    id: "2000s-hits",
    title: "2000s Hits",
    category: "Popular",
    description: "2000s pop, R&B, and cinema classics.",
    art: "/art/turntable.jpg",
    query: "2000s hit songs official audio",
  },
  {
    id: "2010s-hits",
    title: "2010s Hits",
    category: "Popular",
    description: "Biggest tracks from the 2010s decade.",
    art: "/art/travel.jpg",
    query: "2010s hit songs official audio",
  },
  {
    id: "recent-releases",
    title: "Recent Releases",
    category: "Popular",
    description: "Fresh singles and new album drops.",
    art: "/art/college.jpg",
    query: "New music releases 2025 2026 official audio",
  },
  {
    id: "evergreen-classics",
    title: "Evergreen Classics",
    category: "Popular",
    description: "All-time favourites that never get old.",
    art: "/art/turntable.jpg",
    query: "Evergreen classic songs official audio",
  },
];

export function prioritizePlaylists(
  settings: Settings,
  list: PlaylistMeta[] = playlistCatalog,
): PlaylistMeta[] {
  const langs = new Set(settings.languages.filter((l) => !l.startsWith("Mixed")));
  const occ = settings.occasion.toLowerCase();
  const custom = settings.customOccasion.toLowerCase();
  const prefs = settings.preferences.toLowerCase();

  const score = (p: PlaylistMeta) => {
    let n = 0;
    if (p.occasions?.includes(settings.occasion)) n += 60;
    if (p.languages?.some((l) => langs.has(l))) n += 45;
    if (
      p.title.toLowerCase().includes(occ) ||
      (custom &&
        custom
          .split(/\s+/)
          .some((w) => w.length > 3 && p.title.toLowerCase().includes(w)))
    )
      n += 35;
    if (
      prefs &&
      prefs
        .split(/\s+/)
        .some(
          (w) =>
            w.length > 3 &&
            (p.title.toLowerCase().includes(w) ||
              p.description.toLowerCase().includes(w)),
        )
    )
      n += 20;
    if (langs.size === 0 && p.category === "Popular") n += 10;
    if (p.category === "Mood") n += 5;
    return n;
  };

  return [...list].sort((a, b) => score(b) - score(a));
}
