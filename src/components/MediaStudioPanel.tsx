import { useRef, useState } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  Music,
  Piano,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { formatDecodedNotesSummary, type PreparedMediaPayload } from '../music/mediaAnalyzer';
import { NOTE_NAMES, SCALE_LABEL } from '../music/theory';

interface MediaStudioPanelProps {
  media: PreparedMediaPayload | null;
  analyzing: boolean;
  analyzeMessage: string;
  sceneSummary: string;
  detectedStyle: string;
  decodedNotesCount: number;
  decodedNotationPreview: string;
  exportingVideo: boolean;
  exportVideoPct: number;
  videoElRef: React.RefObject<HTMLVideoElement | null>;
  onUploadFile: (file: File) => void;
  onReanalyzeMedia: () => void;
  onOpenNotesInKeys: () => void;
  onExportScoredVideo: () => void;
  onClearMedia: () => void;
}

export function MediaStudioPanel({
  media,
  analyzing,
  analyzeMessage,
  sceneSummary,
  detectedStyle,
  decodedNotesCount,
  decodedNotationPreview,
  exportingVideo,
  exportVideoPct,
  videoElRef,
  onUploadFile,
  onReanalyzeMedia,
  onOpenNotesInKeys,
  onExportScoredVideo,
  onClearMedia,
}: MediaStudioPanelProps) {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUploadFile(file);
    e.target.value = '';
  };

  return (
    <div
      data-testid="media-studio-panel"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onUploadFile(file);
      }}
      className={`rounded-xl border p-3.5 transition-colors space-y-3 ${
        dragActive
          ? 'border-[var(--tw-accent)] bg-[var(--tw-accent-soft)]'
          : 'border-[var(--tw-line)] bg-[var(--tw-bg)]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tw-fg)]">
            <Upload className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
            <span>Media to Music Decoder &amp; Visual Scorer</span>
          </div>
          <p className="text-[11px] text-[var(--tw-muted)]">
            Upload any song/audio (rough, noisy, or any language) to decode exact notes, a photo to compose its visual scene, or a video (including silent video) to scan every frame and embed matching music.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="upload-audio-btn"
            disabled={analyzing}
            onClick={() => audioInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-50 whitespace-nowrap"
          >
            <Music className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
            Upload Song / Audio
          </button>

          <button
            type="button"
            data-testid="upload-video-btn"
            disabled={analyzing}
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-50 whitespace-nowrap"
          >
            <Film className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
            Upload Video
          </button>

          <button
            type="button"
            data-testid="upload-photo-btn"
            disabled={analyzing}
            onClick={() => photoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-50 whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
            Upload Photo
          </button>

          <input
            ref={audioInputRef}
            data-testid="upload-audio-input"
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
            className="hidden"
            onChange={handleFileChange}
          />
          <input
            ref={videoInputRef}
            data-testid="upload-video-input"
            type="file"
            accept="video/*,.mp4,.webm,.mov,.m4v,.mkv"
            className="hidden"
            onChange={handleFileChange}
          />
          <input
            ref={photoInputRef}
            data-testid="upload-photo-input"
            type="file"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {analyzing && (
        <div
          data-testid="media-analyzing-banner"
          className="rounded-lg border border-[var(--tw-accent)]/40 bg-[var(--tw-accent-soft)] px-3 py-2 text-xs font-medium text-[var(--tw-accent)]"
        >
          {analyzeMessage || 'Deeply scanning uploaded media...'}
        </div>
      )}

      {media && !analyzing && (
        <div
          data-testid="media-preview-card"
          className="rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel)] p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {media.kind === 'image' && (
                <img
                  src={media.previewUrl}
                  alt={media.fileName}
                  data-testid="uploaded-photo-preview"
                  className="w-24 h-24 rounded-lg object-cover border border-[var(--tw-line2)] shrink-0"
                />
              )}

              {media.kind === 'video' && (
                <video
                  ref={videoElRef}
                  src={media.previewUrl}
                  muted
                  playsInline
                  controls
                  data-testid="uploaded-video-preview"
                  className="w-44 max-h-28 rounded-lg bg-black border border-[var(--tw-line2)] shrink-0"
                />
              )}

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[var(--tw-fg)] truncate max-w-[260px]">
                    {media.fileName}
                  </span>
                  {detectedStyle && (
                    <>
                      <span className="text-[var(--tw-muted)]" aria-hidden="true">·</span>
                      <span className="font-mono-tab text-[11px] font-semibold text-[var(--tw-accent)]">
                        {detectedStyle}
                      </span>
                    </>
                  )}
                  {media.videoMetadata && (
                    <span className="font-mono-tab text-[10px] text-[var(--tw-muted)]">
                      {media.videoMetadata.width}×{media.videoMetadata.height} ·{' '}
                      {media.videoMetadata.durationSec}s ·{' '}
                      {media.videoMetadata.hasAudio ? 'Audio Decoded' : 'Silent Video (Visual Frame Scored)'}
                    </span>
                  )}
                </div>

                {sceneSummary && (
                  <p data-testid="media-scene-summary" className="text-xs text-[var(--tw-fg2)] leading-relaxed">
                    {sceneSummary}
                  </p>
                )}

                {media.decodedAudio?.hasAudio && (
                  <p className="font-mono-tab text-[11px] text-[var(--tw-muted)]">
                    DSP Signal: {formatDecodedNotesSummary(media.decodedAudio)}
                    {decodedNotesCount > 0 ? ` · Final decoded score: ${decodedNotesCount} notes` : ''}
                  </p>
                )}

                {media.visualStats && !media.decodedAudio?.hasAudio && (
                  <p className="font-mono-tab text-[11px] text-[var(--tw-muted)]">
                    Visual Scan: Brightness {Math.round(media.visualStats.avgLuminance * 100)}% · Contrast{' '}
                    {Math.round(media.visualStats.contrast * 100)}% · Motion{' '}
                    {Math.round(media.visualStats.motionScore * 100)}%
                    {media.visualDirection
                      ? ` · Suggested: ${NOTE_NAMES[media.visualDirection.keyPc]} ${SCALE_LABEL[media.visualDirection.scale]}`
                      : ''}
                  </p>
                )}

                {decodedNotationPreview && (
                  <p
                    data-testid="decoded-notes-preview"
                    className="font-mono-tab text-[11px] text-[var(--tw-accent)] truncate"
                    title={decodedNotationPreview}
                  >
                    Decoded Notes: {decodedNotationPreview}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {decodedNotesCount > 0 && (
                <button
                  type="button"
                  data-testid="open-decoded-notes-btn"
                  onClick={onOpenNotesInKeys}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-xs font-bold whitespace-nowrap"
                >
                  <Piano className="w-3.5 h-3.5" />
                  Play Notes on Keys ({decodedNotesCount})
                </button>
              )}

              {media.kind === 'video' && (
                <button
                  type="button"
                  data-testid="download-scored-video-btn"
                  disabled={exportingVideo}
                  onClick={onExportScoredVideo}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-accent)] bg-[var(--tw-accent-soft)] text-xs font-bold text-[var(--tw-accent)] hover:brightness-110 disabled:opacity-55 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingVideo
                    ? `Putting Music in Video (${exportVideoPct}%)...`
                    : 'Put Music in Video (.webm)'}
                </button>
              )}

              <button
                type="button"
                data-testid="reanalyze-media-btn"
                onClick={onReanalyzeMedia}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" />
                Re-scan
              </button>

              <button
                type="button"
                aria-label="Remove uploaded media"
                onClick={onClearMedia}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-muted)] hover:text-[var(--tw-danger)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {media.videoFrames && media.videoFrames.length > 0 && (
            <div className="space-y-1">
              <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] block">
                Scanned Video Frames ({media.videoFrames.length} chronological keyframes)
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5" data-testid="scanned-video-frames">
                {media.videoFrames.map((f, idx) => (
                  <div
                    key={`${f.timeSec}-${idx}`}
                    className="relative rounded overflow-hidden border border-[var(--tw-line)] bg-black aspect-video"
                  >
                    <img
                      src={f.previewDataUrl}
                      alt={`Frame at ${f.timeSec}s`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0.5 right-1 px-1 rounded bg-black/75 font-mono-tab text-[9px] text-white">
                      {f.timeSec}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
