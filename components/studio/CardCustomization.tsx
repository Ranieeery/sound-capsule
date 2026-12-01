'use client';

import { useRef } from 'react';
import { CARD_THEMES, type CardThemeId } from '@/lib/cardThemes';
import { PHOTO_ACCEPT_ATTRIBUTE } from '@/lib/localPhoto';

interface CardCustomizationProps {
  title: string;
  photoLabel: string;
  photoUploadLabel: string;
  photoReplaceLabel: string;
  photoRemoveLabel: string;
  photoPrivacyLabel: string;
  photoErrorText: string | null;
  uploadedPhoto: string | null;
  photoBusy: boolean;
  isBusy: boolean;
  themeLabel: string;
  themeId: CardThemeId;
  showUsernameLabel: string;
  showUsername: boolean;
  onPhotoSelected: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: () => void;
  onThemeChange: (nextTheme: CardThemeId) => void;
  onShowUsernameChange: (checked: boolean) => void;
}

export function CardCustomization({
  title,
  photoLabel,
  photoUploadLabel,
  photoReplaceLabel,
  photoRemoveLabel,
  photoPrivacyLabel,
  photoErrorText,
  uploadedPhoto,
  photoBusy,
  isBusy,
  themeLabel,
  themeId,
  showUsernameLabel,
  showUsername,
  onPhotoSelected,
  onRemovePhoto,
  onThemeChange,
  onShowUsernameChange,
}: CardCustomizationProps) {
  const photoInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-4 rounded-lg border border-line bg-field p-4">
      <span className="block text-[11px] font-medium uppercase tracking-wider text-muted">
        {title}
      </span>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg">{photoLabel}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              disabled={photoBusy || isBusy}
              className="min-h-11 touch-manipulation rounded-md border border-line-strong bg-surface px-3 py-2 text-[11px] font-medium text-fg transition-colors hover:border-subtle active:scale-[0.98] disabled:cursor-wait disabled:opacity-50 sm:min-h-0 sm:px-2.5 sm:py-1.5"
            >
              {uploadedPhoto ? photoReplaceLabel : photoUploadLabel}
            </button>
            {uploadedPhoto && (
              <button
                type="button"
                onClick={onRemovePhoto}
                className="min-h-11 touch-manipulation rounded-md border border-line bg-transparent px-3 py-2 text-[11px] text-muted transition-colors hover:text-fg active:scale-[0.98] sm:min-h-0 sm:px-2.5 sm:py-1.5"
              >
                {photoRemoveLabel}
              </button>
            )}
          </div>
        </div>
        <input
          ref={photoInputRef}
          type="file"
          accept={PHOTO_ACCEPT_ATTRIBUTE}
          onChange={onPhotoSelected}
          className="sr-only"
          aria-label={photoUploadLabel}
        />
        <p className="text-[11px] leading-relaxed text-subtle">{photoPrivacyLabel}</p>
        {photoErrorText && (
          <p role="alert" className="text-[11px] text-accent">
            {photoErrorText}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <span className="block text-xs font-medium text-fg">{themeLabel}</span>
        <div className="flex flex-wrap items-center gap-2.5">
          {CARD_THEMES.map((theme) => {
            const selected = theme.id === themeId;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => onThemeChange(theme.id)}
                aria-label={theme.name}
                aria-pressed={selected}
                title={theme.name}
                className={`flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border transition-transform active:scale-95 sm:h-9 sm:w-9 ${
                  selected
                    ? 'border-fg scale-110'
                    : 'border-line-strong hover:scale-105'
                }`}
              >
                <span
                  className="h-5 w-5 rounded-full"
                  style={{ backgroundColor: theme.accent }}
                />
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 py-2 text-xs text-muted sm:min-h-0 sm:py-0.5">
        <input
          type="checkbox"
          checked={showUsername}
          onChange={(event) => onShowUsernameChange(event.target.checked)}
          className="h-4 w-4 rounded border-line-strong bg-field"
          style={{ accentColor: '#F06848' }}
        />
        <span>{showUsernameLabel}</span>
      </label>
    </div>
  );
}
