import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Minus, Plus, Share2 } from 'lucide-react';
import { Spinner } from '@/components/ui';
import { useBackHandler } from '@/hooks/useBackHandler';
import { AnecttaMail, errorMessage } from '@/native/anecttaMail';
import { fileSrc, isPdf } from '@/utils/files';
import { formatSize } from '@/utils/format';

export interface ViewerFile {
  path: string;
  name: string;
  size: number;
  contentType: string;
}

interface Props {
  file: ViewerFile;
  onClose: () => void;
  onOpenWith: () => void;
  onShare: () => void;
}

const ZOOMS = [1, 1.5, 2, 3];

/** Largura (em pixels reais da tela) em que cada página do PDF é desenhada: nítida até 2x de zoom. */
function pageRenderWidth(): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.min(2048, Math.round((typeof window !== 'undefined' ? window.innerWidth : 400) * dpr * 1.6));
}

interface PageState {
  src?: string;
  ratio: number;
  failed?: boolean;
}

const PdfPage: React.FC<{ path: string; index: number; page: PageState; root: HTMLElement | null; onLoaded: (p: PageState) => void }> = ({
  path,
  index,
  page,
  root,
  onLoaded,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const requested = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || page.src || requested.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || requested.current) return;
        requested.current = true;
        io.disconnect();
        AnecttaMail.renderPdfPage({ path, page: index, width: pageRenderWidth() })
          .then((r) => onLoaded({ src: fileSrc(r.path), ratio: r.height / Math.max(1, r.width) }))
          .catch(() => onLoaded({ ...page, failed: true }));
      },
      { root, rootMargin: '600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [path, index, page, root, onLoaded]);

  return (
    <div
      ref={ref}
      className="relative w-full bg-white shadow-lg shadow-black/40"
      style={{ aspectRatio: `1 / ${page.ratio}` }}
      aria-label={`Página ${index + 1}`}
    >
      {page.src ? (
        <img src={page.src} alt={`Página ${index + 1}`} className="absolute inset-0 w-full h-full" draggable={false} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-xs">
          {page.failed ? 'Não foi possível mostrar esta página.' : <Spinner className="w-6 h-6" />}
        </div>
      )}
    </div>
  );
};

/**
 * Visualizador de anexos dentro do app: PDF (desenhado pelo leitor do próprio Android) e
 * imagens, com zoom. O arquivo fica só na área privada do app.
 */
export const AttachmentViewer: React.FC<Props> = ({ file, onClose, onOpenWith, onShare }) => {
  const pdf = isPdf(file);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [pages, setPages] = useState<PageState[] | null>(pdf ? null : []);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const zoom = ZOOMS[zoomIndex];

  useBackHandler(true, onClose, { priority: true });

  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    AnecttaMail.pdfInfo({ path: file.path })
      .then((r) => alive && setPages(Array.from({ length: r.pages }, () => ({ ratio: 1.414 }))))
      .catch((err) => alive && setError(errorMessage(err, 'Não foi possível abrir este PDF.')));
    return () => {
      alive = false;
    };
  }, [file.path, pdf]);

  // Toque duplo: aproxima (2x) ou volta ao tamanho normal
  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      setZoomIndex((z) => (z === 0 ? 2 : 0));
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  };

  const iconBtn = 'p-2.5 rounded-xl text-slate-200 active:bg-white/10';

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950 text-white safe-top safe-bottom">
      <header className="flex items-center gap-1 px-2 py-2 bg-slate-900 border-b border-white/10">
        <button type="button" onClick={onClose} className={iconBtn} aria-label="Fechar anexo">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0 px-1">
          <p className="text-sm font-semibold truncate">{file.name}</p>
          <p className="text-[11px] text-slate-400">
            {formatSize(file.size)}
            {pages && pages.length > 0 ? ` · ${pages.length} ${pages.length === 1 ? 'página' : 'páginas'}` : ''}
          </p>
        </div>
        <button type="button" onClick={onOpenWith} className={iconBtn} aria-label="Abrir com outro app">
          <ExternalLink className="w-5 h-5" />
        </button>
        <button type="button" onClick={onShare} className={iconBtn} aria-label="Compartilhar">
          <Share2 className="w-5 h-5" />
        </button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-auto" onClick={onTap}>
        {error ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-8 text-center text-sm text-slate-300">
            <p>{error}</p>
            <button type="button" onClick={onOpenWith} className="px-4 py-2.5 rounded-xl bg-white/10 font-semibold">
              Abrir com outro app
            </button>
          </div>
        ) : pdf ? (
          pages === null ? (
            <div className="h-full flex items-center justify-center">
              <Spinner className="w-7 h-7" />
            </div>
          ) : (
            <div className="p-3 space-y-3" style={{ width: `${zoom * 100}%` }}>
              {pages.map((page, i) => (
                <PdfPage
                  key={i}
                  path={file.path}
                  index={i}
                  page={page}
                  root={scrollRef.current}
                  onLoaded={(next) => setPages((prev) => (prev ? prev.map((p, j) => (j === i ? next : p)) : prev))}
                />
              ))}
            </div>
          )
        ) : (
          <div className="min-h-full flex items-center justify-center p-2" style={{ width: `${zoom * 100}%` }}>
            <img src={fileSrc(file.path)} alt={file.name} className="w-full h-auto" draggable={false} />
          </div>
        )}
      </div>

      {!error && (
        <footer className="flex items-center justify-center gap-3 px-3 py-2 bg-slate-900 border-t border-white/10">
          <button
            type="button"
            onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
            disabled={zoomIndex === 0}
            className={`${iconBtn} disabled:opacity-30`}
            aria-label="Diminuir"
          >
            <Minus className="w-5 h-5" />
          </button>
          <span className="w-14 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoomIndex((z) => Math.min(ZOOMS.length - 1, z + 1))}
            disabled={zoomIndex === ZOOMS.length - 1}
            className={`${iconBtn} disabled:opacity-30`}
            aria-label="Aumentar"
          >
            <Plus className="w-5 h-5" />
          </button>
        </footer>
      )}
    </div>
  );
};
