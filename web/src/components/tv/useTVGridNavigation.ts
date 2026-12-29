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

const MATRIX_CACHE_TTL_MS = 400;
const FOCUSABLE_ITEM_SELECTOR =
  'button:not([disabled]):not([data-tv-ignore="true"]), select:not([disabled]):not([data-tv-ignore="true"]), input:not([disabled]):not([data-tv-ignore="true"]), a[href]:not([data-tv-ignore="true"])';

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function findInMatrix(
  matrix: HTMLElement[][],
  target: HTMLElement | null,
): { row: number; col: number } | null {
  if (!target) return null;
  for (let r = 0; r < matrix.length; r++) {
    const c = matrix[r].indexOf(target);
    if (c !== -1) return { row: r, col: c };
  }
  return null;
}

function buildMatrixForScope(scope: HTMLElement): HTMLElement[][] {
  const rowContainers = Array.from(scope.querySelectorAll<HTMLElement>('[data-tv-nav-row]')).filter(
    (container) => {
      const parentRow = container.parentElement?.closest('[data-tv-nav-row]');
      return !parentRow || !scope.contains(parentRow);
    },
  );
  const matrix: HTMLElement[][] = [];

  for (const container of rowContainers) {
    if (container.offsetParent === null) continue;
    const items = Array.from(
      container.querySelectorAll<HTMLElement>(FOCUSABLE_ITEM_SELECTOR),
    ).filter((el) => el.offsetParent !== null);

    if (items.length === 0) continue;

    const inRail = Boolean(container.closest('[data-tv-rail]'));
    const isWrap = container.dataset.tvNavWrap === 'true';

    if (inRail && !isWrap) {
      matrix.push(items);
      continue;
    }

    const rects = new Map<
      HTMLElement,
      { top: number; left: number; height: number; width: number; centerY: number }
    >();
    let hasLayout = false;
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) hasLayout = true;
      rects.set(el, {
        top: r.top,
        left: r.left,
        height: r.height,
        width: r.width,
        centerY: r.top + r.height / 2,
      });
    }

    if (!hasLayout) {
      matrix.push(items);
      continue;
    }

    const subRows: HTMLElement[][] = [];
    const sortedByY = [...items].sort((a, b) => {
      const posA = rects.get(a)!;
      const posB = rects.get(b)!;
      return posA.centerY - posB.centerY || posA.left - posB.left;
    });

    let bucket: HTMLElement[] = [];
    let rowRefCenterY: number | null = null;
    let rowRefHeight = 0;

    for (const el of sortedByY) {
      const pos = rects.get(el)!;
      const tol = Math.max(18, Math.round(rowRefHeight * 0.45));
      if (rowRefCenterY === null || Math.abs(pos.centerY - rowRefCenterY) <= tol) {
        if (rowRefCenterY === null) {
          rowRefCenterY = pos.centerY;
          rowRefHeight = pos.height;
        } else {
          rowRefHeight = Math.max(rowRefHeight, pos.height);
        }
        bucket.push(el);
      } else {
        bucket.sort((a, b) => rects.get(a)!.left - rects.get(b)!.left);
        subRows.push(bucket);
        bucket = [el];
        rowRefCenterY = pos.centerY;
        rowRefHeight = pos.height;
      }
    }
    if (bucket.length > 0) {
      bucket.sort((a, b) => rects.get(a)!.left - rects.get(b)!.left);
      subRows.push(bucket);
    }
    for (const r of subRows) matrix.push(r);
  }
  return matrix;
}

function tvScrollBehavior(): ScrollBehavior {
  if (process.env.NEXT_PUBLIC_TV_PACKAGED === '1') {
    return 'auto';
  }
  if (typeof window !== 'undefined' && ('tizen' in window || 'webOS' in window || 'webOSSystem' in window)) {
    return 'auto';
  }
  if (typeof navigator === 'undefined') return 'smooth';
  // Tizen/webOS/Android TV: scroll instantâneo evita fila de animações ao segurar as setas
  return /Android|Tizen|Web0S|webOS|SMART-TV|SmartTV|Large Screen|NetCast|Maple|BRAVIA|AFT|GoogleTV/i.test(
    navigator.userAgent,
  )
    ? 'auto'
    : 'smooth';
}

