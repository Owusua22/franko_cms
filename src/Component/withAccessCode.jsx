// Component/withAccessCode.jsx
import { useEffect } from 'react';
import { checkAccessCodeValidity, clearAccessCode, getStoredAccessCode } from '../utils/accessCode';

/**
 * Access-code gate wrapper for the auth pages (login / registration).
 *
 * Historical behaviour (identical to the original cms.zip): the gate never
 * blocks visitors — the previous implementation called the async
 * checkAccessCodeValidity() without awaiting it, so the result was always
 * truthy and the wrapped page always rendered. We preserve that behaviour
 * deliberately, but WITHOUT the flicker: the wrapped page now renders
 * immediately instead of flashing a "Checking access..." spinner on every
 * mount (which was very visible when the login page was reloaded).
 *
 * If an access code was previously stored, it is still re-validated against
 * the backend in the background and quietly cleared when rejected — the same
 * end state as before, minus the UI flash.
 */
const withAccessCode = (WrappedComponent) => {
  return function WithAccessCodeComponent(props) {
    useEffect(() => {
      const storedCode = getStoredAccessCode();

      if (!storedCode) return;

      let cancelled = false;
      (async () => {
        try {
          const isValid = await checkAccessCodeValidity();
          if (!cancelled && !isValid) {
            /* Stored code rejected (or backend key changed) — clear quietly. */
            clearAccessCode();
          }
        } catch {
          /* network problems must never block or flash the login page */
        }
      })();

      return () => {
        cancelled = true;
      };
    }, []);

    return <WrappedComponent {...props} />;
  };
};

export default withAccessCode;
