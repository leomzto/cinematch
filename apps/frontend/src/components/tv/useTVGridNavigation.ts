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

function buildMatrixForScope(scope: HTMLElement): HTMLElement[][] {
  const rowContainers = Array.from(scope.querySelectorAll<HTMLElement>('[data-tv-nav-row]'));
  const matrix: HTMLElement[][] = [];

  for (const container of rowContainers) {
    if (container.offsetParent === null) continue;
    const items = Array.from(
      container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), a[href]',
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
}

function ensureElementVisibleInContainer(el: HTMLElement) {
  const scrollBox = el.closest<HTMLElement>('[data-tv-scroll-container="true"]');
  if (scrollBox) {
    const elRect = el.getBoundingClientRect();
    const boxRect = scrollBox.getBoundingClientRect();
    const margin = 24;
    if (elRect.top < boxRect.top + margin) {
      scrollBox.scrollTop = Math.max(0, scrollBox.scrollTop - (boxRect.top + margin - elRect.top));
    } else if (elRect.bottom > boxRect.bottom - margin) {
      scrollBox.scrollTop += elRect.bottom - (boxRect.bottom - margin);
    }
    return;
  }

  const scrollParent = el.closest<HTMLElement>('[data-tv-rail]');
  if (scrollParent) {
    const targetLeft = Math.max(0, el.offsetLeft - Math.round(scrollParent.clientWidth * 0.25));
    scrollParent.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

function normalizeTVDirection(e: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | null {
  const code = e.keyCode || e.which;
  if (e.key === 'ArrowUp' || code === 38) return 'ArrowUp';
  if (e.key === 'ArrowDown' || code === 40) return 'ArrowDown';
  if (e.key === 'ArrowLeft' || code === 37) return 'ArrowLeft';
  if (e.key === 'ArrowRight' || code === 39) return 'ArrowRight';
  return null;
}

export function focusFirstInTVMain(containerSelector = '[data-tv-main="true"]'): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.querySelector<HTMLElement>(containerSelector) ?? document.body;
  const left = root.querySelector<HTMLElement>('[data-tv-split-pane="left"]');
  const right = root.querySelector<HTMLElement>('[data-tv-split-pane="right"]');
  if (left && right && left.offsetParent !== null && right.offsetParent !== null) {
    const leftMat = buildMatrixForScope(left);
    if (leftMat[0]?.[0]) {
      leftMat[0][0].focus({ preventScroll: true });
      return true;
    }
  }
  const mat = buildMatrixForScope(root);
  if (mat[0]?.[0]) {
    mat[0][0].focus({ preventScroll: true });
    return true;
  }
  return false;
}

/**
 * Navegação espacial D-Pad determinística por matriz lógica 2D (rowIndex, colIndex),
 * suporte a Split-Screen (painel esquerdo + painel direito com scroll isolado),
 * disparo de scroll infinito nas últimas 2 linhas e atalho segurar CIMA (5s).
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
  const lastCoordRef = useRef<{ row: number; col: number; pane?: 'left' | 'right' }>({
    row: 0,
    col: 0,
  });
  const upHoldTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const upHoldStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;

    const getRoot = (): HTMLElement =>
      document.querySelector<HTMLElement>(containerSelector) ?? document.body;

    const getSplitPanes = (root: HTMLElement) => {
      const left = root.querySelector<HTMLElement>('[data-tv-split-pane="left"]');
      const right = root.querySelector<HTMLElement>('[data-tv-split-pane="right"]');
      if (left && right && left.offsetParent !== null && right.offsetParent !== null) {
        return { left, right };
      }
      return null;
    };

    const focusCoord = (
      matrix: HTMLElement[][],
      row: number,
      col: number,
      pane?: 'left' | 'right',
    ) => {
      const targetRow = matrix[row];
      if (!targetRow || targetRow.length === 0) return;
      const clampedCol = Math.max(0, Math.min(col, targetRow.length - 1));
      const el = targetRow[clampedCol];
      if (!el) return;
      lastCoordRef.current = { row, col: clampedCol, pane };
      el.focus({ preventScroll: true });
      ensureElementVisibleInContainer(el);

      if (
        onNearBottom &&
        (!pane || pane === 'right') &&
        matrix.length >= 2 &&
        row >= matrix.length - 2
      ) {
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
          const root = getRoot();
          const split = getSplitPanes(root);
          if (split) {
            const rightScroll = split.right.matches('[data-tv-scroll-container="true"]')
              ? split.right
              : split.right.querySelector<HTMLElement>('[data-tv-scroll-container="true"]');
            if (rightScroll) rightScroll.scrollTop = 0;
            const rightMatrix = buildMatrixForScope(split.right);
            if (rightMatrix.length > 0) focusCoord(rightMatrix, 0, 0, 'right');
            return;
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
          const matrix = buildMatrixForScope(root);
          if (matrix.length > 0) focusCoord(matrix, 0, 0);
        } else if (elapsed >= 1500) {
          onBackToTopProgress?.(Math.min(1, (elapsed - 1500) / 3500));
        }
      }, 100);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const active = document.activeElement as HTMLElement | null;

      // Suporte explícito a DPAD_CENTER (keyCode 23) na Android TV
      if ((e.key === 'DPadCenter' || (e.key === 'Unidentified' && code === 23)) && active) {
        e.preventDefault();
        active.click();
        return;
      }

      const key = normalizeTVDirection(e);
      if (key !== 'ArrowUp') {
        clearUpHold();
      } else {
        startUpHold();
      }

      if (!key) {
        return;
      }

      const root = getRoot();
      const split = getSplitPanes(root);

      if (sidebarExpanded) {
        if (key === 'ArrowRight') {
          e.preventDefault();
          onCloseSidebar();
          if (split) {
            const targetPane = lastCoordRef.current.pane === 'right' ? split.right : split.left;
            const mat = buildMatrixForScope(targetPane);
            if (mat.length > 0) {
              const r = Math.min(lastCoordRef.current.row, mat.length - 1);
              focusCoord(mat, r, lastCoordRef.current.col, lastCoordRef.current.pane ?? 'left');
            }
          } else {
            const matrix = buildMatrixForScope(root);
            if (matrix.length > 0) {
              const r = Math.min(lastCoordRef.current.row, matrix.length - 1);
              focusCoord(matrix, r, lastCoordRef.current.col);
            }
          }
        }
        return;
      }

      if (sidebarExpanded && active?.closest('[data-tv-sidebar="true"]')) return;

      if (split) {
        const leftMatrix = buildMatrixForScope(split.left);
        const rightMatrix = buildMatrixForScope(split.right);
        let activePane: 'left' | 'right' | null = null;
        let rowIdx = -1;
        let colIdx = -1;

        if (active) {
          for (let r = 0; r < leftMatrix.length; r++) {
            const c = leftMatrix[r].indexOf(active);
            if (c !== -1) {
              activePane = 'left';
              rowIdx = r;
              colIdx = c;
              break;
            }
          }
          if (activePane === null) {
            for (let r = 0; r < rightMatrix.length; r++) {
              const c = rightMatrix[r].indexOf(active);
              if (c !== -1) {
                activePane = 'right';
                rowIdx = r;
                colIdx = c;
                break;
              }
            }
          }
        }

        if (activePane === null || rowIdx === -1) {
          e.preventDefault();
          if (leftMatrix.length > 0) focusCoord(leftMatrix, 0, 0, 'left');
          else if (rightMatrix.length > 0) focusCoord(rightMatrix, 0, 0, 'right');
          return;
        }

        e.preventDefault();
        if (activePane === 'left') {
          if (key === 'ArrowRight') {
            if (colIdx + 1 < leftMatrix[rowIdx].length) {
              focusCoord(leftMatrix, rowIdx, colIdx + 1, 'left');
            } else if (rightMatrix.length > 0) {
              const targetRow = Math.min(rowIdx, rightMatrix.length - 1);
              focusCoord(rightMatrix, targetRow, 0, 'right');
            }
          } else if (key === 'ArrowLeft') {
            if (colIdx > 0) {
              focusCoord(leftMatrix, rowIdx, colIdx - 1, 'left');
            } else {
              lastCoordRef.current = { row: rowIdx, col: colIdx, pane: 'left' };
              onOpenSidebar();
            }
          } else if (key === 'ArrowDown') {
            if (rowIdx + 1 < leftMatrix.length) {
              focusCoord(leftMatrix, rowIdx + 1, colIdx, 'left');
            }
          } else if (key === 'ArrowUp') {
            if (rowIdx > 0) {
              focusCoord(leftMatrix, rowIdx - 1, colIdx, 'left');
            }
          }
        } else {
          if (key === 'ArrowLeft') {
            if (colIdx > 0) {
              focusCoord(rightMatrix, rowIdx, colIdx - 1, 'right');
            } else if (leftMatrix.length > 0) {
              const targetRow = Math.min(rowIdx, leftMatrix.length - 1);
              const lastCol = Math.max(0, leftMatrix[targetRow].length - 1);
              focusCoord(leftMatrix, targetRow, lastCol, 'left');
            }
          } else if (key === 'ArrowRight') {
            if (colIdx + 1 < rightMatrix[rowIdx].length) {
              focusCoord(rightMatrix, rowIdx, colIdx + 1, 'right');
            }
          } else if (key === 'ArrowDown') {
            if (rowIdx + 1 < rightMatrix.length) {
              focusCoord(rightMatrix, rowIdx + 1, colIdx, 'right');
            }
          } else if (key === 'ArrowUp') {
            if (rowIdx > 0) {
              focusCoord(rightMatrix, rowIdx - 1, colIdx, 'right');
            }
          }
        }
        return;
      }

      const matrix = buildMatrixForScope(root);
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
  }, [
    enabled,
    sidebarExpanded,
    onOpenSidebar,
    onCloseSidebar,
    onNearBottom,
    onBackToTopProgress,
    containerSelector,
  ]);
}
