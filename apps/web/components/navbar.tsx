"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import { FitPalMark } from "@/components/fitpal-mark";
import { useEditorialMotion } from "@/lib/motion-system";

const features = [
  { name: "Workout Logging", href: "/features/workout-logging" },
  { name: "Routines", href: "/features/routines" },
  { name: "Logbook & PRs", href: "/features/logbook" },
  { name: "Weekly Progress", href: "/features/progress" },
  { name: "Rest Timer", href: "/features/rest-timer" },
  { name: "Offline Ready", href: "/features/offline-sync" },
];

export function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const downloadHref = pathname === "/" ? "#download" : "/#download";
  const { intro } = useEditorialMotion();

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <motion.header
      data-motion-reveal
      variants={intro}
      initial="hidden"
      animate="visible"
      className="fixed inset-x-0 top-0 z-50 border-b-[3px] border-border-strong bg-canvas"
    >
      <div className="container-editorial flex h-16 items-stretch justify-between gap-4">
        <Link href="/" aria-label="FitPal home" className="flex flex-shrink-0 items-center gap-3 pr-1">
          <FitPalMark className="h-9 w-9" />
          <span className="font-display text-xl font-bold uppercase leading-none tracking-[-0.03em] text-text-primary">
            FitPal
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden items-stretch xl:flex">
          {features.map(({ name, href }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`type-label flex min-h-16 items-center border-l-[3px] border-border-strong px-4 transition-colors ${
                  active
                    ? "bg-accent-primary text-on-accent-primary"
                    : "text-text-secondary hover:bg-accent-highlight hover:text-on-accent-highlight"
                }`}
              >
                {name}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-shrink-0 items-center gap-3">
          <Link href={downloadHref} className="button-primary hidden px-5 py-3 md:inline-flex">
            Get the App
          </Link>

          <button
            ref={triggerRef}
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            onClick={() => setOpen((value) => !value)}
            className="flex h-12 w-12 items-center justify-center border-[3px] border-border-strong bg-canvas text-text-primary transition-colors hover:bg-accent-primary hover:text-on-accent-primary xl:hidden"
          >
            {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div
        id="mobile-navigation"
        data-lenis-prevent
        aria-hidden={!open}
        className={`absolute inset-x-0 top-full border-b-[3px] border-border-strong bg-canvas transition-[opacity,transform,visibility] duration-150 ease-[var(--ease-editorial)] [transition-behavior:allow-discrete] xl:hidden ${
          open ? "visible translate-y-0 opacity-100" : "pointer-events-none invisible -translate-y-2 opacity-0"
        }`}
      >
        <nav aria-label="Mobile primary" className="container-editorial py-4">
          {features.map(({ name, href }, index) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`flex min-h-14 items-center justify-between gap-4 border-b-2 border-border-subtle px-1 transition-colors ${
                  active ? "text-text-primary" : "text-text-secondary hover:text-text-primary"
                }`}
              >
                <span className="type-item">{name}</span>
                <span
                  className={`type-caption flex h-7 w-7 items-center justify-center border-2 ${
                    active
                      ? "border-border-strong bg-accent-primary text-on-accent-primary"
                      : "border-border-subtle text-text-muted"
                  }`}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
              </Link>
            );
          })}
          <Link href={downloadHref} onClick={() => setOpen(false)} className="button-primary mt-5 w-full px-5 py-4">
            Get the App
          </Link>
        </nav>
      </div>
    </motion.header>
  );
}
