import React from "react";
import "./style.css";
import { Helmet, HelmetProvider } from "react-helmet-async";
import Typewriter from "typewriter-effect";
import { introdata, meta } from "../../content_option";
import { Link } from "react-router-dom";
import { AsciiCity } from "../../components/AsciiCity";
import { DecodeText } from "../research/lib/motion";

export const Home = () => {
  const titleStr = introdata.title;
  const bracketIdx = titleStr.indexOf("[");
  const nameMain = bracketIdx >= 0 ? titleStr.slice(0, bracketIdx).trim() : titleStr;
  const nameAlias = bracketIdx >= 0 ? titleStr.slice(bracketIdx).trim() : "";

  return (
    <HelmetProvider>
      <section id="home" className="home home-bg home-enter">
        <Helmet>
          <meta charSet="utf-8" />
          <title>{meta.title}</title>
          <meta name="description" content={meta.description} />
        </Helmet>

        {/* Full-screen ASCII city plan */}
        <div className="bg-scene">
          <AsciiCity />
        </div>

        <div className="scanlines" aria-hidden="true" />

        {/* Text overlay */}
        <div className="home-overlay">
          <div className="intro">
            <h1 className="hero-title">
              <DecodeText className="name-main" text={nameMain} start="mount" delay={150} duration={800} />
              {nameAlias && <span className="name-alias">{nameAlias}</span>}
            </h1>

            <h2 className="hero-role">
              <Typewriter
                options={{
                  strings: [
                    introdata.animated.first,
                    introdata.animated.second,
                    introdata.animated.third,
                  ],
                  autoStart: true,
                  loop: true,
                  deleteSpeed: 10,
                }}
              />
            </h2>

            <p className="hero-desc">
              Research Focus:<mark className="desc-mark">Decision Support</mark> in <mark className="desc-mark">Landscape</mark> and Urban Systems.
            </p>

            <div className="intro_btn-action pb-5">
              <Link to="/portfolio" className="text_2">
                <div id="button_p" className="ac_btn btn">
                  My Portfolio
                </div>
              </Link>
              <Link to="/research">
                <div id="button_h" className="ac_btn btn">
                  My Research
                </div>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </HelmetProvider>
  );
};
