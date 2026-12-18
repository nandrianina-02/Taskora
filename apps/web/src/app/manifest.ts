import type { MetadataRoute } from "next";

/** Application installable (CDC 23). Elle s'ouvre directement sur l'espace membre. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Taskora",
    short_name: "Taskora",
    description: "Missions rémunérées en dollars — Paid missions in US dollars",
    start_url: "/fr/app",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0b1533",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
