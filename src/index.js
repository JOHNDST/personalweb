import './styles/site';
import React from 'react';
import ReactDOM from "react-dom/client";
import App from './app/App';
import { installPixelFrames } from './lib/pixelFrames';
import { loaderStep } from './lib/loader';
import { preloadOnIntent, preloadPath } from './app/pages';

// The page this visit opens starts downloading now, together with the
// fonts it draws with, rather than once the app has rendered its way to
// it. (A font is otherwise only fetched when text first needs it, and the
// canvas titles and ASCII fields wait for theirs.) Home draws its city in
// the 8px mono face; every other page has a field in the half-width one.
const atHome = /^\/?$/.test(window.location.pathname.slice((process.env.PUBLIC_URL || '').length));
if (document.fonts && document.fonts.load) {
  ['16px "PixelNormal"', '16px "PixelHead"', '16px "PixelHead2"', atHome ? '8px "PixelMono8"' : '16px "PixelMono"'].forEach((font) => {
    document.fonts.load(font).catch(() => {});
  });
}
preloadPath(window.location.pathname);
preloadOnIntent();
loaderStep(1);

// The pixel-art frame images every panel, button and chip uses (as CSS
// variables), written once before the first render.
installPixelFrames();

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
    <App />
);
