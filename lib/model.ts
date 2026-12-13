import { z } from "zod";

export const occasions = {
  Celebrations: [
    "Marriage / Wedding",
    "Engagement",
    "Wedding Reception",
    "Birthday Party",
    "Anniversary",
    "Graduation",
  ],
  "College Events": [
    "College Fest",
    "Department Day",
    "Freshers Party",
    "Farewell Party",
    "College Reunion",
    "Cultural Festival",
  ],
  "Social Gatherings": [
    "House Party",
    "Friends Gathering",
    "Family Gathering",
    "Dinner Party",
    "DJ Party",
    "Dance Party",
  ],
  Travel: ["Road Trip", "Long Drive", "Vacation"],
  Lifestyle: [
    "Café",
    "Romantic Evening",
    "Chill and Relax",
    "Gym and Workout",
    "Study Session",
    "Meditation",
    "Morning Music",
    "Evening Music",
  ],
  Festivals: [
    "Onam",
    "Vishu",
    "Eid Celebration",
    "Christmas",
    "New Year",
    "Diwali",
    "Holi",
  ],
  Other: ["Custom Occasion"],
};
export const languages = [
  "Mixed / All Languages",
  "Malayalam",
  "English",
  "Hindi",
  "Tamil",
  "Telugu",
  "Kannada",
  "Punjabi",
  "Arabic",
  "Bengali",
  "Marathi",
  "Korean",
  "Spanish",
  "French",
];
export const settingsSchema = z
  .object({
    hostName: z.string().trim().min(1, "Enter your name.").max(60),
    occasion: z
      .string()
      .refine(
        (v) => Object.values(occasions).flat().includes(v),
        "Choose an occasion.",
      ),
    customOccasion: z.string().trim().max(200),
    languages: z
      .array(z.string().refine((v) => languages.includes(v)))
      .min(1)
      .max(14),
    skipThreshold: z.number().int().min(1).max(100),
    aiFilter: z.boolean(),
    aiDj: z.boolean(),
    mode: z.enum(["Strict", "Balanced", "Relaxed"]),
    explicitFilter: z.boolean(),
    adminOverride: z.boolean(),
    hostBypass: z.boolean(),
    preferences: z.string().trim().max(600),
    playlist: z
      .string()
      .trim()
      .max(100)
      .regex(/^[a-zA-Z0-9_-]*$/, "Enter a YouTube playlist ID."),
  })
  .refine(
    (v) => v.occasion !== "Custom Occasion" || !!v.customOccasion,
    "Describe your custom occasion.",
  );
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  hostName: "",
  occasion: "House Party",
  customOccasion: "",
  languages: ["Mixed / All Languages"],
  skipThreshold: 5,
  aiFilter: true,
  aiDj: true,
  mode: "Balanced",
  explicitFilter: true,
  adminOverride: true,
  hostBypass: false,
  preferences: "",
  playlist: "",
};
export const evaluationSchema = z.object({
  decision: z.enum(["approved", "rejected", "review_required"]),
  suitability_score: z.number().int().min(0).max(100),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string().min(1).max(900),
  explicit_content: z.enum(["yes", "no", "unknown"]),
  genre: z.string().max(150),
  mood: z.string().max(150),
});
export type Evaluation = z.infer<typeof evaluationSchema>;
export type Decision = Evaluation["decision"];
export type Song = {
  videoId: string;
  title: string;
  artist: string;
  art: string;
  duration: number;
  description?: string;
  language?: string;
  genre?: string;
};
export type Source =
  | "Guest Queue"
  | "Host Music"
  | "AI DJ"
  | "Occasion Playlist";
export type Item = {
  id: string;
  song: Song;
  votes: number;
  voted: boolean;
  addedAt: string;
  source: Source;
};
export type Playback = {
  id: string;
  song: Song;
  source: Source;
  startedAt: string;
  position: number;
  playing: boolean;
};
export type Review = {
  id: string;
  song: Song;
  decision: Decision;
  reason: string;
  score: number | null;
  confidence: string | null;
  time: string;
  manual: boolean;
};
export type Room = {
  membership?: { id: string; role: string }[];
  participantId?: string;
  id: string;
  code: string;
  role: "host" | "guest";
  status: "open" | "closed";
  settings: Settings;
  version: number;
  current: Playback | null;
  queue: Item[];
  skipVotes: number;
  skipVoted: boolean;
  guests: number;
  hostOnline: boolean;
  history: Review[];
  recent: string[];
};
export const sortQueue = (items: Item[]) =>
  [...items].sort(
    (a, b) =>
      b.votes - a.votes ||
      a.addedAt.localeCompare(b.addedAt) ||
      a.id.localeCompare(b.id),
  );
export function decide(ev: Evaluation, s: Settings): Decision {
  if (s.explicitFilter && ev.explicit_content === "yes") return "rejected";
  if (ev.confidence === "low" || ev.decision === "review_required")
    return "review_required";
  if (
    ev.decision === "rejected" ||
    ev.suitability_score < { Strict: 85, Balanced: 65, Relaxed: 40 }[s.mode]
  )
    return "rejected";
  return "approved";
}
export function criteria(s: Settings) {
  return {
    occasion: s.occasion,
    customOccasion: s.customOccasion,
    languages: [...s.languages].sort(),
    mode: s.mode,
    explicitFilter: s.explicitFilter,
    preferences: s.preferences,
    filter: s.aiFilter,
  };
}
export function formatTime(seconds: number) {
  const n = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
export function invite(code: string) {
  return window.location.origin + "/join/" + code;
}
export const presets = [
  {
    name: "House Party",
    category: "Social Gatherings",
    image: "social",
    icon: "party",
  },
  { name: "Road Trip", category: "Travel", image: "travel", icon: "car" },
  {
    name: "Chill and Relax",
    category: "Lifestyle",
    image: "lifestyle",
    icon: "coffee",
  },
  {
    name: "College Fest",
    category: "College Events",
    image: "college",
    icon: "music",
  },
];
