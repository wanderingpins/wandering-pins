import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Caveat, Geist_Mono, Space_Grotesk, Titan_One } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { NavTracker } from "@/components/BackButton";
import "./globals.css";

// Brand fonts: Bricolage Grotesque for the logo/headings, Space Grotesk for UI text.
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

// Handwriting for the pin description on its torn binder-paper note. This,
// Titan One and Geist Mono are only used on some pages, so they are not
// preloaded on every page (preload: false); the browser fetches them when a
// page actually uses them.
const caveat = Caveat({
  variable: "--font-handwriting",
  preload: false,
  subsets: ["latin"],
});

// Chunky, kid's-coloring-page lettering for the "Where I've Wandered" heading.
const titanOne = Titan_One({
  variable: "--font-titan",
  preload: false,
  weight: "400",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  preload: false,
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Wandering Pins",
  description: "Every pin has a journey. Scan the code on the back to see where it's been.",
};

export const viewport: Viewport = {
  themeColor: "#17323D",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${bricolage.variable} ${spaceGrotesk.variable} ${caveat.variable} ${titanOne.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SiteHeader />
        {children}
        <SiteFooter />
        <NavTracker />
        <Analytics />
      </body>
    </html>
  );
}
