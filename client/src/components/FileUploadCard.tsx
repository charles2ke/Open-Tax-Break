import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface Props {
  title: string;
  description: ReactNode;
  buttonLabel: string;
  accept: string;
  /** Reads the file and applies it. The message of a thrown error is shown to the user. */
  onFile: (file: File) => Promise<void>;
  children?: ReactNode;
}

/** Upload box for a statement that is read in the browser and never uploaded. */
export function FileUploadCard({
  title,
  description,
  buttonLabel,
  accept,
  onFile,
  children,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setError(null);
    setIsReading(true);
    try {
      await onFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file could not be read.');
    } finally {
      setIsReading(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-indigo-300 bg-indigo-50/60 p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-xs text-slate-600">
        {description} The file is read in your browser and never uploaded anywhere.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          aria-label={buttonLabel}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={isReading}
          onClick={() => inputRef.current?.click()}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
        >
          {isReading ? 'Reading…' : buttonLabel}
        </button>
        {fileName && <span className="text-xs text-slate-500">{fileName}</span>}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
      {children}
    </div>
  );
}
