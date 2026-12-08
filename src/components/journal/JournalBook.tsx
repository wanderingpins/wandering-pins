"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { cx, PageFrame } from "./PageFrame";
import type { TripBlock } from "./JournalPages";
import styles from "./journal.module.css";

// The journal on screen: a toolbar, then the A5 pages. The cover and map
// pages come ready-made from the server; the trips are measured here once
// the fonts have loaded, then dealt onto as many pages as they need. Printing
// (Save as PDF) prints exactly these pages, one per sheet of A5.

// The room for trips on a page: 794 px tall, less 48 px at the top and the
// footer and "more on the next page" line at the bottom.
const PAGE_ROOM = 640;

type Paper = "dots" | "lines" | "plain";
const PAPERS: { value: Paper; label: string }[] = [
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
  { value: "plain", label: "Plain" },
];

/** Deals blocks onto pages; a block marked keepWithNext moves with the next one. */
export function dealOntoPages(heights: number[], keepWithNext: boolean[], firstPageUsed: number, room = PAGE_ROOM): number[][] {
  const pages: number[][] = [];
  let page: number[] = [];
  let used = firstPageUsed;
  heights.forEach((height, i) => {
    const needs = height + (keepWithNext[i] && i + 1 < heights.length ? heights[i + 1] : 0);
    if (page.length && used + needs > room) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(i);
    used += height;
  });
  if (page.length) pages.push(page);
  return pages;
}

export function JournalBook({
  title,
  pinHref,
  fixedPages,
  tripsHeading,
  blocks,
  endPage,
}: {
  title: string;
  pinHref: string;
  /** Pages before the trips (the cover, the map), in order. */
  fixedPages: { content: ReactNode; turnOver?: string }[];
  tripsHeading: ReactNode;
  blocks: TripBlock[];
  endPage: ReactNode;
}) {
  const [paper, setPaper] = useState<Paper>("dots");
  const [pages, setPages] = useState<number[][] | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    // Heights depend on the handwriting font, so wait for it.
    document.fonts.ready.then(() => {
      const box = measureRef.current;
      if (cancelled || !box) return;
      const heading = box.querySelector<HTMLElement>("[data-heading]");
      const items = [...box.querySelectorAll<HTMLElement>("[data-block]")];
      const headingHeight = heading ? heading.getBoundingClientRect().height : 0;
      setPages(
        dealOntoPages(
          items.map((el) => el.getBoundingClientRect().height),
          blocks.map((b) => b.keepWithNext),
          headingHeight
        )
      );
    });
    return () => {
      cancelled = true;
    };
  }, [blocks]);

  const groups = pages ?? [blocks.map((_, i) => i)];
  const firstTripPage = fixedPages.length + 1;

  return (
    <div className={cx(styles.book, paper === "dots" && styles.dots, paper === "lines" && styles.lines)}>
      <div className={styles.toolbar}>
        <Link href={pinHref} className={styles.backLink}>
          ← Back to the pin
        </Link>
        <fieldset className={styles.paperChoice}>
          <legend>Paper</legend>
          {PAPERS.map((p) => (
            <button
              key={p.value}
              type="button"
              aria-pressed={paper === p.value}
              onClick={() => setPaper(p.value)}
              className={styles.paperButton}
            >
              {p.label}
            </button>
          ))}
        </fieldset>
        <button type="button" onClick={() => window.print()} disabled={!pages} className={styles.printButton}>
          {pages ? "Save as PDF" : "Laying out pages…"}
        </button>
        <p className={styles.toolbarNote}>
          In the print window, choose <strong>Save as PDF</strong>. The page size (A5, 5.8 × 8.3 in) is already set.
          Preview for admins: this will be part of a paid plan.
        </p>
      </div>

      <div className={styles.pages}>
        {fixedPages.map((page, i) => (
          <PageFrame key={i} n={i + 1} title={title} turnOver={page.turnOver}>
            {page.content}
          </PageFrame>
        ))}
        {groups.map((group, g) => (
          <PageFrame
            key={`trips-${g}`}
            n={firstTripPage + g}
            title={title}
            grow={!pages}
            turnOver={g < groups.length - 1 ? "more on the next page →" : undefined}
          >
            {g === 0 && tripsHeading}
            <div className={styles.trips} style={g > 0 ? { marginTop: 0 } : undefined}>
              {group.map((i) => (
                <div key={blocks[i].key}>{blocks[i].node}</div>
              ))}
            </div>
          </PageFrame>
        ))}
        <PageFrame n={firstTripPage + groups.length} title={title}>
          {endPage}
        </PageFrame>
      </div>

      {/* The same blocks at the same width, off screen, to measure them. */}
      <div ref={measureRef} aria-hidden="true" className={styles.measure}>
        <div data-heading="" style={{ paddingBottom: 22 }}>
          {tripsHeading}
        </div>
        {blocks.map((b) => (
          <div key={b.key} data-block="">
            {b.node}
          </div>
        ))}
      </div>
    </div>
  );
}
