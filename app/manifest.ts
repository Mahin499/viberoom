import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VibeRoom",
    short_name: "VibeRoom",
    description: "One Room. Everyone’s Music.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [192, 512].map((n) => ({
      src: "/icons/icon-" + n + ".png",
      sizes: n + "x" + n,
      type: "image/png",
      purpose: "any",
    })),
  };
}
