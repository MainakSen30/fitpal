"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { useEditorialMotion } from "@/lib/motion-system";

type FeatureIntroProps = {
  title: ReactNode;
  body: string;
  layout?: "stacked" | "split" | "centered";
};

export function FeatureIntro({ title, body, layout = "stacked" }: FeatureIntroProps) {
  const { item, stagger } = useEditorialMotion();

  if (layout === "split") {
    return (
      <motion.div
        variants={stagger}
        initial="hidden"
        animate="visible"
        className="grid gap-8 lg:grid-cols-12 lg:items-end lg:gap-16"
      >
        <div className="lg:col-span-8">
          <motion.h1 data-motion-reveal variants={item} className="type-display-xl max-w-4xl">
            {title}
          </motion.h1>
        </div>
        <motion.p data-motion-reveal variants={item} className="type-body-lg max-w-md lg:col-span-4 lg:pb-2">
          {body}
        </motion.p>
      </motion.div>
    );
  }

  if (layout === "centered") {
    return (
      <motion.div variants={stagger} initial="hidden" animate="visible" className="text-center">
        <motion.h1 data-motion-reveal variants={item} className="type-display-xl mx-auto max-w-5xl">
          {title}
        </motion.h1>
        <motion.p data-motion-reveal variants={item} className="type-body-lg mx-auto mt-7 max-w-xl">
          {body}
        </motion.p>
      </motion.div>
    );
  }

  return (
    <motion.div variants={stagger} initial="hidden" animate="visible">
      <motion.h1 data-motion-reveal variants={item} className="type-display-xl max-w-3xl">
        {title}
      </motion.h1>
      <motion.p data-motion-reveal variants={item} className="type-body-lg mt-7 max-w-xl">
        {body}
      </motion.p>
    </motion.div>
  );
}
