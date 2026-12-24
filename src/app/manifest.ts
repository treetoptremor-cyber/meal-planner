import type { MetadataRoute } from "next";

/** What a phone needs to put the app on its Home Screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Déjeuner",
    short_name: "Déjeuner",
    description: "Plan the week from what you have.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#e6e1d6",
    theme_color: "#e6e1d6",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Shopping List", url: "/shopping" },
      { name: "Today", url: "/today" },
    ],
  };
}
