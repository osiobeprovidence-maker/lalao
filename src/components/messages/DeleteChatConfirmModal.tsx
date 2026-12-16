import React from 'react';
import { Trash2, X } from 'lucide-react';
import {
  DELETE_CHAT_CONFIRM_DESCRIPTION,
  DELETE_CHAT_CONFIRM_TITLE,
} from '../../utils/chatManagement';

interface DeleteChatConfirmModalProps {
  isOpen: boolean;
  participantName?: string;
  isDeleting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const DeleteChatConfirmModal: React.FC<DeleteChatConfirmModalProps> = ({
  isOpen,
  participantName,
  isDeleting = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        if (!isDeleting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-theme-surface border border-theme-divider shadow-2xl p-6 space-y-4 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-theme-primary">
                {DELETE_CHAT_CONFIRM_TITLE}
              </h3>
              {participantName && (
                <p className="text-xs text-theme-tertiary mt-0.5">
                  Chat with {participantName}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            aria-label="Close dialog"
            className="w-8 h-8 rounded-full flex items-center justify-center text-theme-tertiary hover:text-theme-primary hover:bg-theme-surface-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-theme-secondary leading-relaxed">
          {DELETE_CHAT_CONFIRM_DESCRIPTION}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-theme-divider bg-theme-base hover:bg-theme-surface-hover text-theme-primary text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
          >
            {isDeleting ? 'Deleting...' : 'Delete Chat'}
          </button>
        </div>
      </div>
    </div>
  );
};
