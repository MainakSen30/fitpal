"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEditorialMotion } from "@/lib/motion-system";

type CtaAction = { label: string; href: string };

export function SiteCta({
  actions,
  id,
  className = "",
}: {
  actions: CtaAction[];
  id?: string;
  className?: string;
}) {
  const { section, viewport } = useEditorialMotion();

  return (
    <motion.section
      id={id}
      data-motion-reveal
      variants={section}
      initial="hidden"
      whileInView="visible"
      viewport={viewport}
      className={`scroll-mt-24 pb-20 lg:pb-28 ${className}`}
    >
      <div className="container-editorial">
        <div className="border-[3px] border-border-strong bg-surface-1 p-6 shadow-[6px_6px_0_var(--shadow-color)] sm:p-10 lg:p-14">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl">
              <h2 className="type-headline">Ready to start your journey?</h2>
              <p className="type-body mt-3">Download FitPal and track every rep towards your goals.</p>
            </div>
            <div className="flex flex-shrink-0 flex-col gap-3 sm:flex-row">
              {actions.map((action, index) => (
                <Link
                  key={`${action.href}-${action.label}`}
                  href={action.href}
                  className={`${index === 0 ? "button-primary" : "button-secondary"} px-6 py-3`}
                >
                  {action.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
