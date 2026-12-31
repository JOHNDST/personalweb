import React from "react";
import "./style.css";
import { socialprofils } from "../../content_option";
import { PxIcon } from "../PxIcon";

// Profile links. The three in use have pixel icons; the others fall back
// to a short tag until they get one.
const LINKS = [
  { key: "twitter", tag: "X", name: "Twitter" },
  { key: "github", icon: "github", name: "GitHub" },
  { key: "google", icon: "scholar", name: "Google Scholar" },
  { key: "linkedin", icon: "linkedin", name: "LinkedIn" },
  { key: "youtube", tag: "YT", name: "YouTube" },
  { key: "twitch", tag: "TV", name: "Twitch" },
];

export const Socialicons = (params) => {
  return (
    <div className="stick_follow_icon">
      <ul>
        {LINKS.filter((l) => socialprofils[l.key]).map((l) => (
          <li key={l.key}>
            {l.icon ? (
              <a className="px-social" href={socialprofils[l.key]} aria-label={l.name} title={l.name}>
                <PxIcon name={l.icon} scale={2} />
              </a>
            ) : (
              <a className="px-chip" href={socialprofils[l.key]} aria-label={l.name} title={l.name}>
                {l.tag}
              </a>
            )}
          </li>
        ))}
      </ul>
      <p>Follow Me</p>
    </div>
  );
};
