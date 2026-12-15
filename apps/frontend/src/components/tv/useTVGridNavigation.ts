'use client';

import { useEffect, useRef } from 'react';

interface UseTVGridNavigationOptions {
  enabled: boolean;
  sidebarExpanded: boolean;
  onOpenSidebar: () => void;
  onCloseSidebar: () => void;
  onNearBottom?: () => void;
  onBackToTopProgress?: (progress: number | null) => void;
  containerSelector?: string;
}

/**
 * Navegação espacial D-Pad determinística por matriz lógica 2D (rowIndex, colIndex)
 * com disparo de scroll infinito nas últimas 2 linhas e atalho segurar CIMA (5s).
 */
export function useTVGridNavigation({
  enabled,
  sidebarExpanded,
  onOpenSidebar,
  onCloseSidebar,
  onNearBottom,
  onBackToTopProgress,
  containerSelector = '[data-tv-main="true"]',
}: UseTVGridNavigationOptions) {
  const lastCoordRef = useRef<{ row: number; col: number }>({ row: 0, col: 0 });
  const upHoldTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const upHoldStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;

    const getLogicalMatrix = (): HTMLElement[][] => {
      const root = document.querySelector(containerSelector) ?? document.body;
      const rowContainers = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-nav-row]'));
      const matrix: HTMLElement[][] = [];

      for (const container of rowContainers) {
        if (container.offsetParent === null) continue;
        const items = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]',
          ),
        ).filter((el) => el.offsetParent !== null);

        if (items.length === 0) continue;

        const isWrap = container.dataset.tvNavWrap === 'true';
        if (!isWrap) {
          matrix.push(items);
        } else {
          const subRows: HTMLElement[][] = [];
          let currentTop: number | null = null;
          let bucket: HTMLElement[] = [];
          const sorted = [...items].sort((a, b) =>
            Math.abs(a.offsetTop - b.offsetTop) > 12
              ? a.offsetTop - b.offsetTop
              : a.offsetLeft - b.offsetLeft,
          );
          for (const el of sorted) {
            if (currentTop === null || Math.abs(el.offsetTop - currentTop) <= 12) {
              if (currentTop === null) currentTop = el.offsetTop;
              bucket.push(el);
            } else {
              subRows.push(bucket);
              bucket = [el];
              currentTop = el.offsetTop;
            }
          }
          if (bucket.length > 0) subRows.push(bucket);
          for (const r of subRows) matrix.push(r);
        }
      }
      return matrix;
    };

    const focusCoord = (matrix: HTMLElement[][], row: number, col: number) => {
      const targetRow = matrix[row];
      if (!targetRow || targetRow.length === 0) return;
      const clampedCol = Math.max(0, Math.min(col, targetRow.length - 1));
      const el = targetRow[clampedCol];
      if (!el) return;
      lastCoordRef.current = { row, col: clampedCol };
      el.focus({ preventScroll: true });

      const scrollParent = el.closest<HTMLElement>('[data-tv-rail]');
      if (scrollParent) {
        const targetLeft = Math.max(0, el.offsetLeft - Math.round(scrollParent.clientWidth * 0.25));
        scrollParent.scrollTo({ left: targetLeft, behavior: 'smooth' });
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });

      if (onNearBottom && matrix.length >= 2 && row >= matrix.length - 2) {
        onNearBottom();
      }
    };

    const clearUpHold = () => {
      if (upHoldTimerRef.current) {
        clearInterval(upHoldTimerRef.current);
        upHoldTimerRef.current = null;
      }
      upHoldStartRef.current = null;
      onBackToTopProgress?.(null);
    };

    const startUpHold = () => {
      if (upHoldStartRef.current !== null) return;
      upHoldStartRef.current = Date.now();
      upHoldTimerRef.current = setInterval(() => {
        if (upHoldStartRef.current === null) return;
        const elapsed = Date.now() - upHoldStartRef.current;
        if (elapsed >= 5000) {
          clearUpHold();
          window.scrollTo({ top: 0, behavior: 'smooth' });
          const matrix = getLogicalMatrix();
          if (matrix.length > 0) focusCoord(matrix, 0, 0);
        } else if (elapsed >= 1500) {
          onBackToTopProgress?.(Math.min(1, (elapsed - 1500) / 3500));
        }
      }, 100);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      if (key !== 'ArrowUp') {
        clearUpHold();
      } else {
        startUpHold();
      }

      if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'ArrowLeft' && key !== 'ArrowRight') {
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'SELECT') &&
        (key === 'ArrowLeft' || key === 'ArrowRight')
      ) {
        if (active.tagName === 'INPUT' && (active as HTMLInputElement).value.length > 0) {
          return;
        }
      }

      if (sidebarExpanded) {
        if (key === 'ArrowRight') {
          e.preventDefault();
          onCloseSidebar();
          const matrix = getLogicalMatrix();
          if (matrix.length > 0) {
            const r = Math.min(lastCoordRef.current.row, matrix.length - 1);
            focusCoord(matrix, r, lastCoordRef.current.col);
          }
        }
        return;
      }

      if (active?.closest('[data-tv-sidebar="true"]')) return;

      const matrix = getLogicalMatrix();
      if (matrix.length === 0) return;

      let rowIdx = -1;
      let colIdx = -1;
      if (active) {
        for (let r = 0; r < matrix.length; r++) {
          const c = matrix[r].indexOf(active);
          if (c !== -1) {
            rowIdx = r;
            colIdx = c;
            break;
          }
        }
      }

      if (rowIdx === -1) {
        e.preventDefault();
        focusCoord(matrix, 0, 0);
        return;
      }

      e.preventDefault();
      lastCoordRef.current = { row: rowIdx, col: colIdx };

      if (key === 'ArrowRight') {
        const nextCol = colIdx + 1;
        if (nextCol < matrix[rowIdx].length) {
          focusCoord(matrix, rowIdx, nextCol);
        }
      } else if (key === 'ArrowLeft') {
        if (colIdx > 0) {
          focusCoord(matrix, rowIdx, colIdx - 1);
        } else {
          onOpenSidebar();
        }
      } else if (key === 'ArrowDown') {
        if (rowIdx + 1 < matrix.length) {
          focusCoord(matrix, rowIdx + 1, colIdx);
        }
      } else if (key === 'ArrowUp') {
        if (rowIdx > 0) {
          focusCoord(matrix, rowIdx - 1, colIdx);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp') {
        clearUpHold();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearUpHold);
    return () => {
      clearUpHold();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearUpHold);
    };
  }, [enabled, sidebarExpanded, onOpenSidebar, onCloseSidebar, onNearBottom, onBackToTopProgress, containerSelector]);
}
