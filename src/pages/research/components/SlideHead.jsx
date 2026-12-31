import React from "react";
import { DecodeText, Sticker } from "../lib/motion";
import { AsciiTitle } from "./AsciiTitle";

/**
 * Title row of a slide: big index numeral, a kicker that decodes, the
 * title in block lettering (the real heading text stays for screen
 * readers), and pixel sticker tags with a meta line, or (`aside`) a few
 * lines of text in their place.
 */
export function SlideHead({ index, kicker, title, lines, accent, tags = [], meta, aside }) {
  return (
    <header className="rs-head">
      <div className="rs-head__index" aria-hidden="true">
        {index}
      </div>
      <div className="rs-head__main">
        <p className="rs-label rs-kick rs-head__kicker">
          <DecodeText text={kicker} />
        </p>
        <h2 className="rs-head__title">
          <span className="rs-sr">{title}</span>
          <AsciiTitle lines={lines} accent={accent} later />
        </h2>
      </div>
      {aside && <div className="rs-head__side rs-head__side--text">{aside}</div>}
      {!aside && (tags.length > 0 || meta) && (
        <div className="rs-head__side">
          <div className="rs-head__tags">
            {tags.map((t, i) => (
              <Sticker key={t} delay={380 + i * 110} tone={i === 0 ? undefined : "#d7f2dd"} back={i % 2 === 1}>
                {t}
              </Sticker>
            ))}
          </div>
          {meta && <p className="rs-head__meta">{meta}</p>}
        </div>
      )}
    </header>
  );
}
