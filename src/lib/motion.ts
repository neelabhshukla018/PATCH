import type { Transition, Variants } from "framer-motion";

export const PATCH_EASE = [0.22, 1, 0.36, 1] as const;

export const patchTransition: Transition = {
  duration: 0.55,
  ease: PATCH_EASE,
};

export const viewportOnce = {
  once: true,
  amount: 0.18,
} as const;

export const fadeUpVariant: Variants = {
  hidden: { opacity: 0, y: 18 },
  visible: (delay = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.5,
      delay,
      ease: PATCH_EASE,
    },
  }),
};

export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.08,
    },
  },
};

export const subtleScaleVariant: Variants = {
  hidden: { opacity: 0, scale: 0.985 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: {
      duration: 0.55,
      ease: PATCH_EASE,
    },
  },
};
