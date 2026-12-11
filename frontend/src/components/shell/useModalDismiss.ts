import { useEffect, useRef } from 'react';

interface ModalStackEntry {
  id: number;
  close: () => void;
  closeFromPopState: () => void;
}

let nextModalId = 1;
const openModalStack: ModalStackEntry[] = [];
let globalListenersAttached = false;

export function hasOpenModalInStack(): boolean {
  return openModalStack.length > 0;
}

function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  const top = openModalStack[openModalStack.length - 1];
  if (!top) return;
  event.stopPropagation();
  top.close();
}

function handleGlobalPopState(): void {
  const top = openModalStack[openModalStack.length - 1];
  if (!top) return;
  top.closeFromPopState();
}

function ensureGlobalListeners(): void {
  if (globalListenersAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', handleGlobalKeyDown);
  window.addEventListener('popstate', handleGlobalPopState);
  globalListenersAttached = true;
}

/**
 * Hook משותף לסגירת כל החלונות, הדיאלוגים והתפריטים באפליקציה (כולל מודאלים מקוננים):
 * 1. בלחיצה על מקש Esc (סוגר תמיד רק את החלון העליון ביותר במחסנית).
 * 2. בלחיצה על כפתור Back בדפדפן / בטלפון (סוגר רק את החלון העליון ביותר — למשל מדיווח מחיר חוזר לכרטיס הגן, ובלחיצה נוספת סוגר את כרטיס הגן).
 *
 * הערה קריטית: מנגנון Dispatcher גלובלי יחיד מבטיח שבכל אירוע Back/Esc נסגר לכל היותר חלון אחד,
 * ובעת סגירה תוכניתית (X/שליחה) מסמנים replaceState בלבד ללא history.back() אסינכרוני.
 */
export function useModalDismiss(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    ensureGlobalListeners();

    const modalId = nextModalId++;
    let closedByPopState = false;
    let pushedHistory = false;

    const entry: ModalStackEntry = {
      id: modalId,
      close: () => onCloseRef.current(),
      closeFromPopState: () => {
        closedByPopState = true;
        onCloseRef.current();
      },
    };
    openModalStack.push(entry);

    if (
      typeof window !== 'undefined' &&
      typeof window.history?.pushState === 'function'
    ) {
      try {
        // אם ה-state הנוכחי הוא ממודאל קודם שכבר נסגר תוכניתית, ממחזרים אותו ב-replaceState
        if (window.history.state?.__yhModalClosed) {
          window.history.replaceState(
            { ...(window.history.state || {}), __yhModalId: modalId, __yhModalClosed: false },
            ''
          );
        } else {
          window.history.pushState(
            { ...(window.history.state || {}), __yhModalId: modalId, __yhModalClosed: false },
            ''
          );
        }
        pushedHistory = true;
      } catch {
        // ignore in restricted environments
      }
    }

    return () => {
      const idx = openModalStack.findIndex((item) => item.id === modalId);
      if (idx !== -1) {
        openModalStack.splice(idx, 1);
      }

      if (
        pushedHistory &&
        !closedByPopState &&
        typeof window !== 'undefined' &&
        window.history.state?.__yhModalId === modalId &&
        typeof window.history.replaceState === 'function'
      ) {
        try {
          const parentTop = openModalStack[openModalStack.length - 1];
          window.history.replaceState(
            {
              ...(window.history.state || {}),
              __yhModalId: parentTop ? parentTop.id : null,
              __yhModalClosed: !parentTop,
            },
            ''
          );
        } catch {
          // ignore
        }
      }
    };
  }, [isOpen]);
}
