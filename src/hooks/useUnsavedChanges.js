import { useCallback, useEffect } from 'react';
import { useBlocker } from 'react-router-dom';

/**
 * Guard pending edits against being lost.
 *
 * While `dirty` is true this:
 * - warns before the tab closes, reloads or navigates outside the app
 *   (beforeunload), and
 * - blocks in-app navigation (links, navigate(), browser Back/Forward) that
 *   changes the pathname, through React Router's useBlocker. Navigations
 *   within the same pathname are let through.
 *
 * The caller shows its own prompt while `blocker.state === 'blocked'`, then
 * calls `blocker.proceed()` to leave or `blocker.reset()` to stay.
 *
 * Must be called inside a data router (RouterProvider), and only one
 * component may use it at a time.
 *
 * @param {boolean} dirty - True when there are unsaved edits
 * @returns {import('react-router-dom').Blocker} The navigation blocker
 */
export function useUnsavedChanges(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;

    const onBeforeUnload = (event) => {
      event.preventDefault();
      // Browsers ignore custom text now, but a returned value is still
      // what triggers the prompt.
      event.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const shouldBlock = useCallback(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
    [dirty],
  );

  return useBlocker(shouldBlock);
}

export default useUnsavedChanges;
