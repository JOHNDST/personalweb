import React, { Suspense, useEffect, useState, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./markdown.css";
import rehypeRaw from "rehype-raw";
import { Link } from "react-router-dom";
import { Project3DView } from "../app/pages";
import { RetroWindow } from "./retro/RetroWindow";
import { PxIcon } from "./PxIcon";
import ContentImage from "./ContentImage";
import { LIGHTING, articleText, loadArticle, preloadFile } from "../lib/projectFiles";

export default function MarkdownPage({ file, modelUrl, modelOriginal, project }) {
  // the article was asked for when the link to this page was followed, and is often here already
  const [content, setContent] = useState(() => articleText(file) || "");
  const [showModel, setShowModel] = useState(true);

  // Absolute URL & dir of the MD file (includes /personalweb if you use basename)
  const mdUrl = useMemo(() => new URL(file, window.location.origin), [file]);
  const mdDir = useMemo(() => mdUrl.pathname.replace(/[^/]+$/, ""), [mdUrl]);

  useEffect(() => {
    loadArticle(file)
      .then(setContent)
      .catch(e => {
        console.error("Failed to load markdown:", e);
        setContent("# 404\nFile not found.");
      });
  }, [file]);

  // The model and the map that lights it are fetched by the 3D viewer once
  // its code has arrived; asked for here, they arrive alongside that code.
  if (modelUrl && showModel) {
    preloadFile(modelUrl);
    preloadFile(LIGHTING);
  }

  // Reset showModel when modelUrl changes (e.g. navigating between projects)
  useEffect(() => {
    if (modelUrl) {
      setShowModel(true);
    }
  }, [modelUrl]);

  const MarkdownContent = () => (
    <div className="markdown-body pp-clear" style={modelUrl && showModel ? { maxWidth: '100%', padding: '40px', margin: 0 } : {}}>
      <div style={{ marginBottom: "20px" }}>
        <Link to="/portfolio" className="md-back">
          <PxIcon name="arrow-l" /> Back to Portfolio
        </Link>
      </div>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          img(props) {
            let { src = "" } = props;
            const isHttp = /^https?:\/\//i.test(src);
            const isAbsRoot = src.startsWith("/");

            // Resolve relative to the MD file directory; do NOT add PUBLIC_URL here
            let finalSrc = src;
            if (!isHttp && !isAbsRoot) {
              finalSrc = new URL(src, window.location.origin + mdDir).pathname;
            } else if (isAbsRoot) {
              // already absolute (e.g., /content/...), leave it as-is
              finalSrc = src;
            }

            return <ContentImage {...props} src={finalSrc} />;
          },
    
        }}
        skipHtml={false}
      >
        {content}
      </ReactMarkdown>
    </div>
  );

  if (modelUrl && showModel) {
    return (
      <div className="split-layout" style={{ display: 'flex', height: '90vh', width: '100vw', overflow: 'hidden', paddingTop: '30px', paddingLeft: '30px' }}>
        <div className="model-window" style={{ flex: '1', height: '90%', position: 'relative', padding: '20px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', minWidth: '250px' }}>
           <RetroWindow 
              title="3D Model View" 
              onClose={(e) => {
                e.stopPropagation();
                setShowModel(false);
              }}
              style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
           >
              <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
                {/* the viewer's bundle (three.js) arrives on its own; until
                    then the window shows what the viewer shows while the
                    model itself loads */}
                <Suspense
                  fallback={
                    <div style={{ width: '100%', height: '100%', background: 'white', display: 'grid', placeItems: 'center' }}>
                      <div style={{ color: 'black', fontFamily: 'monospace' }}>LOADING...</div>
                    </div>
                  }
                >
                  <Project3DView modelUrl={modelUrl} fallbackUrl={modelOriginal} />
                </Suspense>
                
                {/* Instructions */}
                <div className="gm-box gm-hud" style={{
                  position: 'absolute',
                  top: '8px',
                  left: '8px',
                  pointerEvents: 'none',
                  zIndex: 10
                }}>
                  Left Click: Rotate<br/>
                  Right Click: Pan<br/>
                  Scroll: Zoom
                </div>

                {/* Credits */}
                {project && project.authors && (
                  <div className="gm-box gm-hud" style={{
                    position: 'absolute',
                    bottom: '8px',
                    right: '8px',
                    pointerEvents: 'none',
                    textAlign: 'right',
                    zIndex: 10,
                    maxWidth: '260px'
                  }}>
                    <strong>CREDITS</strong><br/>
                    {project.authors}
                  </div>
                )}
              </div>
           </RetroWindow>
        </div>
        <div className="content-scroll" style={{ flex: '1', height: '100%', overflowY: 'auto', minWidth: '300px' }}>
           <MarkdownContent />
        </div>
        <style>{`
          @media (max-width: 768px) {
            .split-layout {
              flex-direction: column !important;
              height: auto !important;
              overflow: auto !important;
              padding-top: 80px !important; /* More space on mobile for header */
              padding-left: 0 !important;
              /* 100vw ignores the body's 10px decorative side borders, so it
                 overflows by 20px and the page scrolls sideways on a phone. */
              width: 100% !important;
            }
            .model-window {
              height: 50vh !important;
              flex: none !important;
              min-width: 0 !important;
              padding: 12px !important;
            }
            .content-scroll {
              height: auto !important;
              flex: none !important;
              overflow: visible !important;
              min-width: 0 !important;
            }
            /* The inline override that widens the article beside the model
               keeps a 40px pad, which is too much once stacked. */
            .content-scroll .markdown-body {
              padding: 20px !important;
            }
          }
        `}</style>
      </div>
    );
  }

  return <MarkdownContent />;
}
