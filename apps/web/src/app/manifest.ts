import type { MetadataRoute } from "next";

/** Lets phones and desktops install Huddle as an app (home-screen icon, own window). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Huddle",
    short_name: "Huddle",
    description: "Team chat and video meetings",
    id: "/",
    start_url: "/teams",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#4f46e5",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
