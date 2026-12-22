import { useState, useRef } from 'react';
import toast from 'react-hot-toast';
import { PhotoIcon, XMarkIcon, SparklesIcon } from '@heroicons/react/24/outline';

interface Props {
  referenceImage: string | null;
  onChange: (image: string | null) => void;
  /** What the reference does with this generator; null when the generator cannot use one. */
  note: string | null;
}

const sampleReferences = [
  { label: 'Indigo Bandhani', url: '/static/bandhani_blue.jpg' },
  { label: 'Bandhani Dot Knot', url: '/static/sample_0_bandhani.jpg' },
  { label: 'Ikat Chevron Weave', url: '/static/sample_1_ikat.jpg' },
  { label: 'Emerald Bandhani', url: '/static/bandhani_green.jpg' },
];

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// Downscale to the model's 512px working size and re-encode, so we never send
// the original file (strips metadata, keeps the request small).
async function toDataUrl(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

export function ImageUploader({ referenceImage, onChange, note }: Props) {
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Use a PNG, JPEG or WebP image');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error('Image must be under 10 MB');
      return;
    }
    const url = URL.createObjectURL(file);
    toDataUrl(url)
      .then(onChange)
      .catch(() => toast.error('Could not read that image'))
      .finally(() => URL.revokeObjectURL(url));
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Reference Image <span className="text-xs font-normal text-slate-400">(Optional)</span>
        </span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {note ? 'Style conditioning' : 'Local model only'}
        </span>
      </div>

      {note === null ? (
        <p className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
          Reference images work only with the local SD-Turbo model. The hosted model on this server cannot take one, so
          describe the look in the prompt instead.
        </p>
      ) : (
        <>
          {referenceImage ? (
            <div className="relative rounded-2xl border border-primary-300 dark:border-primary-700 bg-primary-50/40 dark:bg-primary-950/20 p-3 flex items-center gap-4">
              <img
                src={referenceImage}
                alt="Reference preview"
                className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shadow-sm"
              />
              <div className="flex-1 truncate">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <SparklesIcon className="h-4 w-4 text-primary-500" /> Reference Applied
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{note}</p>
              </div>
              <button
                type="button"
                onClick={() => onChange(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Remove reference image"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
          ) : (
            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`relative rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-all ${
                dragActive
                  ? 'border-primary-500 bg-primary-50/50 dark:bg-primary-950/30 scale-[0.99]'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-primary-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png, image/jpeg, image/webp"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <div className="flex flex-col items-center justify-center gap-1.5">
                <div className="h-9 w-9 rounded-xl bg-primary-100/80 dark:bg-primary-900/40 flex items-center justify-center text-primary-600 dark:text-primary-300">
                  <PhotoIcon className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Upload a file or drag and drop
                </p>
                <p className="text-[10px] text-slate-400">PNG, JPG up to 10MB</p>
              </div>
            </div>
          )}

          {/* Quick sample reference chips */}
          {!referenceImage && (
            <div className="flex items-center gap-2 pt-0.5">
              <span className="text-[10px] text-slate-400 whitespace-nowrap">Try samples:</span>
              <div className="flex flex-wrap gap-1.5">
                {sampleReferences.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => toDataUrl(sample.url).then(onChange)}
                    className="text-[10px] px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-primary-50 text-slate-600 hover:text-primary-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 transition-all border border-slate-200 dark:border-slate-700"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
