import type { Metadata } from "next";
import { IBM_Plex_Sans, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { MotionProvider } from "@/components/motion-provider";
import { Navbar } from "@/components/navbar";
import { SiteFooter } from "@/components/site-footer";
import { SmoothScrollProvider } from "@/components/smooth-scroll-provider";
import "lenis/dist/lenis.css";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

// Light is the default for first-time visitors; only an explicit saved
// preference may enable dark mode. Runs before paint to avoid a wrong-theme flash.
// UI-03+ theme switching: set localStorage "fitpal-theme" to "light" | "dark" and
// toggle document.documentElement.classList.toggle("dark", theme === "dark").
const themeInitScript = `(function(){try{if(localStorage.getItem("fitpal-theme")==="dark"){document.documentElement.classList.add("dark");}}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "FitPal - Track Your Workouts. Own Your Progress.",
    template: "%s | FitPal",
  },
  description: "The precision gym log designed for serious lifters. Track sets, build routines, and witness strength surges.",
  applicationName: "FitPal",
  keywords: ["workout tracker", "gym log", "fitness app", "workout routine", "strength training", "progress tracker"],
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${ibmPlexSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="bg-wine-900 text-cream-100 antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <SmoothScrollProvider>
          <noscript>
            <style>{`[data-motion-reveal]{opacity:1!important;transform:none!important}`}</style>
          </noscript>
          <MotionProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-100 focus:rounded-control focus:bg-cream-100 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-wine-950"
            >
              Skip to content
            </a>
            <Navbar />
            <main id="main-content" tabIndex={-1} className="relative focus:outline-none">
              {children}
            </main>
            <SiteFooter />
          </MotionProvider>
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
