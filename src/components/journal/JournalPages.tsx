import type { ReactNode } from "react";
import type { Journal, JournalPhoto, JournalStop } from "@/lib/journal";
import type { JournalMap as JournalMapData } from "@/lib/journal-map";
import { formatCents } from "@/lib/money";
import { JournalMap } from "./JournalMap";
import { cx } from "./PageFrame";
import styles from "./journal.module.css";

// The pages of the A5 journal. No hooks, so they render on the server. The
// trips are split into pages in the browser (JournalBook), once it knows how
// tall each entry is.

export type Stat = { value: string; label: string };

export function CoverPage({ journal, stats }: { journal: Journal; stats: Stat[] }) {
  const { coverPhoto, title } = journal;
  return (
    <>
      <p className={styles.stamp}>
        Pin journal
        <br />
        No. {journal.pinNumber}
      </p>
      {coverPhoto && (
        <figure className={cx(styles.polaroid, styles.coverPhoto)}>
          <span aria-hidden="true" className={styles.tape} style={{ left: 32, transform: "rotate(-6deg)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element -- private photo route, needs the visitor's cookie */}
          <img src={coverPhoto.src} alt={title} width={108} height={108} />
        </figure>
      )}
      <header className={styles.coverHeader} style={coverPhoto ? { padding: "22px 100px 0 64px" } : { padding: "22px 40px 0" }}>
        <p className={styles.journeyOf}>the journey of</p>
        <h1 className={cx(styles.coverTitle, title.length > 22 && styles.coverTitleLong)}>{title}</h1>
        <svg width="170" height="10" viewBox="0 0 170 10" aria-hidden="true" className={styles.swoosh}>
          <path d="M3 7 C 50 1, 115 1, 167 6" fill="none" stroke="#d06a2e" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <p className={styles.coverMeta}>
          {journal.seriesLine && (
            <>
              {journal.seriesLine}
              <br />
            </>
          )}
          {journal.ownershipLine}
        </p>
      </header>

      <section aria-label="At a glance" className={styles.stats}>
        {stats.map((s) => (
          <p key={s.label + s.value} className={styles.stat}>
            <strong>{s.value}</strong>
            {s.label}
          </p>
        ))}
      </section>

      {journal.description && (
        <section className={styles.about} style={journal.price ? { maxHeight: 150, overflow: "hidden" } : undefined}>
          <h2 className={styles.kicker}>About this pin</h2>
          <p className={styles.hand}>{journal.description}</p>
        </section>
      )}

      {journal.price && (
        <section aria-label="Price and value" className={styles.priceBox}>
          <h2 className={styles.kicker}>Price &amp; value</h2>
          {journal.price.paidCents !== null && (
            <p>
              Paid <strong>{formatCents(journal.price.paidCents)}</strong>
            </p>
          )}
          {journal.price.valueCents !== null && (
            <p>
              Value <strong>{formatCents(journal.price.valueCents)}</strong>
            </p>
          )}
        </section>
      )}
    </>
  );
}

// More stops than this, and the route line under the map is shortened.
const ROUTE_LIMIT = 12;

export function MapPage({ map, stops, subtitle }: { map: JournalMapData; stops: JournalStop[]; subtitle: string }) {
  const mapped = stops.filter((s) => s.at);
  const hidden = stops.length - mapped.length;
  const shown: (JournalStop | null)[] =
    mapped.length > ROUTE_LIMIT ? [...mapped.slice(0, ROUTE_LIMIT - 3), null, ...mapped.slice(-2)] : mapped;
  const flat = map.main.kind === "flat";
  return (
    <>
      <h2 className={styles.pageTitle}>Where it wandered</h2>
      <p className={styles.mapSubtitle}>{subtitle}</p>

      {flat ? (
        <figure className={styles.mapFrame}>
          <span aria-hidden="true" className={styles.tape} style={{ left: 22, transform: "rotate(-6deg)" }} />
          <span aria-hidden="true" className={cx(styles.tape, styles.tapeTeal)} style={{ right: 22, transform: "rotate(5deg)" }} />
          <JournalMap panel={map.main} />
        </figure>
      ) : (
        <JournalMap panel={map.main} className={styles.globe} />
      )}

      {map.closeUp && (
        <figure className={styles.mapFrame}>
          <span aria-hidden="true" className={styles.tape} style={{ left: 22, transform: "rotate(-6deg)" }} />
          <span aria-hidden="true" className={cx(styles.tape, styles.tapeTeal)} style={{ right: 22, transform: "rotate(5deg)" }} />
          <figcaption>{map.closeUp.title}</figcaption>
          <JournalMap panel={map.closeUp.panel} />
        </figure>
      )}

      <p className={styles.route}>
        {shown.map((s, i) => (
          <span key={s ? s.key : "gap"} className={styles.routeStop}>
            {i > 0 && (
              <span aria-hidden="true" className={styles.routeArrow}>
                →
              </span>
            )}
            {s ? (
              <>
                <span aria-hidden="true" className={styles.dot}>
                  {s.n}
                </span>
                {s.name}
              </>
            ) : (
              "…"
            )}
          </span>
        ))}
      </p>
      <p className={styles.mapNote}>
        {hidden > 0 && `${hidden === 1 ? "1 private stop isn't" : `${hidden} private stops aren't`} on the map. `}
        Drawn from each stop&apos;s location. Miles are as the crow flies.
      </p>
    </>
  );
}

export function TripsHeading() {
  return <h2 className={styles.pageTitle}>The trips</h2>;
}

export type TripBlock = { key: string; node: ReactNode; keepWithNext: boolean };

/**
 * Each stop as a run of blocks: its heading, each paragraph of its note,
 * then its photos two to a row. The browser fits whole blocks onto pages, so
 * a long note can carry on over a page, but a heading is never left alone at
 * the bottom of one.
 */
export function tripBlocks(stops: JournalStop[]): TripBlock[] {
  return stops.flatMap((stop, i) => {
    const first = i === 0;
    const last = i === stops.length - 1;
    const paragraphs = stop.note
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    const rows: JournalPhoto[][] = [];
    for (let p = 0; p < stop.photos.length; p += 2) rows.push(stop.photos.slice(p, p + 2));
    const line = last ? null : styles.line;
    const blocks: TripBlock[] = [
      {
        key: `${stop.key}-head`,
        keepWithNext: paragraphs.length + rows.length > 0,
        node: (
          <div
            className={cx(
              styles.block,
              first ? styles.headFirst : styles.head,
              first ? !last && styles.lineFromMarker : last ? styles.lineToMarker : styles.line
            )}
          >
            <p className={styles.when}>
              {stop.month}
              <br />
              {stop.year}
            </p>
            <span aria-hidden="true" className={styles.marker}>
              {stop.n}
            </span>
            <h3 className={styles.stopName}>
              {stop.name}
              {stop.verified && (
                <span className={styles.checkedIn}>
                  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" fill="#b8902a" />
                  </svg>
                  Location verified
                </span>
              )}
            </h3>
            <p className={styles.small}>
              {stop.kicker} {stop.place} · {stop.holder}
            </p>
          </div>
        ),
      },
      ...paragraphs.map((text, p) => ({
        key: `${stop.key}-p${p}`,
        keepWithNext: false,
        node: (
          <div className={cx(styles.block, styles.paragraph, line)}>
            <p className={styles.hand}>{text}</p>
          </div>
        ),
      })),
      ...rows.map((row, r) => ({
        key: `${stop.key}-photos${r}`,
        keepWithNext: false,
        node: (
          <div className={cx(styles.block, line)}>
            <div className={styles.photos}>
              {row.map((photo, k) => {
                const tilt = (r + k) % 2 === 0 ? -2 : 2.5;
                return (
                  <figure key={photo.id} className={styles.polaroid} style={{ transform: `rotate(${tilt}deg)` }}>
                    <span
                      aria-hidden="true"
                      className={cx(styles.tape, k % 2 === 1 && styles.tapeTeal)}
                      style={{ left: 48, transform: `rotate(${-tilt * 2}deg)` }}
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element -- private photo route, needs the visitor's cookie */}
                    <img src={photo.src} alt={`Photo from ${stop.name}`} width={140} height={105} />
                  </figure>
                );
              })}
            </div>
          </div>
        ),
      })),
    ];
    return blocks;
  });
}

export function EndPage({ journal }: { journal: Journal }) {
  const last = journal.stops.at(-1);
  return (
    <>
      <h2 className={styles.pageTitle}>Where it is now</h2>
      <div className={styles.nowBox}>
        {journal.now ? (
          <>
            <p className={styles.kicker}>{journal.now.own ? "With me" : `With ${journal.now.holder}`}</p>
            <p className={styles.hand}>{journal.now.place}</p>
            <p className={styles.small}>since {journal.now.monthYear}</p>
          </>
        ) : (
          <>
            <p className={styles.kicker}>Waiting for its next collector</p>
            {last && (
              <>
                <p className={styles.hand}>Last seen in {last.place}</p>
                <p className={styles.small}>{last.monthYear}</p>
              </>
            )}
          </>
        )}
      </div>

      <p className={styles.theEnd}>
        The End <span>(So Far)</span>
      </p>

      <section aria-label="Room to write" className={styles.writeHere}>
        <h2 className={styles.kicker}>Room to write</h2>
        <p className={styles.writeLine}>Next stop:</p>
        <div aria-hidden="true" className={styles.writeLine} />
        <div aria-hidden="true" className={styles.writeLine} />
        <div aria-hidden="true" className={styles.writeLine} />
      </section>
    </>
  );
}

/** The first page of the whole-collection book. */
export function CollectionCoverPage({
  name,
  photoSrc,
  stats,
  span,
}: {
  name: string;
  photoSrc: string | null;
  stats: Stat[];
  /** e.g. "June 2024 – December 2026". */
  span: string;
}) {
  return (
    <>
      {photoSrc && (
        <figure className={cx(styles.polaroid, styles.collectionPhoto)}>
          <span aria-hidden="true" className={styles.tape} style={{ left: 32, transform: "rotate(-6deg)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element -- private photo route, needs the visitor's cookie */}
          <img src={photoSrc} alt="" width={108} height={108} />
        </figure>
      )}
      <header className={styles.collectionCover} style={photoSrc ? undefined : { paddingTop: 110 }}>
        <p className={styles.journeyOf}>the pin collection of</p>
        <h1 className={cx(styles.coverTitle, name.length > 22 && styles.coverTitleLong)}>{name}</h1>
        <svg width="170" height="10" viewBox="0 0 170 10" aria-hidden="true" className={styles.swoosh}>
          <path d="M3 7 C 50 1, 115 1, 167 6" fill="none" stroke="#d06a2e" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <p className={styles.coverMeta}>{span}</p>
      </header>
      <section aria-label="At a glance" className={styles.stats}>
        {stats.map((s) => (
          <p key={s.label + s.value} className={styles.stat}>
            <strong>{s.value}</strong>
            {s.label}
          </p>
        ))}
      </section>
      <p className={styles.collectionNote}>Each pin&apos;s journey starts on its own page, in the order they joined the collection.</p>
    </>
  );
}
