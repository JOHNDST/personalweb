import React from 'react';
import './retro.css';

/** A pixel button with a notched frame; `active` fills it in ink. */
export const RetroButton = ({ children, onClick, className = '', disabled, style, active = false }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`retro-btn${active ? ' is-on' : ''} ${className}`}
      style={style}
    >
      {children}
    </button>
  );
};
