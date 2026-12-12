import type { ArtKind } from '@/lib/data-types';

// Simple line drawings of each kind of device, for the tile of a product that has no photo yet.
// 48x48 grid, drawn with the current text color.
const PATHS: Record<ArtKind, string> = {
  phone: 'M16 5h16a3 3 0 0 1 3 3v32a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Zm6 33h4',
  foldable: 'M7 9h15v30H7a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2Zm19 0h15a2 2 0 0 1 2 2v26a2 2 0 0 1-2 2H26ZM22 9h4v30h-4',
  flip: 'M16 4h16a3 3 0 0 1 3 3v15H13V7a3 3 0 0 1 3-3Zm-3 22h22v15a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3Zm9-15h4',
  tablet: 'M9 6h30a3 3 0 0 1 3 3v30a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Zm13 32h4',
  laptop: 'M10 11h28a2 2 0 0 1 2 2v20H8V13a2 2 0 0 1 2-2ZM3 33h42l-2 4H5Z',
  headphones: 'M9 30v-6a15 15 0 0 1 30 0v6M6 30h7v11H9a3 3 0 0 1-3-3Zm29 0h7v8a3 3 0 0 1-3 3h-4Z',
  earbuds:
    'M14 10a6 6 0 0 1 6 6v4a6 6 0 0 1-12 0v-4a6 6 0 0 1 6-6Zm0 16v12M34 10a6 6 0 0 1 6 6v4a6 6 0 0 1-12 0v-4a6 6 0 0 1 6-6Zm0 16v12',
  watch:
    'M17 4h14l2 9H15ZM15 35h18l-2 9H17ZM16 13h16a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4Z',
  console: 'M8 12h32v20H8ZM14 32v4h20v-4M24 12v20',
  glasses: 'M4 20h40M6 20v4a7 7 0 0 0 14 0v-4m8 0v4a7 7 0 0 0 14 0v-4M20 22h8',
  headset: 'M6 18h36a3 3 0 0 1 3 3v8a5 5 0 0 1-5 5h-8l-4-5h-8l-4 5H8a5 5 0 0 1-5-5v-8a3 3 0 0 1 3-3Z',
  tv: 'M4 8h40v26H4Zm14 34h12m-6-8v8',
  camera: 'M6 14h8l3-5h14l3 5h8v24H6Zm18 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z',
  ereader: 'M11 5h26a2 2 0 0 1 2 2v34a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm4 7h18m-18 5h18m-18 5h12',
  handheld: 'M10 14h28a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6Zm6 2h16v16H16ZM9 24h4m-2-2v4',
};

export function DeviceIcon({ kind, className }: { kind: ArtKind | undefined; className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <path d={PATHS[kind ?? 'phone'] ?? PATHS.phone} />
    </svg>
  );
}
