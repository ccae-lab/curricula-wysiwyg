import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from 'tiptap-markdown';
import {
  Bold, Italic, Strikethrough, Code, Link2, List, ListOrdered, Quote, Minus,
  Heading2, Heading3, Pilcrow, Undo2, Redo2, RemoveFormatting, ImagePlus, Check, X,
} from 'lucide-react';

/**
 * RichEditor: edit a passage in place, as it reads (0.10.0, 27 September 2026).
 *
 * Written after Maroun Tabbal's ruling that the old editor (a markdown textarea with four buttons and
 * browser prompts) was "a mini convoluted half working one". This one edits the formatted text
 * directly: headings, bold, italic, strike, code, links through an inline field, bullet and numbered
 * lists, quotes, rules, pictures, undo and redo, and the usual keyboard shortcuts (Ctrl+B, Ctrl+I,
 * Ctrl+Z, Ctrl+Shift+Z; Ctrl+Enter saves, Escape cancels).
 *
 * The stored format stays markdown, so every block already saved renders as before and nothing needs
 * migrating. A single line break in older text was a paragraph break on display, so it opens as one.
 *
 * inline: one line, for headlines, labels and taglines. Marks only; Enter saves.
 * tools: the site's own toolbar items ({ key, label, title, onClick(draft, setDraft), panel }), kept for
 *   what the rich editor does not do itself (a media library, a glossary or bibliography panel). Items
 *   the editor already does (bold, italic, list, link) are left out.
 *
 * 0.11.0, 14 December 2026, before ten students wrote their dossier pages with it:
 * - a tool may bring TipTap extensions (extensions) and its own buttons (Controls), and its onClick and
 *   panel receive the editor, so a table or a picture goes in at the cursor;
 * - onDraft hears every pause in the writing, so the provider can hold text nobody has pressed Save on;
 * - Cancel and Escape ask before they throw away changed text;
 * - a link typed without https:// gets it; a Shift+Enter line break and a table survive reopening.
 */

const NATIVE = new Set(['bold', 'italic', 'list', 'link']);

// A picture stands on a line of its own. tiptap-markdown writes it as part of a line, so the paragraph after a picture
// was run on to the end of it in the saved text.
const BlockImage = Image.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          const { src, alt, title } = node.attrs;
          state.write(`![${state.esc(alt || '')}](${String(src || '').replace(/[()]/g, '\\$&')}${title ? ` "${title.replace(/"/g, '\\"')}"` : ''})`);
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

