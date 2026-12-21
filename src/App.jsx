import React, { useCallback, useEffect, useState } from 'react';
import {
  createBrowserRouter, RouterProvider, Routes, Route, Navigate, useRouteError,
} from 'react-router-dom';
import Landing from './pages/Landing.jsx';
import Dashboard from './pages/Dashboard.jsx';
import MealEdit from './pages/MealEdit.jsx';
import MealView from './pages/MealView.jsx';
import Items from './pages/Items.jsx';
import ItemView from './pages/ItemView.jsx';
import ScanGroceries from './pages/ScanGroceries.jsx';
import ShoppingList from './pages/ShoppingList.jsx';
import Settings from './pages/Settings.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import RouteErrorBoundary from './components/RouteErrorBoundary.jsx';
import { ToastProvider } from './components/Toast.jsx';
import {
  getCurrentUser, logout, isAuthenticated, onSessionExpired, getProfile,
} from './utils/api.js';
import { pendingMealDraftPath, clearMealDraft } from './utils/mealDraft.js';

const NO_TARGETS = { calories: null, protein: null, carbs: null, fat: null };

/**
 * Where a signed-in user goes from '/': the form whose save hit an expired
 * session, if they left a draft there, else the dashboard. Only '/meal/...'
 * paths are followed, so a tampered sessionStorage value cannot send the
 * user elsewhere.
 */
function signedInHome(user) {
  const path = pendingMealDraftPath(user);
  if (path && path.startsWith('/meal/') && !path.split('/').includes('..')) return path;
  return '/dashboard';
}

/**
 * Today's app state and route tree, served by the data router's catch-all
 * route so hooks such as useBlocker work in every page.
 */
function AppRoutes() {
  const [currentUser, setCurrentUser] = useState(null);
  const [targets, setTargets] = useState(NO_TARGETS);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    if (isAuthenticated()) {
      setCurrentUser(getCurrentUser());
    }
    setLoading(false);
  }, []);

  // Macro targets are read once per session and shared with every page
  // that compares a meal against them.
  useEffect(() => {
    if (!currentUser) {
      setTargets(NO_TARGETS);
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const profile = await getProfile();
        if (!cancelled) setTargets(profile.targets || NO_TARGETS);
      } catch {
        // Targets are optional. A failure here must not block the app.
        if (!cancelled) setTargets(NO_TARGETS);
      }
    })();

    return () => { cancelled = true; };
  }, [currentUser]);

  useEffect(() => {
    return onSessionExpired(() => {
      setCurrentUser(null);
      setSessionNotice('Your session has expired. Please log in again.');
    });
  }, []);

  const handleLogin = useCallback((user) => {
    setSessionNotice('');
    setCurrentUser(user);
  }, []);

  const handleLogout = useCallback(() => {
    logout();
    // A deliberate logout discards the draft; session expiry keeps it.
    clearMealDraft();
    setSessionNotice('');
    setCurrentUser(null);
  }, []);

  const handleProfileChange = useCallback((user) => {
    setCurrentUser(user);
  }, []);

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  // Every signed-in route shares these props.
  const shell = { user: currentUser, onLogout: handleLogout };

  const guarded = (element) => (currentUser ? element : <Navigate to="/" replace />);

  // Each route gets its own boundary, so a crash on one screen leaves the
  // nav and every other screen reachable. The outer one is the last resort.
  const bounded = (element) => (
    <RouteErrorBoundary user={currentUser} onLogout={handleLogout}>{element}</RouteErrorBoundary>
  );

  return (
    <Routes>
      <Route
        path="/"
        element={bounded(
          currentUser
            ? <Navigate to={signedInHome(currentUser)} replace />
            : <Landing onLogin={handleLogin} notice={sessionNotice} />
        )}
      />
      <Route
        path="/forgot-password"
        element={bounded(currentUser ? <Navigate to="/dashboard" replace /> : <ForgotPassword />)}
      />
      <Route path="/reset-password" element={bounded(<ResetPassword onLogin={handleLogin} />)} />

      <Route path="/dashboard" element={bounded(guarded(<Dashboard {...shell} targets={targets} />))} />
      <Route path="/meal/new" element={bounded(guarded(<MealEdit {...shell} targets={targets} />))} />
      <Route path="/meal/:id/edit" element={bounded(guarded(<MealEdit {...shell} targets={targets} />))} />
      <Route path="/meal/:id" element={bounded(guarded(<MealView {...shell} targets={targets} />))} />
      <Route path="/items" element={bounded(guarded(<Items {...shell} />))} />
      <Route path="/items/:id" element={bounded(guarded(<ItemView {...shell} />))} />
      <Route path="/pantry/scan" element={bounded(guarded(<ScanGroceries {...shell} />))} />
      <Route path="/pantry" element={<Navigate to="/items" replace />} />
      <Route path="/shopping-list" element={bounded(guarded(<ShoppingList {...shell} />))} />
      <Route
        path="/settings"
        element={bounded(guarded(<Settings {...shell} onProfileChange={handleProfileChange} />))}
      />

      <Route path="*" element={bounded(<Navigate to="/" replace />)} />
    </Routes>
  );
}

/**
 * Let render errors reach the app's ErrorBoundary instead of React Router's
 * default error screen.
 */
function RethrowRouteError() {
  throw useRouteError();
}

// Created once: a single catch-all route around the existing Routes tree.
const router = createBrowserRouter([
  { path: '*', element: <AppRoutes />, errorElement: <RethrowRouteError /> },
]);

function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;
