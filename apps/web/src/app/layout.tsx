import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/service-worker";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Huddle",
  description: "Team chat and video meetings",
  applicationName: "Huddle",
  // Added to an iPhone home screen, Huddle opens full screen with its own name.
  appleWebApp: { capable: true, title: "Huddle", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  // The installed app fills the screen around the notch; content keeps clear of it (see globals.css).
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex h-dvh min-h-full flex-col">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
