import { type RefObject, useEffect, useRef } from "react";

/** Calls `onOutside` on any mousedown/touchstart outside `ref`'s element. */
export const useClickOutside = (
  ref: RefObject<HTMLElement | null>,
  onOutside: () => void
) => {
  const callback = useRef(onOutside);
  useEffect(() => {
    callback.current = onOutside;
  }, [onOutside]);

  useEffect(() => {
    const handler = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        callback.current();
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("touchstart", handler);
    };
  }, [ref]);
};
