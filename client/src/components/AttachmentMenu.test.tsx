import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AttachmentMenu, type ValidatedAttachmentFile } from './AttachmentMenu';
import { MAX_UPLOAD_SIZE_BYTES } from '../utils/mediaValidation';

function mockMediaQueries(options: { narrow: boolean; coarse: boolean }) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches:
        (query.includes('max-width: 767px') && options.narrow) ||
        (query.includes('pointer: coarse') && options.coarse),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function Harness({
  onFiles = vi.fn(),
  onSendMobileBatch = vi.fn().mockResolvedValue(undefined),
}: {
  onFiles?: (files: File[]) => void;
  onSendMobileBatch?: (items: ValidatedAttachmentFile[], caption: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <AttachmentMenu
      open={open}
      disabled={false}
      onOpenChange={setOpen}
      onFiles={onFiles}
      onSendMobileBatch={onSendMobileBatch}
    />
  );
}

describe('AttachmentMenu (universal desktop + mobile bottom sheet)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('desktop: has single attach button without duplicate Фото и видео and immediately opens native file picker', () => {
    mockMediaQueries({ narrow: false, coarse: false });
    const onFiles = vi.fn();
    render(<Harness onFiles={onFiles} />);

    const btn = screen.getByRole('button', { name: 'Прикрепить файл' });
    const input = screen.getByTestId('desktop-file-input') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    expect(screen.queryByText('Фото и видео')).not.toBeInTheDocument();

    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    fireEvent.click(btn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mobile-attachment-sheet')).not.toBeInTheDocument();

    const photo = new File(['abc'], 'photo.png', { type: 'image/png' });
    const doc = new File(['pdf'], 'report.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [photo, doc] } });
    expect(onFiles).toHaveBeenCalledWith([photo, doc]);
  });

  it('mobile: opens bottom sheet with Медиа/Файлы tabs, validates limits without dropping valid files, and revokes Blob URLs', async () => {
    mockMediaQueries({ narrow: true, coarse: true });
    const createUrlMock = vi.fn(() => 'blob:mock-preview-1');
    const revokeUrlMock = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createUrlMock });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeUrlMock });
    const onSendMobileBatch = vi.fn().mockResolvedValue(undefined);

    try {
      render(<Harness onSendMobileBatch={onSendMobileBatch} />);

      // Open mobile bottom sheet
      fireEvent.click(screen.getByRole('button', { name: 'Прикрепить файл' }));
      expect(screen.getByTestId('mobile-attachment-sheet')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Медиа/i })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: /Файлы/i })).toBeInTheDocument();

      // Gallery and camera inputs have native mobile attributes
      const galleryInput = screen.getByTestId('mobile-gallery-input') as HTMLInputElement;
      const cameraInput = screen.getByTestId('mobile-camera-input') as HTMLInputElement;
      const docsInput = screen.getByTestId('mobile-docs-input') as HTMLInputElement;
      expect(galleryInput.accept).toBe('image/*,video/*');
      expect(galleryInput.multiple).toBe(true);
      expect(cameraInput.getAttribute('capture')).toBe('environment');
      expect(docsInput.multiple).toBe(true);
      expect(docsInput.getAttribute('accept')).toBeNull();

      // Select one valid image and one oversized file (> 25 MB)
      const validImage = new File(['img-bytes'], 'campus.jpg', { type: 'image/jpeg' });
      const oversized = new File(['x'], 'huge.jpg', { type: 'image/jpeg' });
      Object.defineProperty(oversized, 'size', { value: MAX_UPLOAD_SIZE_BYTES + 1024 });

      fireEvent.change(galleryInput, { target: { files: [validImage, oversized] } });

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/превышает лимит 25 МБ/i);
        expect(screen.getByAltText('campus.jpg')).toBeInTheDocument();
      });
      expect(createUrlMock).toHaveBeenCalledTimes(1);

      // Switch to Файлы tab and select a document
      fireEvent.click(screen.getByRole('tab', { name: /Файлы/i }));
      const docFile = new File(['hello'], 'spravka.pdf', { type: 'application/pdf' });
      fireEvent.change(docsInput, { target: { files: [docFile] } });

      await waitFor(() => {
        expect(screen.getByText('spravka.pdf')).toBeInTheDocument();
      });

      // Add caption and send both queued items
      fireEvent.change(screen.getByPlaceholderText('Добавить подпись...'), { target: { value: 'Отправляю документы' } });
      fireEvent.click(screen.getByRole('button', { name: /Отправить \(2\)/i }));

      await waitFor(() => {
        expect(onSendMobileBatch).toHaveBeenCalledTimes(1);
      });
      const [sentItems, sentCaption] = onSendMobileBatch.mock.calls[0];
      expect(sentItems).toHaveLength(2);
      expect(sentCaption).toBe('Отправляю документы');

      // Blob URL must be revoked when sheet closes after sending
      expect(revokeUrlMock).toHaveBeenCalledWith('blob:mock-preview-1');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: origCreate });
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: origRevoke });
    }
  });
});
