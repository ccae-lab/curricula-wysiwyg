import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';

/**
 * EditBadge – coloured dot + reset/clear buttons for edit state.
 *
 * Accepts classNames slots so consumers can style with Tailwind, inline
 * styles, or any other approach. Falls back to bare-minimum inline styles
 * when no classNames are provided.
 *
 * @param {Object} props
 * @param {boolean} props.isDirty – unsaved local edit
 * @param {boolean} props.hasOverride – saved override exists
 * @param {() => void} props.onReset – drop unsaved edit
 * @param {() => void} props.onClear – remove saved override
 * @param {Object} [props.classNames]
 * @param {string} [props.classNames.wrapper]
 * @param {string} [props.classNames.dot]
 * @param {string} [props.classNames.resetButton]
 * @param {string} [props.classNames.clearButton]
 */

const defaults = {
  wrapper: '',
  dot: '',
  resetButton: '',
  clearButton: '',
};

const ask = (question, then) => () => {
  // eslint-disable-next-line no-alert
  if (window.confirm(question)) then?.();
};

export default function EditBadge({ isDirty, hasOverride, onReset, onClear, classNames = {} }) {
  const cn = { ...defaults, ...classNames };

  const dotColor = isDirty ? '#f59e0b' : hasOverride ? '#10b981' : '#9ca3af';
  const dotTitle = isDirty ? 'Unsaved edit' : hasOverride ? 'Override in effect' : 'Fallback (no override)';

  return (
    <span className={cn.wrapper} style={cn.wrapper ? undefined : { display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
      <span
        className={cn.dot}
        style={cn.dot ? undefined : {
          display: 'inline-block', width: 6, height: 6, borderRadius: '50%',
          backgroundColor: dotColor, verticalAlign: 'middle',
        }}
        title={dotTitle}
      />
      {isDirty && (
        <button
          type="button"
          onClick={ask('Throw away the change you have not saved yet, and go back to the saved text?', onReset)}
          className={cn.resetButton}
          style={cn.resetButton ? undefined : {
            fontSize: 13, color: '#b45309', background: 'none', border: 'none',
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 2,
          }}
          title="Throw away the unsaved change"
        >
          <RotateCcw style={{ width: 13, height: 13 }} /> undo change
        </button>
      )}
      {hasOverride && !isDirty && (
        <button
          type="button"
          onClick={ask('Delete the saved text of this passage from the page? Everyone loses it, and it cannot be undone.', onClear)}
          className={cn.clearButton}
          style={cn.clearButton ? undefined : {
            fontSize: 13, color: '#047857', background: 'none', border: 'none',
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 2,
          }}
          title="Delete the saved text of this passage"
        >
          <Trash2 style={{ width: 13, height: 13 }} /> delete saved text
        </button>
      )}
    </span>
  );
}
