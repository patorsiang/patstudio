import type { PostSummary } from "@patorsiang/content";

import { TextLink } from "@/components/atoms/TextLink";
import { classNames } from "@/lib/classnames";
import { postExternalLinks } from "@/lib/post-links";

// Worded so the difference reads without explanation: "original" means the
// post started there (canonical), "also" that it started here and was
// cross-posted (#94).
const PREFIX = {
  original: "First published on",
  also: "Also posted on",
} as const;

/**
 * Where else this post exists. Renders nothing when the answer is nowhere,
 * which is the common case - see `lib/post-links.ts` for why these links are
 * an exception to the rule that post UI never leaves the site.
 */
export function PostElsewhere({
  post,
  className,
  title,
}: {
  readonly post: Pick<PostSummary, "canonical" | "elsewhere">;
  readonly className?: string;
  /**
   * The post's title, when the link sits in a list of posts. Without it every
   * card's link is just "Medium" to a screen reader's list of links. The name
   * stays "Medium: <title>", so it starts with the visible text.
   */
  readonly title?: string;
}) {
  const links = postExternalLinks(post);

  if (links.length === 0) return null;

  return (
    <p
      className={classNames(
        "flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-(--color-text-muted)",
        className,
      )}
    >
      {links.map((link) => (
        <span key={link.href}>
          {`${PREFIX[link.kind]} `}
          {/* tap-reach, not a real h-10 box: this row sits under a card's
              tags, and 40px of real height would open a gap there for one
              line of metadata. `inline-block` because ::after anchors to the
              link's own box, and an inline box that wrapped would give it
              only one line fragment to sit over - see PostCard's title. */}
          <TextLink
            href={link.href}
            target="_blank"
            rel="noreferrer"
            aria-label={title ? `${link.label}: ${title}` : undefined}
            className="tap-reach inline-block"
          >
            {link.label}
          </TextLink>
        </span>
      ))}
    </p>
  );
}
