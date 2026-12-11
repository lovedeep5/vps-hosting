import { Activity, Box, ChartNoAxesColumn, Cloud, Database, GitBranch, KeyRound, Mail, PenLine, Workflow, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { AppColor, AppGlyph as GlyphKey } from "@vps/types";

const ICON: Record<GlyphKey, LucideIcon> = {
  pen: PenLine,
  pulse: Activity,
  chart: ChartNoAxesColumn,
  flow: Workflow,
  git: GitBranch,
  lock: KeyRound,
  cloud: Cloud,
  mail: Mail,
  database: Database,
  box: Box,
};

// "paper" flips with the theme, so its icon uses ink; fruit fills are bright in both themes, so dark --on.
const FILL: Record<AppColor, string> = {
  paper: "bg-paper text-ink",
  yellow: "bg-yellow text-on",
  rind: "bg-rind text-on",
  blueberry: "bg-blueberry text-on",
  dragonfruit: "bg-dragonfruit text-on",
  watermelon: "bg-watermelon text-on",
};

/** Square colour block with the app's icon. Tilts on hover of a parent using `whileHover="hover"`. */
export function AppGlyph({ glyph, color, size = 56, className }: { glyph: GlyphKey; color: AppColor; size?: number; className?: string }) {
  const Icon = ICON[glyph] ?? Box;
  return (
    <motion.span
      aria-hidden
      variants={{ hover: { rotate: -8, scale: 1.08 } }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
      className={cn("grid shrink-0 place-items-center", FILL[color], className)}
      style={{ width: size, height: size }}
    >
      <Icon strokeWidth={1.8} style={{ width: size * 0.46, height: size * 0.46 }} />
    </motion.span>
  );
}