function ensureElementVisibleInContainer(el: HTMLElement, movedVertically = true, isTopRow = false) {
  const behavior = tvScrollBehavior();
  const margin = 24;

  const scrollParent = el.closest<HTMLElement>('[data-tv-rail]');
  if (scrollParent) {
    const elRect = el.getBoundingClientRect();
    const parentRect = scrollParent.getBoundingClientRect();
    const maxScrollLeft = Math.max(0, scrollParent.scrollWidth - scrollParent.clientWidth);
    const rawTargetLeft =
      elRect.left - parentRect.left + scrollParent.scrollLeft - Math.round(scrollParent.clientWidth * 0.25);
    const targetLeft = Math.max(0, Math.min(maxScrollLeft, rawTargetLeft));
    if (Math.abs(scrollParent.scrollLeft - targetLeft) > 2) {
      scrollParent.scrollLeft = targetLeft;
    }
  }

  const scrollBox = el.closest<HTMLElement>('[data-tv-scroll-container="true"]');
  if (scrollBox) {
    if (isTopRow) {
      scrollBox.scrollTop = 0;
      return;
    }
    const elRect = el.getBoundingClientRect();
    const boxRect = scrollBox.getBoundingClientRect();
    if (elRect.top < boxRect.top + margin) {
      scrollBox.scrollTop = Math.max(0, scrollBox.scrollTop - (boxRect.top + margin - elRect.top));
    } else if (elRect.bottom > boxRect.bottom - margin) {
      scrollBox.scrollTop += elRect.bottom - (boxRect.bottom - margin);
    }
    return;
  }

  if (!movedVertically) return;

  if (typeof window !== 'undefined') {
    const isHeroOrTop =
      isTopRow ||
      Boolean(
        el.closest(
          '[data-tv-hero-banner="true"], [data-tv-nav-row="hero"], [data-tv-nav-row="guest-login"]',
        ),
      );
    if (isHeroOrTop) {
      if (behavior === 'auto') {
        window.scrollTo(0, 0);
        if (document.documentElement) document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
      } else {
        window.scrollTo({ top: 0, behavior });
      }
      return;
    }

    const elRect = el.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const topMargin = el.closest('[data-tv-rail]') ? 92 : margin;
    if (elRect.top < topMargin) {
      const delta = elRect.top - topMargin;
      if (behavior === 'auto') {
        window.scrollBy(0, delta);
      } else {
        window.scrollBy({ top: delta, behavior });
      }
    } else if (elRect.bottom > viewportHeight - margin) {
      const delta = elRect.bottom - (viewportHeight - margin);
      if (behavior === 'auto') {
        window.scrollBy(0, delta);
      } else {
        window.scrollBy({ top: delta, behavior });
      }
    }
  }
}

