import { useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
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
  youtubeUrlInput: string;
  onChangeYoutubeUrl: (url: string) => void;
  onAnalyzeYoutubeUrl: (url: string) => void;
  onClearYoutubeUrl: () => void;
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
  youtubeUrlInput,
  onChangeYoutubeUrl,
  onAnalyzeYoutubeUrl,
  onClearYoutubeUrl,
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

      {/* Paste YouTube Video URL to decode all music tracks & instruments */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!analyzing && youtubeUrlInput.trim()) {
            onAnalyzeYoutubeUrl(youtubeUrlInput);
          }
        }}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5"
      >
        <div className="relative flex-1 min-w-0">
          <Link2 className="w-3.5 h-3.5 text-[var(--tw-accent)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="url"
            data-testid="youtube-url-input"
            aria-label="YouTube video URL"
            value={youtubeUrlInput}
            onChange={(e) => onChangeYoutubeUrl(e.target.value)}
            disabled={analyzing}
            placeholder="Paste a YouTube video URL (youtube.com/watch?v=... or youtu.be/...) to decode exact music..."
            className="w-full h-8 pl-8 pr-3 rounded-lg bg-[var(--tw-panel)] border border-[var(--tw-line2)] text-xs text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:outline-none focus:border-[var(--tw-accent)] disabled:opacity-50"
          />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="submit"
            data-testid="decode-youtube-btn"
            disabled={analyzing || !youtubeUrlInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--tw-accent-soft)] border border-[var(--tw-accent)]/60 text-xs font-semibold text-[var(--tw-accent)] hover:bg-[var(--tw-accent)] hover:text-[var(--tw-accent-ink)] disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Film className="w-3.5 h-3.5" />
            Decode YouTube URL
          </button>
          {(youtubeUrlInput.trim() || media?.youtubeUrl) && (
            <button
              type="button"
              data-testid="clear-youtube-url-btn"
              disabled={analyzing}
              onClick={onClearYoutubeUrl}
              title="Clear YouTube URL"
              className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel)] text-xs font-medium text-[var(--tw-muted)] hover:text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Clear URL
            </button>
          )}
        </div>
      </form>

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

              {media.kind === 'video' && media.youtubeUrl && (
                <a
                  href={media.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="relative group w-40 aspect-video rounded-lg overflow-hidden border border-[var(--tw-line2)] bg-black shrink-0"
                  title="Open original video on YouTube"
                >
                  {media.thumbnailUrl ? (
                    <img
                      src={media.thumbnailUrl}
                      alt={media.fileName}
                      data-testid="youtube-thumbnail-preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full grid place-items-center text-[var(--tw-muted)]">
                      <Film className="w-6 h-6" />
                    </div>
                  )}
                  <span className="absolute bottom-1 right-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-white">
                    YouTube <ExternalLink className="w-2.5 h-2.5" />
                  </span>
                </a>
              )}

              {media.kind === 'video' && !media.youtubeUrl && (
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

              {media.kind === 'video' && !media.youtubeUrl && (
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
