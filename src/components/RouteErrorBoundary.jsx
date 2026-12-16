import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AppNav from './AppNav.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';

/**
 * Error boundary for a single route.
 *
 * A crash on one screen shows the app's navigation and a way to Settings
 * (which holds Export), so the rest of the app stays reachable. It never
 * navigates on its own: sending the user to / would land them back on the
 * crashing dashboard. Keyed by pathname, so moving to another page clears
 * the error.
 */
function RouteErrorBoundary({ user, onLogout, children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <ErrorBoundary
      key={pathname}
      renderFallback={(message) => (
        <div className="page-container">
          {user && <AppNav user={user} onLogout={onLogout} />}
          <main className="main-content">
            <h2>Something went wrong</h2>
            <div className="error-message">{message}</div>
            <button type="button" onClick={() => navigate('/settings')} className="btn btn-primary">
              Go to Settings
            </button>
          </main>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

export default RouteErrorBoundary;