// A single line break between two ordinary lines was a paragraph break on display, so it becomes one
// here. Lines of the same list, quote or code block stay together.
const LIST = /^\s*([-*+]|\d+\.)\s/;
const QUOTE = /^\s*>/;
const TABLE = /^\s*\|/;
export function toEditorMarkdown(md) {
  const lines = String(md ?? '').split('\n');
  let fence = false;
  return lines.map((l, i) => {
    if (/^\s*```/.test(l)) fence = !fence;
    if (i === lines.length - 1) return l;
    const n = lines[i + 1];
    const keep = fence || !l.trim() || !n.trim()
      || (LIST.test(l) && (LIST.test(n) || /^\s{2,}\S/.test(n)))
      || (QUOTE.test(l) && QUOTE.test(n))
      || (TABLE.test(l) && TABLE.test(n))
      || /( {2}|\\)$/.test(l);
    return l + (keep ? '\n' : '\n\n');
  }).join('');
}

// An address typed without its scheme ("ucc.ie") would open as a path on this site.
export function cleanHref(raw) {
  const url = String(raw || '').trim();
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || /^[/#?]/.test(url)) return url;
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(url)) return `mailto:${url}`;
  return `https://${url}`;
}

export function Btn({ label, onClick, active, disabled, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active ? true : undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      style={{
        minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: 'none', borderRadius: 4, cursor: disabled ? 'default' : 'pointer',
        background: active ? '#2D1B82' : 'transparent', color: active ? '#fff' : '#101010',
        opacity: disabled ? 0.35 : 1,
      }}
    >{children}</button>
  );
}

const STYLE = `.curricula-rich .ProseMirror.ProseMirror{color:#101010}
.curricula-rich .ProseMirror ul{list-style:disc;margin:.5em 0 .5em 1.4em}
.curricula-rich .ProseMirror ol{list-style:decimal;margin:.5em 0 .5em 1.4em}
.curricula-rich .ProseMirror li p{margin:0}
.curricula-rich .ProseMirror p{margin:0 0 .75em}
.curricula-rich .ProseMirror p:last-child{margin-bottom:0}
.curricula-rich .ProseMirror h2{font-size:1.5em;font-weight:800;margin:.6em 0 .3em}
.curricula-rich .ProseMirror h3{font-size:1.25em;font-weight:800;margin:.6em 0 .3em}
.curricula-rich .ProseMirror h4{font-size:1.1em;font-weight:700;margin:.6em 0 .3em}
.curricula-rich .ProseMirror blockquote{border-left:4px solid #FFC72C;padding-left:12px;margin:.5em 0}
.curricula-rich .ProseMirror a{color:#2D1B82;text-decoration:underline}
.curricula-rich .ProseMirror code{background:#f1f1f1;padding:0 3px;border-radius:3px}
.curricula-rich .ProseMirror img{max-width:100%;height:auto;margin:.5em 0}
.curricula-rich .ProseMirror hr{border:0;border-top:2px solid #101010;margin:1em 0}
.curricula-rich .ProseMirror table{border-collapse:collapse;width:100%;margin:.75em 0;table-layout:fixed}
.curricula-rich .ProseMirror th,.curricula-rich .ProseMirror td{border:1px solid #888;padding:6px 8px;text-align:left;vertical-align:top;min-width:3em;overflow-wrap:anywhere}
.curricula-rich .ProseMirror th{background:#f1f1f1;font-weight:700}
.curricula-rich .ProseMirror th p,.curricula-rich .ProseMirror td p{margin:0}
.curricula-rich .ProseMirror .selectedCell{background:#e9e5fb}
.curricula-rich .ProseMirror p.is-editor-empty:first-child::before{content:attr(data-placeholder);color:#888;float:left;height:0;pointer-events:none}`;

const Sep = () => <span aria-hidden="true" style={{ width: 1, alignSelf: 'stretch', margin: '8px 4px', background: '#d4d4d4' }} />;

export default function RichEditor({
  initial = '',
  inline = false,
  onCommit,
  onCancel,
  className = '',
  style,
  placeholder = 'Write here',
  tools = [],
  storageAdapter,
  uploadImage,
  onDraft,
  commitLabel = 'Save',
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const [panel, setPanel] = useState(null);
  const fileRef = useRef(null);
  const commitRef = useRef(null);
  const cancelRef = useRef(null);
  const draftRef = useRef(null);
  const timerRef = useRef(null);
  const openedRef = useRef(null);
  draftRef.current = onDraft;

  const extensions = useMemo(() => [
    StarterKit.configure({
      heading: inline ? false : { levels: [2, 3, 4] },
      bulletList: inline ? false : undefined,
      orderedList: inline ? false : undefined,
      listItem: inline ? false : undefined,
      blockquote: inline ? false : undefined,
      codeBlock: inline ? false : undefined,
      horizontalRule: inline ? false : undefined,
      underline: false,
      link: { openOnClick: false, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } },
    }),
    ...(inline ? [] : [BlockImage.configure({ inline: false })]),
    Placeholder.configure({ placeholder }),
    Markdown.configure({ html: false, linkify: true, breaks: false, transformPastedText: true }),
    ...(inline ? [] : tools.flatMap((t) => t.extensions || [])),
  ], [inline, placeholder]); // eslint-disable-line react-hooks/exhaustive-deps

  const editor = useEditor({
    extensions,
    content: toEditorMarkdown(initial),
    autofocus: 'end',
    // The toolbar reads what stands at the cursor, so it has to be drawn again when the cursor moves. TipTap 3 stopped
    // doing that by itself, and the buttons showed the state of an earlier place.
    shouldRerenderOnTransaction: true,
    onCreate: ({ editor: e }) => { openedRef.current = e.storage.markdown.getMarkdown(); },
    onUpdate: ({ editor: e }) => {
      if (!draftRef.current) return;
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (e.isDestroyed) return;
        const out = e.storage.markdown.getMarkdown();
        draftRef.current?.(inline ? out.replace(/\n+/g, ' ').trim() : out);
      }, 300);
    },
    editorProps: {
      attributes: { class: className, style: 'outline: none; min-height: 1.5em;' },
      handleKeyDown: (_view, e) => {
        if (e.key === 'Escape') { cancelRef.current?.(); return true; }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { commitRef.current?.(); return true; }
        if (inline && e.key === 'Enter') { commitRef.current?.(); return true; }
        return false;
      },
    },
  });

  const md = () => {
    if (!editor) return initial;
    const out = editor.storage.markdown.getMarkdown();
    return inline ? out.replace(/\n+/g, ' ').trim() : out;
  };
  const setMd = (next) => editor?.commands.setContent(toEditorMarkdown(next));
  const changed = () => !!editor && openedRef.current !== null && editor.storage.markdown.getMarkdown() !== openedRef.current;
  commitRef.current = () => { clearTimeout(timerRef.current); onCommit?.(md()); };
  cancelRef.current = () => {
    // eslint-disable-next-line no-alert
    if (changed() && !window.confirm('Throw away what you have just written here? Press Cancel to keep writing.')) return;
    clearTimeout(timerRef.current);
    onCancel?.();
  };
  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => () => editor?.destroy(), [editor]);
  if (!editor) return null;

  const openLink = () => {
    setHref(editor.getAttributes('link').href || 'https://');
    setLinkOpen(true);
  };
  const applyLink = () => {
    const url = cleanHref(href);
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!url || url === 'https://') chain.unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    } else chain.setLink({ href: url }).run();
    setLinkOpen(false);
  };
  const upload = async (file) => {
    if (!file) return;
    try {
      let url = null;
      if (uploadImage) url = await uploadImage(file);
      else if (storageAdapter?.upload) url = (await storageAdapter.upload(file))?.url;
      if (url) editor.chain().focus().setImage({ src: url, alt: file.name.replace(/\.[^.]+$/, '') }).run();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[wysiwyg] image upload failed', err);
    }
  };
  const canUpload = !inline && (uploadImage || storageAdapter?.upload);
  const extra = tools.filter((t) => !NATIVE.has(t.key));
  const c = () => editor.chain().focus();

  return (
    <div style={{ border: '2px solid #2D1B82', borderRadius: 6, background: '#fff', color: '#101010', textAlign: 'left', ...style }}>
      <div role="toolbar" aria-label="Formatting" style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, padding: '2px 4px',
        borderBottom: '1px solid #e6e6e6', position: 'sticky', top: 'var(--edit-bar-h, 0px)', background: '#fff', zIndex: 5,
      }}>
        {!inline && <>
          <Btn label="Paragraph" active={editor.isActive('paragraph')} onClick={() => c().setParagraph().run()}><Pilcrow size={18} /></Btn>
          <Btn label="Heading" active={editor.isActive('heading', { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={18} /></Btn>
          <Btn label="Subheading" active={editor.isActive('heading', { level: 3 })} onClick={() => c().toggleHeading({ level: 3 }).run()}><Heading3 size={18} /></Btn>
          <Sep />
        </>}
        <Btn label="Bold (Ctrl+B)" active={editor.isActive('bold')} onClick={() => c().toggleBold().run()}><Bold size={18} /></Btn>
        <Btn label="Italic (Ctrl+I)" active={editor.isActive('italic')} onClick={() => c().toggleItalic().run()}><Italic size={18} /></Btn>
        <Btn label="Strike through" active={editor.isActive('strike')} onClick={() => c().toggleStrike().run()}><Strikethrough size={18} /></Btn>
        <Btn label="Code" active={editor.isActive('code')} onClick={() => c().toggleCode().run()}><Code size={18} /></Btn>
        <Btn label="Link" active={editor.isActive('link') || linkOpen} onClick={openLink}><Link2 size={18} /></Btn>
        {!inline && <>
          <Sep />
          <Btn label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => c().toggleBulletList().run()}><List size={18} /></Btn>
          <Btn label="Numbered list" active={editor.isActive('orderedList')} onClick={() => c().toggleOrderedList().run()}><ListOrdered size={18} /></Btn>
          <Btn label="Quote" active={editor.isActive('blockquote')} onClick={() => c().toggleBlockquote().run()}><Quote size={18} /></Btn>
          <Btn label="Rule" onClick={() => c().setHorizontalRule().run()}><Minus size={18} /></Btn>
          {canUpload && <>
            <Btn label="Add a picture" onClick={() => fileRef.current?.click()}><ImagePlus size={18} /></Btn>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          </>}
        </>}
        <Sep />
        <Btn label="Undo (Ctrl+Z)" disabled={!editor.can().undo()} onClick={() => c().undo().run()}><Undo2 size={18} /></Btn>
        <Btn label="Redo (Ctrl+Shift+Z)" disabled={!editor.can().redo()} onClick={() => c().redo().run()}><Redo2 size={18} /></Btn>
        <Btn label="Clear formatting" onClick={() => c().unsetAllMarks().clearNodes().run()}><RemoveFormatting size={18} /></Btn>
        {extra.length > 0 && <Sep />}
        {extra.map((t) => (t.Controls ? <t.Controls key={t.key} editor={editor} Btn={Btn} /> : (
          <button key={t.key} type="button" title={t.title || t.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (t.panel) setPanel(panel === t.key ? null : t.key);
              else t.onClick?.(md(), setMd, { storageAdapter, editor });
            }}
            style={{ minHeight: 44, padding: '0 12px', border: '1px solid #d4d4d4', borderRadius: 4, background: panel === t.key ? '#2D1B82' : '#fff', color: panel === t.key ? '#fff' : '#101010', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
          >{panel === t.key ? 'Close' : t.label}</button>
        )))}
        <span style={{ flex: 1 }} />
        <Btn label="Cancel (Escape)" onClick={() => cancelRef.current?.()}><X size={18} /></Btn>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => commitRef.current?.()}
          title={`${commitLabel} (Ctrl+Enter)`}
          style={{ minHeight: 44, padding: '0 16px', display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', borderRadius: 4, background: '#101010', color: '#FAFAF7', fontWeight: 700, cursor: 'pointer' }}
        ><Check size={16} /> {commitLabel}</button>
      </div>

      {linkOpen && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: 8, borderBottom: '1px solid #e6e6e6', background: '#FAFAF7' }}>
          <label style={{ fontSize: 14, fontWeight: 600 }} htmlFor="rich-link">Link to</label>
          <input id="rich-link" autoFocus value={href} onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } if (e.key === 'Escape') setLinkOpen(false); }}
            style={{ flex: 1, minHeight: 40, padding: '0 8px', border: '1px solid #888', borderRadius: 4, fontSize: 15 }} />
          <button type="button" onClick={applyLink} style={{ minHeight: 40, padding: '0 12px', background: '#2D1B82', color: '#fff', border: 'none', borderRadius: 4, fontWeight: 700 }}>Apply</button>
          {editor.isActive('link') && <button type="button" onClick={() => { c().extendMarkRange('link').unsetLink().run(); setLinkOpen(false); }} style={{ minHeight: 40, padding: '0 12px', background: '#fff', border: '1px solid #888', borderRadius: 4 }}>Remove</button>}
        </div>
      )}

      {panel && extra.map((t) => {
        if (t.key !== panel || !t.panel) return null;
        const Panel = t.panel;
        return <div key={t.key} style={{ padding: 8, borderBottom: '1px solid #e6e6e6' }}><Panel draft={md()} setDraft={setMd} onClose={() => setPanel(null)} storageAdapter={storageAdapter} editor={editor} /></div>;
      })}

      <style>{STYLE}</style>
      <div style={{ padding: inline ? '6px 10px' : '10px 14px' }} className="curricula-rich">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
