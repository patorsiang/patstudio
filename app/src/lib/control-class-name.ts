import { classNames } from "@/lib/classnames";

/**
 * A pill toggle that shows its pressed state: the nav's language and theme
 * controls, and the post tag filter. Pair it with aria-pressed (or
 * aria-current on a link) so the state isn't carried by colour alone.
 */
export function controlClassName(active: boolean) {
  return classNames(
    "inline-flex h-10 min-w-12 items-center justify-center rounded-full border px-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:active:translate-y-px",
    active
      ? "border-(--color-accent) bg-(--color-accent) text-(--color-on-accent)"
      : "border-(--color-border-strong) bg-(--color-surface) text-foreground hover:border-(--color-accent)",
  );
}
