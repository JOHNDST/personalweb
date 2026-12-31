// Every stylesheet of the site, in the order the cascade relies on.
//
// The pages are fetched on demand (app/pages.js), but their styles are not:
// sheets written for one page also style the others (the Home sheet's
// `section` rule, the Research sheet's `::selection`, ...), and index.css
// and pixel-ui.css have to come after the page sheets to win over them.
// Imported here, ahead of everything else, they stay one file in this
// order whichever page is opened first. A new page's sheet joins the list.
import "./bootstrap.used.css";
import "../pages/home/style.css";
import "../pages/portfolio/style.css";
import "../components/paper/paper.css";
import "../pages/portfolio/card.css";
import "../pages/contact/style.css";
import "../pages/about/style.css";
import "../components/retro/retro.css";
import "../pages/news/style.css";
import "../pages/research/style.css";
import "../components/citygame/citygame.css";
import "../pages/publications/style.css";
import "../components/socialicons/style.css";
import "../components/markdown.css";
import "../header/style.css";
import "../app/App.css";
import "../index.css";
import "./pixel-ui.css";
