import type { ReactNode } from "react";
import styles from "./journal.module.css";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** One A5 page. Odd pages are right-hand pages (wider margin on the left). */
export function PageFrame({
  n,
  title,
  turnOver,
  grow,
  children,
}: {
  n: number;
  title: string;
  turnOver?: string;
  grow?: boolean;
  children: ReactNode;
}) {
  const recto = n % 2 === 1;
  return (
    <section className={cx(styles.page, recto ? styles.recto : styles.verso, grow && styles.pageGrow)} aria-label={`Page ${n}`}>
      {children}
      {turnOver && <p className={styles.turnOver}>{turnOver}</p>}
      <footer className={styles.footer}>
        {recto ? (
          <>
            <span>{title}</span>
            <span>{n}</span>
          </>
        ) : (
          <>
            <span>{n}</span>
            <span>{title}</span>
          </>
        )}
      </footer>
    </section>
  );
}
