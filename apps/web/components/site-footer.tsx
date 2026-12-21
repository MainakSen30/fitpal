"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { FitPalMark } from "@/components/fitpal-mark";
import { useEditorialMotion } from "@/lib/motion-system";

const footerLinks: Record<string, { label: string; href: string }[]> = {
  "/": [
    { label: "Features", href: "/features/workout-logging" },
    { label: "Download", href: "#download" },
  ],
  "/features/workout-logging": [{ label: "Next: Custom Routines →", href: "/features/routines" }],
  "/features/routines": [{ label: "Next: Complete Logbook →", href: "/features/logbook" }],
  "/features/logbook": [
    { label: "← Routines", href: "/features/routines" },
    { label: "Weekly Progress →", href: "/features/progress" },
  ],
  "/features/progress": [
    { label: "← Logbook", href: "/features/logbook" },
    { label: "Rest Timer →", href: "/features/rest-timer" },
  ],
  "/features/rest-timer": [
    { label: "← Progress", href: "/features/progress" },
    { label: "Offline Ready →", href: "/features/offline-sync" },
  ],
  "/features/offline-sync": [
    { label: "← Rest Timer", href: "/features/rest-timer" },
    { label: "Home →", href: "/" },
  ],
};

export function SiteFooter() {
  const pathname = usePathname();
  const links = footerLinks[pathname];
  const { section, viewport } = useEditorialMotion();

  if (!links) return null;

  return (
    <motion.footer
      key={pathname}
      data-motion-reveal
      variants={section}
      initial="hidden"
      whileInView="visible"
      viewport={viewport}
      className="border-t-[3px] border-border-strong bg-surface-1"
    >
      <div className="container-editorial py-10 lg:py-12">
        <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <FitPalMark className="h-9 w-9" />
            <span className="font-display text-xl font-bold uppercase leading-none tracking-[-0.03em] text-text-primary">
              FitPal
            </span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {links.map(({ label, href }) => (
              <Link
                key={`${href}-${label}`}
                href={href}
                className="type-label border-b-[3px] border-transparent pb-1 text-text-secondary transition-colors hover:border-accent-primary hover:text-text-primary"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="mt-8 border-t-2 border-border-subtle pt-5">
          <p className="type-caption text-text-muted">© 2026 FitPal Inc.</p>
        </div>
      </div>
    </motion.footer>
  );
}
