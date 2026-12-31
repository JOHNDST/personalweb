import React, { useState } from 'react';
import './style.css';
import { Helmet, HelmetProvider } from 'react-helmet-async';
import { researchdata, meta } from '../../content_option';
import { CountUp, DitherImage, PanelBar, PaperHeader, Reveal } from '../../components/paper';
import { parseCitation } from '../research/lib/journals';
import localCovers from './covers.json';
import { PxIcon } from '../../components/PxIcon';

const ME = "Yuxiang Dong";

// Covers are served from small local copies (public/covers, made by
// scripts/fetch-covers.js and listed in covers.json by original URL).
// A paper added later without a local copy falls back to the image proxy.
function coverSrc(url) {
  if (!url) return null;
  if (localCovers[url]) return `${process.env.PUBLIC_URL}/${localCovers[url]}`;
  if (!/^https?:/.test(url)) return url;
  const bare = url.replace(/^https?:\/\//, '');
  return `https://wsrv.nl/?url=${encodeURIComponent(bare)}&w=240&h=320&fit=cover&bg=white&output=jpg`;
}

const Authors = ({ text }) => {
  const parts = (text || '').split(ME);
  return parts.map((p, i) => (
    <React.Fragment key={i}>
      {p}
      {i < parts.length - 1 && <strong className="pp-me">{ME}</strong>}
    </React.Fragment>
  ));
};

function ResearchCard({
  index,
  title,
  authors,
  date,
  abstract,
  coverImage,
  link,
  ditherThreshold = 128
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { journal, year, rest } = parseCitation(date);
  const toggle = () => setIsExpanded((v) => !v);

  return (
    <Reveal
      as="article"
      className={`pp-panel pp-lift pp-dither-host pub-card${isExpanded ? ' is-open' : ''}`}
      // the whole card toggles the abstract, except its links, buttons and the abstract itself
      onClick={(e) => {
        if (e.target.closest('a, button, .pub-card__abstract')) return;
        toggle();
      }}
    >
      <PanelBar label={`${String(index + 1).padStart(2, '0')} · ${journal}`}>
        {year && <span className="pub-card__year">{year}</span>}
      </PanelBar>
      <div className="pub-card__body">
        <div className="pub-card__cover">
          {coverImage && (
            <DitherImage
              src={coverSrc(coverImage)}
              alt={`Cover of ${journal}`}
              width={120}
              height={160}
              threshold={ditherThreshold}
              mode="hover"
            />
          )}
        </div>

        <div className="pub-card__text">
          <h2 className="pub-card__title">{title}</h2>
          <p className="pub-card__authors">
            <Authors text={authors} />
          </p>
          <p className="pub-card__cite">
            <em>{journal}</em>
            {year ? `, ${year}` : ''}
            {rest ? `, ${rest}` : ''}
          </p>

          <div className="pub-card__actions">
            {abstract && (
              <button type="button" className="pp-chip" aria-expanded={isExpanded} onClick={toggle}>
                <PxIcon name={isExpanded ? 'caret-u' : 'caret-d'} />
                {isExpanded ? 'Hide abstract' : 'Abstract'}
              </button>
            )}
            {link && (
              <a className="pp-btn pp-btn--solid pub-card__link" href={link} target="_blank" rel="noopener noreferrer">
                Read full paper <PxIcon name="arrow-ne" />
              </a>
            )}
          </div>

          {isExpanded && abstract && (
            <div className="pub-card__abstract">
              <span className="pub-card__abstract-label">Abstract</span>
              {abstract}
            </div>
          )}
        </div>
      </div>
    </Reveal>
  );
}

const years = researchdata.map((d) => Number(parseCitation(d.date).year)).filter(Boolean);
const span = years.length ? `${Math.min(...years)}–${Math.max(...years)}` : '';
const firstAuthor = researchdata.filter((d) => (d.authors || '').trim().startsWith(ME)).length;
const journals = new Set(researchdata.map((d) => parseCitation(d.date).journal)).size;

export const Publications = () => {
  return (
    <HelmetProvider>
      <div className="pp pub-page">
        <Helmet>
          <meta charSet="utf-8" />
          <title>Publications | {meta.title}</title>
          <meta name="description" content={meta.description} />
        </Helmet>

        <PaperHeader
          kicker={`PUBLICATIONS · ${researchdata.length} PAPERS · ${span}`}
          title="Publications"
          lines={["PUBLICATIONS"]}
          meta="Journal articles · click a paper to read its abstract"
        >
          <div className="pp-stat">
            <span className="pp-stat__value"><CountUp value={researchdata.length} /></span>
            <span className="pp-stat__label">Papers</span>
          </div>
          <div className="pp-stat">
            <span className="pp-stat__value"><CountUp value={firstAuthor} /></span>
            <span className="pp-stat__label">First author</span>
          </div>
          <div className="pp-stat">
            <span className="pp-stat__value"><CountUp value={journals} /></span>
            <span className="pp-stat__label">Journals</span>
          </div>
        </PaperHeader>

        <div className="pub-list">
          {researchdata.map((data, i) => (
            <ResearchCard
              key={i}
              index={i}
              title={data.title}
              authors={data.authors}
              date={data.date}
              abstract={data.abstract}
              coverImage={data.img}
              link={data.link}
              ditherThreshold={data.ditherThreshold}
            />
          ))}
          <p className="pub-eof">[ EOF ]</p>
        </div>
      </div>
    </HelmetProvider>
  );
};
