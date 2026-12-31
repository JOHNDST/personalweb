import React from 'react';
import { PxIcon } from '../PxIcon';
import './retro.css';

/**
 * A pixel-art dialog window: notched frame with a hard shadow, a title bar
 * in the label face, and either a drawn close button or the three window
 * squares. Frames come from styles/pixel-ui.css + lib/pixelFrames.js.
 */
export const RetroWindow = ({ title, children, style, className = "", onClose }) => {
  return (
    <div className={`retro-window ${className}`} style={style}>
      <div className="retro-window__bar">
        <span className="retro-window__title">{title}</span>
        {onClose ? (
          <button type="button" className="retro-window__close" onClick={onClose} aria-label="Close">
            <PxIcon name="close" />
          </button>
        ) : (
          <span className="px-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      <div className="retro-window__body">
        {children}
      </div>
    </div>
  );
};
