import { useEffect, useRef } from 'react';

interface ModalStackEntry {
  id: number;
  close: () => void;
}

let nextModalId = 1;
const openModalStack: ModalStackEntry[] = [];

/**
 * Hook משותף לסגירת כל החלונות, הדיאלוגים והתפריטים באפליקציה:
 * 1. בלחיצה על מקש Esc (סוגר תמיד רק את החלון העליון ביותר).
 * 2. בלחיצה על כפתור Back בדפדפן / בטלפון (סוגר את החלון במקום לצאת מהאתר).
 *
 * הערה קריטית: בעת סגירה תוכניתית (כגון בחירת פריט בתפריט שפותח מיד מודאל אחר),
 * אנו מנקים את ה-state ב-replaceState בלבד ולא קוראים ל-history.back() האסינכרוני,
 * כדי שלא יירה popstate מאוחר שיסגור את המודאל החדש שזה עתה נפתח.
 */
export function useModalDismiss(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const modalId = nextModalId++;
    let closedByPopState = false;
    let pushedHistory = false;

    const entry: ModalStackEntry = {
      id: modalId,
      close: () => onCloseRef.current(),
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

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const top = openModalStack[openModalStack.length - 1];
      if (!top || top.id !== modalId) return;
      event.stopPropagation();
      onCloseRef.current();
    };

    const handlePopState = () => {
      const top = openModalStack[openModalStack.length - 1];
      if (!top || top.id !== modalId) return;
      if (window.history.state?.__yhModalId === modalId) return;
      closedByPopState = true;
      onCloseRef.current();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);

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
          window.history.replaceState(
            { ...(window.history.state || {}), __yhModalId: null, __yhModalClosed: true },
            ''
          );
        } catch {
          // ignore
        }
      }
    };
  }, [isOpen]);
}
