import React from 'react';
import {
  AlertOctagon,
  Archive,
  FileText,
  Folder,
  Inbox,
  SendHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { FolderRole, MailAddress, MailFolderInfo } from '@/types/mail';
import { avatarColor, initials } from '@/utils/format';

/** Ícone, cor e nome de cada tipo de pasta (mesmo padrão de cores do Anectta MAIL Desktop). */
export const FOLDER_VISUAL: Record<FolderRole, { icon: LucideIcon; color: string; label: string }> = {
  inbox: { icon: Inbox, color: 'text-sky-400', label: 'Caixa de Entrada' },
  sent: { icon: SendHorizontal, color: 'text-indigo-400', label: 'Itens Enviados' },
  drafts: { icon: FileText, color: 'text-violet-400', label: 'Rascunhos' },
  archive: { icon: Archive, color: 'text-teal-400', label: 'Arquivados' },
  junk: { icon: AlertOctagon, color: 'text-orange-400', label: 'Lixo eletrônico' },
  trash: { icon: Trash2, color: 'text-rose-400', label: 'Itens Excluídos' },
  other: { icon: Folder, color: 'text-brand-400', label: '' },
};

export function folderLabel(f: Pick<MailFolderInfo, 'role' | 'name' | 'path'> | undefined): string {
  if (!f) return 'Caixa de Entrada';
  return FOLDER_VISUAL[f.role]?.label || f.name || f.path;
}

export const Avatar: React.FC<{ address: MailAddress; size?: number }> = ({ address, size = 40 }) => (
  <div
    className="rounded-full flex items-center justify-center text-white font-bold shrink-0"
    style={{
      width: size,
      height: size,
      fontSize: Math.round(size * 0.36),
      backgroundColor: avatarColor(address.email || address.name || '?'),
    }}
    aria-hidden
  >
    {initials(address)}
  </div>
);

/** Aviso no rodapé; com `actionLabel`, mostra um botão (ex.: "Desfazer"). */
export interface SnackState {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  duration: number;
}

export const Snackbar: React.FC<{ snack: SnackState | null; onClose: () => void; bottom?: number }> = ({
  snack,
  onClose,
  bottom = 96,
}) => {
  React.useEffect(() => {
    if (!snack) return;
    const t = setTimeout(onClose, snack.duration);
    return () => clearTimeout(t);
  }, [snack, onClose]);
  if (!snack) return null;
  return (
    <div
      className="fixed left-3 right-3 z-[60] flex justify-center pointer-events-none"
      style={{ bottom: `calc(env(safe-area-inset-bottom, 0px) + ${bottom}px)` }}
    >
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto w-full max-w-md flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-2xl bg-slate-800 text-white text-sm shadow-xl border border-white/10"
      >
        <span className="flex-1 py-2">{snack.message}</span>
        {snack.actionLabel && snack.onAction ? (
          <button
            type="button"
            onClick={() => {
              snack.onAction?.();
              onClose();
            }}
            className="shrink-0 px-3.5 py-2 rounded-xl font-bold text-sky-400 active:bg-white/10"
          >
            {snack.actionLabel}
          </button>
        ) : (
          <button type="button" onClick={onClose} aria-label="Fechar aviso" className="shrink-0 p-2 text-white/60">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

/** Folha inferior com opções (ex.: anexar foto ou arquivo). */
export const ActionSheet: React.FC<{
  title?: string;
  actions: Array<{ label: string; hint?: string; icon: LucideIcon; onPick: () => void }>;
  onClose: () => void;
}> = ({ title, actions, onClose }) => (
  <div className="fixed inset-0 z-[70] flex flex-col justify-end">
    <button type="button" className="flex-1 bg-black/50" aria-label="Fechar" onClick={onClose} />
    <div className="rounded-t-3xl bg-bg-sidebar border-t border-border-subtle safe-bottom pb-3">
      {title && <p className="px-5 pt-4 pb-1 text-sm font-bold">{title}</p>}
      {actions.map((a) => {
        const Icon = a.icon;
        return (
          <button
            key={a.label}
            type="button"
            onClick={a.onPick}
            className="w-full flex items-center gap-3 px-5 py-3.5 text-left active:bg-bg-hover"
          >
            <Icon className="w-5 h-5 text-brand-400" />
            <span className="flex-1">
              <span className="block text-sm">{a.label}</span>
              {a.hint && <span className="block text-[11px] text-text-muted">{a.hint}</span>}
            </span>
          </button>
        );
      })}
    </div>
  </div>
);

/** Folha inferior para escolher uma pasta (ex.: mover mensagens). */
export const FolderSheet: React.FC<{
  title: string;
  folders: MailFolderInfo[];
  exclude?: string;
  onPick: (path: string) => void;
  onClose: () => void;
}> = ({ title, folders, exclude, onPick, onClose }) => (
  <div className="fixed inset-0 z-50 flex flex-col justify-end">
    <button type="button" className="flex-1 bg-black/50" aria-label="Fechar" onClick={onClose} />
    <div className="max-h-[70vh] overflow-y-auto rounded-t-3xl bg-bg-sidebar border-t border-border-subtle safe-bottom">
      <p className="px-5 pt-4 pb-2 text-sm font-bold">{title}</p>
      {folders
        .filter((f) => f.path !== exclude)
        .map((f) => {
          const v = FOLDER_VISUAL[f.role] || FOLDER_VISUAL.other;
          const Icon = v.icon;
          return (
            <button
              key={f.path}
              type="button"
              onClick={() => onPick(f.path)}
              className="w-full flex items-center gap-3 px-5 py-3 text-left active:bg-bg-hover"
            >
              <Icon className={`w-5 h-5 ${v.color}`} />
              <span className="flex-1 truncate text-sm">{folderLabel(f)}</span>
            </button>
          );
        })}
      <div className="h-3" />
    </div>
  </div>
);

/** "Ágil • Seguro • Conectado" com os pontos azuis da marca (como no desktop). */
export const BrandTagline: React.FC<{ className?: string }> = ({ className = 'text-xs text-text-secondary' }) => {
  const dot = (
    <span
      style={{ backgroundColor: '#00a8ff' }}
      className="w-1.5 h-1.5 rounded-full shadow-[0_0_6px_rgba(0,168,255,0.9)] shrink-0"
      aria-hidden
    />
  );
  return (
    <div className={`flex items-center justify-center gap-2 tracking-wide ${className}`}>
      <span>Ágil</span>
      {dot}
      <span>Seguro</span>
      {dot}
      <span>Conectado</span>
    </div>
  );
};

export const Spinner: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <span
    className={`inline-block rounded-full border-2 border-current border-t-transparent animate-spin ${className}`}
    aria-hidden
  />
);
