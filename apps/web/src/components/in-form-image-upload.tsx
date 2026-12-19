"use client";

import { useCallback, useRef, useState } from "react";

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_BYTES = 10 * 1024 * 1024;

type UploadResult = { id: string; url: string } | null;

type Props = {
  value?: string | null;
  assetId?: string | null;
  altText?: string;
  onAltTextChange?: (v: string) => void;
  onUpload?: (file: File) => Promise<string | null>;
  onReplace?: (file: File) => Promise<string | null>;
  onRemove?: () => void;
  onAssetChange?: (assetId: string | null, url: string | null) => void;
  disabled?: boolean;
  label?: string;
  uploadEndpoint?: string;
};

async function defaultUpload(file: File, endpoint: string, altText: string): Promise<string | null> {
  const form = new FormData();
  form.append("file", file);
  const url = `${endpoint}?altText=${encodeURIComponent(altText || file.name)}`;
  const res = await fetch(url, { method: "POST", body: file, headers: { "content-type": file.type } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Upload failed.");
  return data.url ?? null;
}

export function InFormImageUpload({
  value,
  assetId,
  altText = "",
  onAltTextChange,
  onUpload,
  onRemove,
  onReplace,
  onAssetChange,
  disabled,
  label = "Image",
  uploadEndpoint = "/api/media/assets/upload",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const validate = (file: File): string | null => {
    if (!ALLOWED.includes(file.type)) return "Use JPG, PNG, WebP or AVIF.";
    if (file.size > MAX_BYTES) return "Image must be 10 MB or smaller.";
    return null;
  };

  const handleFile = useCallback(
    async (file: File) => {
      const err = validate(file);
      if (err) {
        setError(err);
        return;
      }
      setError(null);
      setUploading(true);
      setProgress(0);
      try {
        let url: string | null = null;
        if (value && onReplace) {
          url = await onReplace(file);
        } else if (onUpload) {
          url = await onUpload(file);
        } else {
          url = await defaultUpload(file, uploadEndpoint, altText);
        }
        if (url) {
          onAssetChange?.(null, url);
        } else {
          setError("Upload failed. Try again.");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      } finally {
        setUploading(false);
        setProgress(null);
      }
    },
    [value, onUpload, onReplace, altText, uploadEndpoint, onAssetChange],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">{label}</label>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-lg border-2 border-dashed p-4 text-center transition ${
          dragging ? "border-pink-500 bg-pink-50" : "border-gray-300"
        } ${disabled ? "opacity-50 pointer-events-none" : ""}`}
      >
        {value ? (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt={altText || "preview"} className="mx-auto max-h-48 rounded" />
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={disabled || uploading}
                className="rounded bg-gray-100 px-3 py-1 text-sm"
              >
                Replace
              </button>
              {onRemove && (
                <button
                  type="button"
                  onClick={onRemove}
                  disabled={disabled || uploading}
                  className="rounded bg-red-100 px-3 py-1 text-sm text-red-700"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="text-sm text-gray-600">
              {uploading ? "Uploading…" : "Select an image or drag & drop here"}
            </p>
            <p className="text-xs text-gray-400">JPG, PNG, WebP, AVIF · up to 10 MB</p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled || uploading}
              className="mt-2 rounded bg-pink-500 px-3 py-1 text-sm text-white"
            >
              Choose file
            </button>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ALLOWED.join(",")}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {progress !== null && (
        <div className="h-1 w-full rounded bg-gray-200">
          <div className="h-1 rounded bg-pink-500" style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {onAltTextChange && (
        <input
          type="text"
          value={altText}
          onChange={(e) => onAltTextChange(e.target.value)}
          placeholder="Alt text"
          className="w-full rounded border px-2 py-1 text-sm"
          disabled={disabled}
        />
      )}
    </div>
  );
}