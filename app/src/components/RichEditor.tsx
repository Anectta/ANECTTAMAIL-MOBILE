import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Bold, Italic, Link2, List, Paperclip } from 'lucide-react';
import { escapeHtml } from '@/utils/html';
import { normalizeLink } from '@/utils/richText';

export interface RichEditorHandle {
  getHtml: () => string;
  focus: () => void;
}

interface Props {
  initialHtml: string;
  /** Linha onde o cursor começa (cada linha do texto inicial é um bloco do editor). */
  caretLine: number;
  autoFocus?: boolean;
  onAttach: () => void;
  onChange: () => void;
}

/** Coloca o cursor no fim da linha `line` (ou no início, se ela estiver vazia). */
function placeCaret(root: HTMLElement, line: number) {
  root.focus();
  const target = (root.children[line] as HTMLElement | undefined) || root;
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(!(target.textContent || '').length);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * Editor de e-mail enxuto: negrito, itálico, lista e link (mais o botão de anexar).
 * O texto colado entra sem a formatação de origem, para o e-mail sair limpo.
 */
export const RichEditor = forwardRef<RichEditorHandle, Props>(({ initialHtml, caretLine, autoFocus, onAttach, onChange }, ref) => {
  const el = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState({ bold: false, italic: false, list: false });

  useImperativeHandle(ref, () => ({
    getHtml: () => el.current?.innerHTML || '',
    focus: () => el.current?.focus(),
  }));

  // O conteúdo inicial entra uma vez; depois o texto é da pessoa (o React não reescreve).
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    node.innerHTML = initialHtml;
    if (autoFocus) placeCaret(node, caretLine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Botões acesos conforme o trecho onde está o cursor
  useEffect(() => {
    const update = () => {
      const node = el.current;
      const sel = document.getSelection();
      if (!node || !sel?.anchorNode || !node.contains(sel.anchorNode)) return;
      setActive({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        list: document.queryCommandState('insertUnorderedList'),
      });
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, []);

  const run = (command: string) => {
    el.current?.focus();
    document.execCommand(command, false);
    onChange();
  };

  const addLink = () => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 && el.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const typed = window.prompt('Endereço do link (ex.: exemplo.com.br)');
    if (typed === null) return;
    const url = normalizeLink(typed);
    if (!url) {
      window.alert('Endereço inválido. Use um site (https://...) ou um e-mail.');
      return;
    }
    el.current?.focus();
    if (range && sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (range && !range.collapsed) document.execCommand('createLink', false, url);
    else document.execCommand('insertHTML', false, `<a href="${escapeHtml(url)}">${escapeHtml(url.replace(/^mailto:/i, ''))}</a>&nbsp;`);
    onChange();
  };

  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) document.execCommand('insertText', false, text);
    onChange();
  };

  /** Os botões não podem tirar o foco do texto (senão a seleção se perde). */
  const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();
  const btn = (on: boolean) =>
    `p-2 rounded-lg ${on ? 'bg-accent-soft text-accent' : 'text-text-secondary'} active:bg-bg-hover`;

  return (
    <>
      <div
        role="toolbar"
        aria-label="Formatação"
        className="sticky top-0 z-10 flex items-center gap-1 px-2 py-1 bg-bg-sidebar border-b border-border-subtle"
      >
        <button type="button" onMouseDown={keepFocus} onClick={() => run('bold')} className={btn(active.bold)} aria-label="Negrito" aria-pressed={active.bold}>
          <Bold className="w-5 h-5" />
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={() => run('italic')} className={btn(active.italic)} aria-label="Itálico" aria-pressed={active.italic}>
          <Italic className="w-5 h-5" />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => run('insertUnorderedList')}
          className={btn(active.list)}
          aria-label="Lista"
          aria-pressed={active.list}
        >
          <List className="w-5 h-5" />
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={addLink} className={btn(false)} aria-label="Inserir link">
          <Link2 className="w-5 h-5" />
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onAttach}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-brand-400 active:bg-bg-hover"
        >
          <Paperclip className="w-4 h-4" />
          <span>Anexar</span>
        </button>
      </div>
      <div
        ref={el}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Mensagem"
        onInput={onChange}
        onPaste={onPaste}
        className="rich-editor min-h-[38vh] px-4 py-3 text-[15px] leading-relaxed text-text-primary"
      />
    </>
  );
});

RichEditor.displayName = 'RichEditor';
