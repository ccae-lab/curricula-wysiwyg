import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useEditableBlock } from './EditableContentProvider.jsx';
import EditBadge from './EditBadge.jsx';

/**
 * EditableImage – inline image editor (src + alt).
 *
 * mediaPicker (0.9.0, optional): a component the consuming site supplies to
 * choose or upload a picture from its own media library. It receives
 * onPick({ src, alt }) and renders inside the editor above the two fields.
 * Without it the editor keeps the address and description fields alone.
 */

export default function EditableImage({
  blockKey,
  fallback = { src: '', alt: '' },
  className = '',
  classNames = {},
  badgeClassNames,
  mediaPicker: MediaPicker,
  ...rest
}) {
  const { value, isEditing, canEdit, isDirty, setValue, drop, clear } = useEditableBlock(blockKey, fallback, 'image');
  const [draft, setDraft] = useState(null);
  const resolved = typeof value === 'object' && value ? value : fallback;
  const hasOverride = resolved !== fallback;

  const img = resolved.src ? (
    <img src={resolved.src} alt={resolved.alt || ''} className={className} {...rest} />
  ) : null;

  if (!isEditing || !canEdit) return img;

  if (draft === null) {
    return (
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
        {img}
        <button
          type="button"
          onClick={() => setDraft({ ...resolved })}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', border: 'none', borderRadius: 4,
            background: '#2D1B82', color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer',
          }}
        >
          <Pencil style={{ width: 15, height: 15 }} /> {resolved.src ? 'Change the picture' : 'Choose a picture'}
        </button>
        <EditBadge isDirty={isDirty} hasOverride={hasOverride} onReset={drop} onClear={clear} classNames={badgeClassNames} />
      </span>
    );
  }

  const commit = () => {
    if (draft.src !== resolved.src || draft.alt !== resolved.alt) setValue(draft);
    setDraft(null);
  };
  const field = { display: 'block', width: '100%', minHeight: 40, marginTop: 4, border: '1px solid #888', borderRadius: 4, padding: '0 8px', fontSize: 15, background: '#fff' };
  const onKeyDown = (e) => { if (e.key === 'Escape') setDraft(null); if (e.key === 'Enter') { e.preventDefault(); commit(); } };

  // The editor stays open until Done, so a picture chosen or uploaded can be described before it is kept (0.11.0).
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%', maxWidth: 560, border: '2px solid #2D1B82', borderRadius: 6, background: '#fff', padding: 12, fontSize: 15 }}>
      {draft.src ? <img src={draft.src} alt="" style={{ maxHeight: 220, maxWidth: '100%', objectFit: 'contain', alignSelf: 'flex-start' }} /> : null}
      {MediaPicker ? <MediaPicker onPick={(picked) => setDraft((d) => ({ src: picked?.src || '', alt: picked?.alt || d?.alt || '' }))} /> : null}
      <label style={{ fontWeight: 600 }}>Description, for a reader who cannot see the picture
        <input value={draft.alt || ''} onChange={(e) => setDraft((d) => ({ ...d, alt: e.target.value }))} onKeyDown={onKeyDown} style={field} />
      </label>
      <label style={{ fontWeight: 600 }}>Address of the picture
        <input value={draft.src || ''} onChange={(e) => setDraft((d) => ({ ...d, src: e.target.value }))} placeholder="https://" onKeyDown={onKeyDown} style={field} />
      </label>
      <span style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={commit} style={{ minHeight: 44, padding: '0 16px', border: 'none', borderRadius: 4, background: '#101010', color: '#FAFAF7', fontWeight: 700, cursor: 'pointer' }}>Done</button>
        <button type="button" onClick={() => setDraft(null)} style={{ minHeight: 44, padding: '0 16px', border: '1px solid #888', borderRadius: 4, background: '#fff', cursor: 'pointer' }}>Cancel</button>
      </span>
    </span>
  );
}
