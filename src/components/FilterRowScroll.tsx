'use client';

import { useEffect } from 'react';

/**
 * Keeps the chosen category visible in the homepage's sideways-scrolling filter row. The radios are hidden
 * and apart from their labels, so the browser does not scroll the row for keyboard users, or when it
 * restores a filter on back navigation. Where the row wraps instead (tablet and up) there is nothing to scroll.
 */
export function FilterRowScroll({ rowId, radioName }: { rowId: string; radioName: string }) {
  useEffect(() => {
    const row = document.getElementById(rowId);
    if (!row) return;
    const radios = [...document.querySelectorAll<HTMLInputElement>(`input[name="${radioName}"]`)];
    const show = () => {
      const id = radios.find((r) => r.checked)?.id;
      const label = [...row.querySelectorAll('label')].find((l) => l.htmlFor === id);
      if (!label) return;
      // Scroll the row only: scrollIntoView could also move the page.
      const r = row.getBoundingClientRect();
      const l = label.getBoundingClientRect();
      const gap = 16;
      if (l.left < r.left + gap) row.scrollLeft += l.left - r.left - gap;
      else if (l.right > r.right - gap) row.scrollLeft += l.right - r.right + gap;
    };
    radios.forEach((r) => r.addEventListener('change', show));
    show();
    return () => radios.forEach((r) => r.removeEventListener('change', show));
  }, [rowId, radioName]);
  return null;
}