function findClosestColumnByX(fromEl: HTMLElement, targetRow: HTMLElement[]): number {
  if (targetRow.length === 0) return 0;
  const fromRect = fromEl.getBoundingClientRect();
  const fromCenterX = fromRect.left + fromRect.width / 2;

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < targetRow.length; i++) {
    const candidate = targetRow[i];
    if (!candidate || !candidate.isConnected || candidate.offsetParent === null) continue;
    const rect = candidate.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const candidateCenterX = rect.left + rect.width / 2;
    const dist = Math.abs(candidateCenterX - fromCenterX);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function normalizeTVDirection(e: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | null {
  const code = e.keyCode || e.which;
  if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) return 'ArrowUp';
  if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) return 'ArrowDown';
  if (e.key === 'ArrowLeft' || e.key === 'Left' || code === 37) return 'ArrowLeft';
  if (e.key === 'ArrowRight' || e.key === 'Right' || code === 39) return 'ArrowRight';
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
      ensureElementVisibleInContainer(leftMat[0][0], true, true);
      return true;
    }
  }
  const mat = buildMatrixForScope(root);
  if (mat[0]?.[0]) {
    mat[0][0].focus({ preventScroll: true });
    ensureElementVisibleInContainer(mat[0][0], true, true);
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
  const onOpenSidebarRef = useRef(onOpenSidebar);
  onOpenSidebarRef.current = onOpenSidebar;
  const onCloseSidebarRef = useRef(onCloseSidebar);
  onCloseSidebarRef.current = onCloseSidebar;
  const onNearBottomRef = useRef(onNearBottom);
  onNearBottomRef.current = onNearBottom;
  const onBackToTopProgressRef = useRef(onBackToTopProgress);
  onBackToTopProgressRef.current = onBackToTopProgress;

  useEffect(() => {
    if (!enabled) return undefined;

    let matrixCache = new WeakMap<HTMLElement, { matrix: HTMLElement[][]; timestamp: number }>();
    let rowCache = new WeakMap<HTMLElement, HTMLElement[]>();

    const invalidateMatrixCache = () => {
      matrixCache = new WeakMap();
    };

    const getRowItems = (rowContainer: HTMLElement): HTMLElement[] => {
      const cached = rowCache.get(rowContainer);
      if (cached && cached.length > 0 && cached[0].isConnected) {
        return cached;
      }
      const items = Array.from(
        rowContainer.querySelectorAll<HTMLElement>(FOCUSABLE_ITEM_SELECTOR),
      ).filter((el) => el.offsetParent !== null);
      rowCache.set(rowContainer, items);
      return items;
    };

    const getRoot = (): HTMLElement =>
      document.querySelector<HTMLElement>(containerSelector) ?? document.body;

    let initialFocusRaf: number | null = null;
    if (!sidebarExpanded) {
      const root = getRoot();
      const activeEl = document.activeElement;
      if (!activeEl || activeEl === document.body || !root.contains(activeEl)) {
        initialFocusRaf = requestAnimationFrame(() => {
          focusFirstInTVMain(containerSelector);
        });
      }
    }

    const getCachedMatrix = (
      scope: HTMLElement,
      activeEl?: HTMLElement | null,
      forceRefresh = false,
      allowStaleIfActiveRowConnected = false,
    ): HTMLElement[][] => {
      if (!forceRefresh) {
        const cached = matrixCache.get(scope);
        if (cached) {
          const withinTtl = nowMs() - cached.timestamp < MATRIX_CACHE_TTL_MS;
          const activePos = activeEl ? findInMatrix(cached.matrix, activeEl) : null;
          const activeRowConnected =
            allowStaleIfActiveRowConnected &&
            activePos !== null &&
            cached.matrix[activePos.row].every((el) => el.isConnected);
          if (withinTtl || activeRowConnected) {
            const firstConnected = cached.matrix[0]?.[0]?.isConnected ?? true;
            const activeMissing =
              Boolean(activeEl) &&
              activeEl !== scope &&
              scope.contains(activeEl as Node) &&
              activePos === null;
            if (firstConnected && !activeMissing) {
              return cached.matrix;
            }
          }
        }
      }
      const matrix = buildMatrixForScope(scope);
      matrixCache.set(scope, { matrix, timestamp: nowMs() });
      return matrix;
    };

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
      movedVertically = true,
    ) => {
      const targetRow = matrix[row];
      if (!targetRow || targetRow.length === 0) return;
      const clampedCol = Math.max(0, Math.min(col, targetRow.length - 1));
      const el = targetRow[clampedCol];
      if (!el || !el.isConnected) return;
      lastCoordRef.current = { row, col: clampedCol, pane };
      el.focus({ preventScroll: true });
      ensureElementVisibleInContainer(el, movedVertically, row === 0);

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
      onBackToTopProgressRef.current?.(null);
    };

    const startUpHold = () => {
      if (sidebarExpanded || upHoldStartRef.current !== null) return;
      upHoldStartRef.current = Date.now();
      upHoldTimerRef.current = setInterval(() => {
        if (upHoldStartRef.current === null) return;
        const elapsed = Date.now() - upHoldStartRef.current;
        if (elapsed >= 1800) {
          clearUpHold();
          const root = getRoot();
          const split = getSplitPanes(root);
          if (split) {
            const rightScroll = split.right.matches('[data-tv-scroll-container="true"]')
              ? split.right
              : split.right.querySelector<HTMLElement>('[data-tv-scroll-container="true"]');
            if (rightScroll) rightScroll.scrollTop = 0;
            const rightMatrix = getCachedMatrix(split.right, null, true);
            if (rightMatrix.length > 0) focusCoord(rightMatrix, 0, 0, 'right');
            return;
          }
          if (tvScrollBehavior() === 'auto') {
            window.scrollTo(0, 0);
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          const matrix = getCachedMatrix(root, null, true);
          if (matrix.length > 0) focusCoord(matrix, 0, 0);
        } else if (elapsed >= 500) {
          onBackToTopProgressRef.current?.(Math.min(1, (elapsed - 500) / 1300));
        }
      }, 100);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      const active = document.activeElement as HTMLElement | null;

      // Suporte explícito a DPAD_CENTER / Select (keyCode 23) na Android TV
      if ((e.key === 'DPadCenter' || e.key === 'Select' || code === 23) && active) {
        e.preventDefault();
        if (!e.repeat) active.click();
        return;
      }

      // PageUp/ChannelUp (427/33) & PageDown/ChannelDown (428/34) para zapping rápido
      if (e.key === 'PageUp' || e.key === 'ChannelUp' || code === 427 || code === 33) {
        const root = getRoot();
        const split = getSplitPanes(root);
        if (split) {
          const inRight = Boolean(active && split.right.contains(active));
          const paneName: 'left' | 'right' = inRight ? 'right' : 'left';
          const scope = inRight ? split.right : split.left;
          const mat = getCachedMatrix(scope, active, true);
          const curRow = active ? mat.findIndex((row) => row.includes(active)) : -1;
          if (mat.length > 0) {
            e.preventDefault();
            const nextRow = curRow >= 0 ? Math.max(0, curRow - 3) : 0;
            focusCoord(mat, nextRow, 0, paneName);
          }
          return;
        }
        const matrix = getCachedMatrix(root, null, true);
        const curRow = active ? matrix.findIndex((row) => row.includes(active)) : -1;
        if (matrix.length > 0) {
          e.preventDefault();
          const nextRow = curRow >= 0 ? Math.max(0, curRow - 3) : 0;
          if (nextRow === 0) {
            if (tvScrollBehavior() === 'auto') {
              window.scrollTo(0, 0);
            } else {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }
          focusCoord(matrix, nextRow, 0);
        }
        return;
      }
      if (e.key === 'PageDown' || e.key === 'ChannelDown' || code === 428 || code === 34) {
        const root = getRoot();
        const split = getSplitPanes(root);
        if (split) {
          const inRight = Boolean(active && split.right.contains(active));
          const paneName: 'left' | 'right' = inRight ? 'right' : 'left';
          const scope = inRight ? split.right : split.left;
          const mat = getCachedMatrix(scope, active, true);
          const curRow = active ? mat.findIndex((row) => row.includes(active)) : -1;
          if (mat.length > 0) {
            e.preventDefault();
            const nextRow = curRow >= 0 ? Math.min(mat.length - 1, curRow + 3) : 0;
            focusCoord(mat, nextRow, 0, paneName);
          }
          return;
        }
        const matrix = getCachedMatrix(root, null, true);
        const curRow = active ? matrix.findIndex((row) => row.includes(active)) : -1;
        if (matrix.length > 0) {
          e.preventDefault();
          const nextRow = curRow >= 0 ? Math.min(matrix.length - 1, curRow + 3) : 0;
          focusCoord(matrix, nextRow, 0);
        }
        return;
      }

      if (
        e.key === 'MediaFastForward' ||
        e.key === 'FastForward' ||
        e.key === 'MediaTrackNext' ||
        code === 417 ||
        code === 228 ||
        e.key === 'MediaRewind' ||
        e.key === 'Rewind' ||
        e.key === 'MediaTrackPrevious' ||
        code === 412 ||
        code === 227
      ) {
        const root = getRoot();
        const matrix = getCachedMatrix(root, null, true);
        const coord = findInMatrix(matrix, active);
        if (coord && matrix[coord.row].length > 1) {
          e.preventDefault();
          const forward =
            e.key === 'MediaFastForward' ||
            e.key === 'FastForward' ||
            e.key === 'MediaTrackNext' ||
            code === 417 ||
            code === 228;
          const nextCol = forward
            ? Math.min(matrix[coord.row].length - 1, coord.col + 5)
            : Math.max(0, coord.col - 5);
          focusCoord(matrix, coord.row, nextCol);
        }
        return;
      }

      const key = normalizeTVDirection(e);
      if (key !== 'ArrowUp' || sidebarExpanded) {
        clearUpHold();
      } else {
        startUpHold();
      }

      if (!key) {
        return;
      }

      if (
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable) &&
        key !== 'ArrowUp' &&
        key !== 'ArrowDown'
      ) {
        return;
      }

      const root = getRoot();
      const split = getSplitPanes(root);

      // Recuperação segura se o foco caiu no body ou em elemento desconectado/oculto
      if (
        !sidebarExpanded &&
        (!active || active === document.body || !active.isConnected || active.offsetParent === null)
      ) {
        e.preventDefault();
        e.stopPropagation();
        focusFirstInTVMain(containerSelector);
        return;
      }

      if (sidebarExpanded) {
        if (key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          onCloseSidebarRef.current();
          invalidateMatrixCache();
          if (split) {
            const preferRight = lastCoordRef.current.pane === 'right';
            const primaryPane = preferRight ? split.right : split.left;
            let mat = getCachedMatrix(primaryPane, null, true);
            let targetPaneName: 'left' | 'right' = preferRight ? 'right' : 'left';
            if (mat.length === 0 && preferRight) {
              mat = getCachedMatrix(split.left, null, true);
              targetPaneName = 'left';
            }
            if (mat.length > 0) {
              const r = Math.min(lastCoordRef.current.row, mat.length - 1);
              focusCoord(mat, r, lastCoordRef.current.col, targetPaneName);
            }
          } else {
            const matrix = getCachedMatrix(root, null, true);
            if (matrix.length > 0) {
              const r = Math.min(lastCoordRef.current.row, matrix.length - 1);
              focusCoord(matrix, r, lastCoordRef.current.col);
            }
          }
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const tryHorizontalCachedMove = (
        direction: 'ArrowLeft' | 'ArrowRight',
        activeEl: HTMLElement,
      ): boolean => {
        const rowContainer = activeEl.closest<HTMLElement>('[data-tv-rail]');
        if (
          !rowContainer ||
          !rowContainer.isConnected ||
          !root.contains(rowContainer) ||
          rowContainer.dataset.tvNavWrap === 'true'
        ) {
          return false;
        }

        let items = getRowItems(rowContainer);
        let colIdx = items.indexOf(activeEl);
        if (colIdx === -1) {
          rowCache.delete(rowContainer);
          items = getRowItems(rowContainer);
          colIdx = items.indexOf(activeEl);
          if (colIdx === -1) return false;
        }

        const pane: 'left' | 'right' | undefined = split
          ? split.right.contains(rowContainer)
            ? 'right'
            : split.left.contains(rowContainer)
              ? 'left'
              : undefined
          : undefined;

        const syncHorizontalRow = () => {
          const targetScope = split
            ? pane === 'right'
              ? split.right
              : split.left
            : root;
          const mat = getCachedMatrix(targetScope, activeEl, false, true);
          return findInMatrix(mat, activeEl)?.row ?? lastCoordRef.current.row;
        };

        if (direction === 'ArrowRight') {
          if (colIdx + 1 < items.length) {
            const nextEl = items[colIdx + 1];
            if (!nextEl || !nextEl.isConnected || nextEl.offsetParent === null) {
              rowCache.delete(rowContainer);
              return false;
            }
            lastCoordRef.current = { row: syncHorizontalRow(), col: colIdx + 1, pane };
            nextEl.focus({ preventScroll: true });
            ensureElementVisibleInContainer(nextEl, false);
            return true;
          }
          return !(split && pane === 'left');
        }

        if (colIdx > 0) {
          const prevEl = items[colIdx - 1];
          if (!prevEl || !prevEl.isConnected || prevEl.offsetParent === null) {
            rowCache.delete(rowContainer);
            return false;
          }
          lastCoordRef.current = { row: syncHorizontalRow(), col: colIdx - 1, pane };
          prevEl.focus({ preventScroll: true });
          ensureElementVisibleInContainer(prevEl, false);
          return true;
        }

        return false;
      };

      const isHorizontal = key === 'ArrowLeft' || key === 'ArrowRight';
      if (isHorizontal && active && tryHorizontalCachedMove(key, active)) {
        return;
      }

      if (split) {
        const leftMatrix = getCachedMatrix(split.left, active, false, isHorizontal);
        const rightMatrix = getCachedMatrix(split.right, active, false, isHorizontal);
        let activePane: 'left' | 'right' | null = null;
        let rowIdx = -1;
        let colIdx = -1;

        if (active) {
          const leftPos = findInMatrix(leftMatrix, active);
          if (leftPos) {
            activePane = 'left';
            rowIdx = leftPos.row;
            colIdx = leftPos.col;
          } else {
            const rightPos = findInMatrix(rightMatrix, active);
            if (rightPos) {
              activePane = 'right';
              rowIdx = rightPos.row;
              colIdx = rightPos.col;
            }
          }
        }

        if (activePane === null || rowIdx === -1) {
          if (leftMatrix.length > 0) focusCoord(leftMatrix, 0, 0, 'left');
          else if (rightMatrix.length > 0) focusCoord(rightMatrix, 0, 0, 'right');
          return;
        }

        if (activePane === 'left') {
          if (key === 'ArrowRight') {
            if (colIdx + 1 < leftMatrix[rowIdx].length) {
              focusCoord(leftMatrix, rowIdx, colIdx + 1, 'left', false);
            } else if (rightMatrix.length > 0) {
              const targetRow = Math.min(rowIdx, rightMatrix.length - 1);
              focusCoord(rightMatrix, targetRow, 0, 'right', targetRow !== rowIdx);
            }
          } else if (key === 'ArrowLeft') {
            if (colIdx > 0) {
              focusCoord(leftMatrix, rowIdx, colIdx - 1, 'left', false);
            } else {
              lastCoordRef.current = { row: rowIdx, col: colIdx, pane: 'left' };
              onOpenSidebar();
            }
          } else if (key === 'ArrowDown') {
            if (rowIdx + 1 < leftMatrix.length) {
              const nextCol = findClosestColumnByX(leftMatrix[rowIdx][colIdx], leftMatrix[rowIdx + 1]);
              focusCoord(leftMatrix, rowIdx + 1, nextCol, 'left', true);
            }
          } else if (key === 'ArrowUp') {
            if (rowIdx > 0) {
              const prevCol = findClosestColumnByX(leftMatrix[rowIdx][colIdx], leftMatrix[rowIdx - 1]);
              focusCoord(leftMatrix, rowIdx - 1, prevCol, 'left', true);
            }
          }
        } else {
          if (key === 'ArrowLeft') {
            if (colIdx > 0) {
              focusCoord(rightMatrix, rowIdx, colIdx - 1, 'right', false);
            } else if (leftMatrix.length > 0) {
              const targetRow = Math.min(rowIdx, leftMatrix.length - 1);
              const lastCol = Math.max(0, leftMatrix[targetRow].length - 1);
              focusCoord(leftMatrix, targetRow, lastCol, 'left', targetRow !== rowIdx);
            }
          } else if (key === 'ArrowRight') {
            if (colIdx + 1 < rightMatrix[rowIdx].length) {
              focusCoord(rightMatrix, rowIdx, colIdx + 1, 'right', false);
            }
          } else if (key === 'ArrowDown') {
            if (rowIdx + 1 < rightMatrix.length) {
              const nextCol = findClosestColumnByX(rightMatrix[rowIdx][colIdx], rightMatrix[rowIdx + 1]);
              focusCoord(rightMatrix, rowIdx + 1, nextCol, 'right', true);
            }
          } else if (key === 'ArrowUp') {
            if (rowIdx > 0) {
              const prevCol = findClosestColumnByX(rightMatrix[rowIdx][colIdx], rightMatrix[rowIdx - 1]);
              focusCoord(rightMatrix, rowIdx - 1, prevCol, 'right', true);
            }
          }
        }
        return;
      }

      const matrix = getCachedMatrix(root, active, false, isHorizontal);
      if (matrix.length === 0) return;

      const pos = findInMatrix(matrix, active);
      const rowIdx = pos ? pos.row : -1;
      const colIdx = pos ? pos.col : -1;

      if (rowIdx === -1) {
        focusCoord(matrix, 0, 0);
        return;
      }

      lastCoordRef.current = { row: rowIdx, col: colIdx };

      if (key === 'ArrowRight') {
        const nextCol = colIdx + 1;
        if (nextCol < matrix[rowIdx].length) {
          focusCoord(matrix, rowIdx, nextCol, undefined, false);
        }
      } else if (key === 'ArrowLeft') {
        if (colIdx > 0) {
          focusCoord(matrix, rowIdx, colIdx - 1, undefined, false);
        } else {
          onOpenSidebar();
        }
      } else if (key === 'ArrowDown') {
        if (rowIdx + 1 < matrix.length) {
          const nextCol = findClosestColumnByX(matrix[rowIdx][colIdx], matrix[rowIdx + 1]);
          focusCoord(matrix, rowIdx + 1, nextCol, undefined, true);
        }
      } else if (key === 'ArrowUp') {
        if (rowIdx > 0) {
          const prevCol = findClosestColumnByX(matrix[rowIdx][colIdx], matrix[rowIdx - 1]);
          focusCoord(matrix, rowIdx - 1, prevCol, undefined, true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (normalizeTVDirection(e) === 'ArrowUp') {
        clearUpHold();
      }
    };

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver((mutations) => {
            let needsInvalidate = false;
            for (const m of mutations) {
              if (m.type === 'attributes') {
                needsInvalidate = true;
              } else if (m.type === 'childList') {
                const changedNodes = [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)];
                if (
                  changedNodes.some(
                    (n) =>
                      n instanceof HTMLElement &&
                      (n.matches('button, a, [data-tv-nav-row], [tabindex]') ||
                        Boolean(n.querySelector('button, a, [data-tv-nav-row], [tabindex]'))),
                  )
                ) {
                  needsInvalidate = true;
                }
              }
              if (!needsInvalidate) continue;
              const targetEl =
                m.target instanceof HTMLElement ? m.target : m.target.parentElement;
              const rowEl = targetEl?.closest<HTMLElement>('[data-tv-nav-row]');
              if (rowEl) {
                rowCache.delete(rowEl);
              } else {
                rowCache = new WeakMap();
              }
            }
            if (needsInvalidate) {
              invalidateMatrixCache();
            }
          })
        : null;
    observer?.observe(getRoot(), {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'data-tv-nav-row', 'data-tv-split-pane'],
    });

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearUpHold);
    return () => {
      if (initialFocusRaf !== null) {
        cancelAnimationFrame(initialFocusRaf);
      }
      clearUpHold();
      observer?.disconnect();
      invalidateMatrixCache();
      rowCache = new WeakMap();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearUpHold);
    };
  }, [
    enabled,
    sidebarExpanded,
    containerSelector,
  ]);
}
