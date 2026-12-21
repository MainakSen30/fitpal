import type { Metadata } from "next";
import localFont from "next/font/local";
import { MotionProvider } from "@/components/motion-provider";
import { Navbar } from "@/components/navbar";
import { SiteFooter } from "@/components/site-footer";
import { SmoothScrollProvider } from "@/components/smooth-scroll-provider";
import "lenis/dist/lenis.css";
import "./globals.css";

// Self-hosted latin subsets. Remote next/font/google fetching fails
// intermittently under Turbopack on cold builds (and inside Docker), so the
// fonts live in the repository instead. All three are variable fonts.
const spaceGrotesk = localFont({
  src: "./fonts/space-grotesk-latin.woff2",
  weight: "500 700",
  variable: "--font-space-grotesk",
  display: "swap",
});

const ibmPlexSans = localFont({
  src: "./fonts/ibm-plex-sans-latin.woff2",
  weight: "400 600",
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "500 700",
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
      <body className="bg-canvas text-text-primary antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <SmoothScrollProvider>
          <noscript>
            <style>{`[data-motion-reveal]{opacity:1!important;transform:none!important}`}</style>
          </noscript>
          <MotionProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-100 focus:border-[3px] focus:border-border-strong focus:bg-accent-primary focus:px-4 focus:py-3 focus:font-mono focus:text-xs focus:font-bold focus:uppercase focus:tracking-[0.05em] focus:text-on-accent-primary"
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
