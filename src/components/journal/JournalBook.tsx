"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { cx, PageFrame } from "./PageFrame";
import type { TripBlock } from "./JournalPages";
import styles from "./journal.module.css";

// The journal on screen: a toolbar, then the A5 pages. One pin's journal is
// one section; the whole-collection book (My pins → Printable journal) is a
// cover, a contents page and one section per pin. The cover and map pages
// come ready-made from the server; the trips are measured here once the
// fonts have loaded, then dealt onto as many pages as they need. Printing
// (Save as PDF) prints exactly these pages, one per sheet of A5.

// The room for trips on a page: 794 px tall, less 48 px at the top and the
// footer and "more on the next page" line at the bottom.
const PAGE_ROOM = 640;
// Lines on a contents page.
const CONTENTS_PER_PAGE = 18;

type Paper = "dots" | "lines" | "plain";
const PAPERS: { value: Paper; label: string }[] = [
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
  { value: "plain", label: "Plain" },
];

export type BookPage = { content: ReactNode; turnOver?: string };

export type BookSection = {
  key: string;
  /** In the page footers, and on the contents page. */
  title: string;
  /** e.g. "No. 12", before the title on the contents page. */
  label?: string;
  /** Pages before the trips (the cover, the map), in order. */
  fixedPages: BookPage[];
  blocks: TripBlock[];
  endPage: ReactNode;
};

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

type Laid = { key: string; footer: string; turnOver?: string; grow?: boolean; content: ReactNode };

/**
 * Numbers the pages: the front pages, the contents, then each section, which
 * in a book of several starts on a right-hand (odd) page, after a blank page
 * if need be. Returns each section's first page number, and whether a blank
 * page goes before it.
 */
export function bookLayout(front: number, contents: number, sectionLengths: number[]): { starts: number[]; blanksBefore: boolean[] } {
  let n = front + contents + 1;
  const starts: number[] = [];
  const blanksBefore: boolean[] = [];
  for (const length of sectionLengths) {
    const blank = sectionLengths.length > 1 && n % 2 === 0;
    if (blank) n++;
    blanksBefore.push(blank);
    starts.push(n);
    n += length;
  }
  return { starts, blanksBefore };
}

export function JournalBook({
  backHref,
  backLabel,
  front,
  sections,
  tripsHeading,
  contentsTitle,
}: {
  backHref: string;
  backLabel: string;
  /** Pages before everything else, such as the collection's cover. */
  front?: { title: string; pages: BookPage[] };
  sections: BookSection[];
  tripsHeading: ReactNode;
  /** With a title, a contents page lists the sections. */
  contentsTitle?: string;
}) {
  const [paper, setPaper] = useState<Paper>("dots");
  const [laidOut, setLaidOut] = useState<number[][][] | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    // Heights depend on the handwriting font, so wait for it.
    document.fonts.ready.then(() => {
      const box = measureRef.current;
      if (cancelled || !box) return;
      const heading = box.querySelector<HTMLElement>("[data-heading]");
      const headingHeight = heading ? heading.getBoundingClientRect().height : 0;
      setLaidOut(
        sections.map((section, s) => {
          const items = [...box.querySelectorAll<HTMLElement>(`[data-section="${s}"] [data-block]`)];
          return dealOntoPages(
            items.map((el) => el.getBoundingClientRect().height),
            section.blocks.map((b) => b.keepWithNext),
            headingHeight
          );
        })
      );
    });
    return () => {
      cancelled = true;
    };
  }, [sections]);

  const groupsOf = (s: number) => laidOut?.[s] ?? [sections[s].blocks.map((_, i) => i)];
  const frontPages = front?.pages ?? [];
  const contentsPages = contentsTitle ? Math.ceil(sections.length / CONTENTS_PER_PAGE) : 0;
  const { starts, blanksBefore } = bookLayout(
    frontPages.length,
    contentsPages,
    sections.map((section, s) => section.fixedPages.length + groupsOf(s).length + 1)
  );

  const pages: Laid[] = [];
  frontPages.forEach((page, i) => pages.push({ key: `front-${i}`, footer: front!.title, turnOver: page.turnOver, content: page.content }));
  for (let c = 0; c < contentsPages; c++) {
    const entries = sections.slice(c * CONTENTS_PER_PAGE, (c + 1) * CONTENTS_PER_PAGE);
    pages.push({
      key: `contents-${c}`,
      footer: front?.title ?? contentsTitle!,
      content: (
        <>
          <h2 className={styles.pageTitle}>{c === 0 ? contentsTitle : `${contentsTitle} (continued)`}</h2>
          <ol className={styles.contents}>
            {entries.map((section, i) => (
              <li key={section.key} className={styles.contentsEntry}>
                {section.label && <span className={styles.contentsLabel}>{section.label}</span>}
                <span className={styles.contentsTitle}>{section.title}</span>
                <span aria-hidden="true" className={styles.contentsDots} />
                <span className={styles.contentsPage}>{laidOut ? starts[c * CONTENTS_PER_PAGE + i] : "…"}</span>
              </li>
            ))}
          </ol>
        </>
      ),
    });
  }
  sections.forEach((section, s) => {
    if (blanksBefore[s]) pages.push({ key: `${section.key}-blank`, footer: front?.title ?? section.title, content: null });
    section.fixedPages.forEach((page, i) =>
      pages.push({ key: `${section.key}-fixed-${i}`, footer: section.title, turnOver: page.turnOver, content: page.content })
    );
    const groups = groupsOf(s);
    groups.forEach((group, g) =>
      pages.push({
        key: `${section.key}-trips-${g}`,
        footer: section.title,
        grow: !laidOut,
        turnOver: g < groups.length - 1 ? "more on the next page →" : undefined,
        content: (
          <>
            {g === 0 && tripsHeading}
            <div className={styles.trips} style={g > 0 ? { marginTop: 0 } : undefined}>
              {group.map((i) => (
                <div key={section.blocks[i].key}>{section.blocks[i].node}</div>
              ))}
            </div>
          </>
        ),
      })
    );
    pages.push({ key: `${section.key}-end`, footer: section.title, content: section.endPage });
  });

  return (
    <div className={cx(styles.book, paper === "dots" && styles.dots, paper === "lines" && styles.lines)}>
      <div className={styles.toolbar}>
        <Link href={backHref} className={styles.backLink}>
          ← {backLabel}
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
        <button type="button" onClick={() => window.print()} disabled={!laidOut} className={styles.printButton}>
          {laidOut ? "Save as PDF" : "Laying out pages…"}
        </button>
        <p className={styles.toolbarNote}>
          {laidOut && pages.length > 12 && <>{pages.length} pages. </>}
          In the print window, choose <strong>Save as PDF</strong>. The page size (A5, 5.8 × 8.3 in) is already set.
          Preview for admins: this will be part of a paid plan.
        </p>
      </div>

      <div className={styles.pages}>
        {pages.map((page, i) => (
          <PageFrame key={page.key} n={i + 1} title={page.footer} turnOver={page.turnOver} grow={page.grow}>
            {page.content}
          </PageFrame>
        ))}
      </div>

      {/* The same blocks at the same width, off screen, to measure them. */}
      <div ref={measureRef} aria-hidden="true" className={styles.measure}>
        <div data-heading="" style={{ paddingBottom: 22 }}>
          {tripsHeading}
        </div>
        {sections.map((section, s) => (
          <div key={section.key} data-section={s}>
            {section.blocks.map((b) => (
              <div key={b.key} data-block="">
                {b.node}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
