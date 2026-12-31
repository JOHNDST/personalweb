import React, { useState } from "react";
import "./style.css";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { dataportfolio, meta } from "../../content_option";
import { PaperHeader, Reveal } from "../../components/paper";
import { ProjectCard } from "./ProjectCard";

export const Portfolio = () => {
  const [selectedTag, setSelectedTag] = useState("All");

  // Extract unique tags
  const allTags = ["All", ...new Set(dataportfolio.flatMap(item =>
    item.tag ? item.tag.split(";").map(t => t.trim()) : []
  ))];

  // Filter projects
  const filteredPortfolio = selectedTag === "All"
    ? dataportfolio
    : dataportfolio.filter(item => {
        if (!item.tag) return false;
        const tags = item.tag.split(";").map(t => t.trim());
        return tags.includes(selectedTag);
      });

  const awards = dataportfolio.filter((d) => d.award && d.award.trim()).length;

  return (
    <HelmetProvider>
      <div className="pp pf-page">
        <Helmet>
          <meta charSet="utf-8" />
          <title>Portfolio | {meta.title}</title>
          <meta name="description" content={meta.description} />
        </Helmet>

        <PaperHeader
          kicker={`DESIGN · ${dataportfolio.length} PROJECTS · ${awards} AWARDS`}
          title="Portfolio"
          lines={["PORTFOLIO"]}
          meta="Landscape and architectural design cases"
        >
          <div className="pf-filters" role="group" aria-label="Filter projects">
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`pf-filter${selectedTag === tag ? " is-on" : ""}`}
                aria-pressed={selectedTag === tag}
                onClick={() => setSelectedTag(tag)}
              >
                {tag.replace("#", "")}
              </button>
            ))}
          </div>
        </PaperHeader>

        <div className="pf-body">
          {/* one size of card; the number is the project's place in the full list */}
          <div className="pf-grid">
            {filteredPortfolio.map((data, i) => (
              <Reveal key={data.title} className="pf-cell" delay={(i % 3) * 90}>
                <ProjectCard data={data} number={dataportfolio.indexOf(data) + 1} total={dataportfolio.length} />
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </HelmetProvider>
  );
};
