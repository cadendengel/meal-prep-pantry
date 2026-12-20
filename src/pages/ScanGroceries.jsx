import React from 'react';
import { useNavigate } from 'react-router-dom';
import AppNav from '../components/AppNav.jsx';

/**
 * Scan groceries: look up, check and save one item after another.
 */
function ScanGroceries({ user, onLogout }) {
  const navigate = useNavigate();

  return (
    <div className="page-container">
      <AppNav user={user} onLogout={onLogout} />

      <main className="main-content">
        <div className="dashboard-header">
          <h2>Scan groceries</h2>
          <button onClick={() => navigate('/items')} className="btn btn-secondary">
            Back to Items
          </button>
        </div>
      </main>
    </div>
  );
}

export default ScanGroceries;
